/**
 * Lazy sidebar groups. Collapsed groups without the active page render as a
 * placeholder that fetches its children from a prebuilt HTML fragment
 * (`/nav/<key>/`) on first expand; without this every page carries the
 * whole section tree twice (desktop rail + mobile drawer), ~1.2 MB.
 *
 * Keys are label paths below the tab level, so the fragment route (built from
 * the generated config tree) and the page rail (Nimbus's rendered tree, whose
 * top level is already the active tab's children) agree.
 */
import type { SidebarItem } from "@cloudflare/nimbus-docs/types";
import { stripBase, withBase } from "./base";

/** Groups with fewer children than this are rendered inline even when collapsed. */
export const LAZY_MIN_CHILDREN = 6;

export interface ApiSidebarMetadata {
  statusBadge?: string;
  deprecated?: boolean;
}

export type ConfigItem =
  | (ApiSidebarMetadata & {
      label: string;
      link: string;
      badge?: import("@cloudflare/nimbus-docs/types").SidebarBadge;
      icon?: string;
      hidden?: boolean;
    })
  | {
      label: string;
      items: ConfigItem[];
      collapsed?: boolean;
      segment?: string;
      landing?: string;
      icon?: string;
      section?: boolean;
      /** A Mintlify dropdown owns a separate sidebar tree. */
      railRoot?: boolean;
    };

export function slugifyLabel(label: string): string {
  return (
    label
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "group"
  );
}

/** Deduplicate sibling keys deterministically (same order on both sides). */
function siblingKeys(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    const base = slugifyLabel(l);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  });
}

export type LazyGroup = {
  key: string;
  label: string;
  items: ConfigItem[];
  path: string[];
};

type ConfigGroup = Extract<ConfigItem, { items: ConfigItem[] }>;
type NavigationLocation = {
  tabIndex: number;
  railItems: ConfigItem[];
  railPath: string[];
  railDepth: number;
};
type NavigationIndex = {
  locations: Map<string, NavigationLocation>;
  tabs: ConfigGroup[];
  firstLinks: string[];
};

const navigationIndexes = new WeakMap<ConfigItem[], NavigationIndex>();
const normPath = (value: string): string => value.replace(/\/+$/, "") || "/";
const routePath = (value: string): string => normPath(stripBase(value));

function internalLinks(nodes: ConfigItem[]): string[] {
  const links: string[] = [];
  for (const node of nodes) {
    if ("items" in node) {
      if (node.landing) links.push(routePath(node.landing));
      links.push(...internalLinks(node.items));
    } else if (!/^(https?:)?\/\//.test(node.link)) {
      links.push(routePath(node.link));
    }
  }
  return links;
}

/** Index every page's rail selection once instead of rescanning the tree per page. */
function navigationIndex(items: ConfigItem[]): NavigationIndex {
  const cached = navigationIndexes.get(items);
  if (cached) return cached;

  const tabs = items.filter((item): item is ConfigGroup => "items" in item);
  const locations = new Map<string, NavigationLocation>();
  const setLocation = (link: string, next: NavigationLocation) => {
    const current = locations.get(link);
    const shouldReplace =
      !current ||
      next.railDepth > current.railDepth ||
      (next.railDepth === current.railDepth &&
        next.railItems.length > current.railItems.length);
    if (shouldReplace) locations.set(link, next);
  };
  tabs.forEach((tab, tabIndex) => {
    const tabLocation = {
      tabIndex,
      railItems: tab.items,
      railPath: [],
      railDepth: 0,
    };
    for (const link of internalLinks(tab.items)) setLocation(link, tabLocation);

    const topGroups = tab.items.filter(
      (item): item is ConfigGroup => "items" in item,
    );
    const topKeys = siblingKeys(topGroups.map((group) => group.label));
    topGroups.forEach((topGroup, topIndex) => {
      const topLocation = {
        tabIndex,
        railItems: topGroup.items,
        railPath: [topKeys[topIndex]],
        railDepth: 1,
      };
      for (const link of internalLinks([topGroup]))
        setLocation(link, topLocation);

      // Products always uses presentational menu sections above the entries
      // that own a sidebar rail. Only some Database locales have that wrapper;
      // the generator marks it so already-rooted locale groups stay intact.
      if (tabIndex !== 2 && !(tabIndex === 1 && topGroup.section)) return;
      const sectionGroups = topGroup.items.filter(
        (item): item is ConfigGroup => "items" in item,
      );
      const sectionKeys = siblingKeys(
        sectionGroups.map((group) => group.label),
      );
      sectionGroups.forEach((sectionGroup, sectionIndex) => {
        const sectionLocation = {
          tabIndex,
          railItems: sectionGroup.items,
          railPath: [topKeys[topIndex], sectionKeys[sectionIndex]],
          railDepth: 2,
        };
        for (const link of internalLinks([sectionGroup]))
          setLocation(link, sectionLocation);
      });
    });
  });

  // Preserve authored dropdown boundaries, including their full lazy-fragment
  // paths. Labels may be translated; the generator supplies the boundary flag.
  tabs.forEach((tab, tabIndex) => {
    const visit = (nodes: ConfigItem[], path: string[]) => {
      const groups = nodes.filter((item): item is ConfigGroup => "items" in item);
      const keys = siblingKeys(groups.map((group) => group.label));
      groups.forEach((group, index) => {
        const railPath = [...path, keys[index]];
        if (group.railRoot) {
          for (const link of internalLinks([group]))
            setLocation(link, {
              tabIndex,
              railItems: group.items,
              railPath,
              railDepth: railPath.length,
            });
        }
        visit(group.items, railPath);
      });
    };
    visit(tab.items, []);
  });

  const index = {
    locations,
    tabs,
    firstLinks: tabs.map((tab) => internalLinks(tab.items)[0] ?? "/"),
  };
  navigationIndexes.set(items, index);
  return index;
}

/** Every group in the config tree with its fragment key. Tabs are skipped. */
export function collectGroups(
  items: ConfigItem[],
  path: string[] = [],
  out: LazyGroup[] = [],
  depth = 0,
): LazyGroup[] {
  const groups = items.filter(
    (i): i is Extract<ConfigItem, { items: ConfigItem[] }> => "items" in i,
  );
  const keys = siblingKeys(groups.map((g) => g.label));
  groups.forEach((g, idx) => {
    // The generator always emits the tabs at the top level (labels are
    // translated in locale trees, so detection is structural, not by label).
    const isTab = depth === 0;
    const nextPath = isTab ? path : [...path, keys[idx]];
    if (!isTab)
      out.push({
        key: nextPath.join("/"),
        label: g.label,
        items: g.items,
        path: nextPath,
      });
    collectGroups(g.items, nextPath, out, depth + 1);
  });
  return out;
}

/** Config items -> the rendered SidebarItem shape the UI components take. */
export function toRendered(items: ConfigItem[], path: string[]): SidebarItem[] {
  const groups = items.filter(
    (i): i is Extract<ConfigItem, { items: ConfigItem[] }> => "items" in i,
  );
  const keys = siblingKeys(groups.map((g) => g.label));
  let gi = 0;
  return items.flatMap((item, order) => {
    if ("items" in item) {
      const key = [...path, keys[gi++]].join("/");
      const group = {
        type: "group" as const,
        label: item.label,
        order,
        collapsed: item.collapsed ?? true,
        children: toRendered(item.items, key.split("/")),
        indexHref: item.landing ? withBase(item.landing) : undefined,
        segment: item.segment,
        icon: item.icon,
      } as SidebarItem & { _lazyKey?: string };
      group._lazyKey = key;
      return [group];
    }
    if (item.hidden) return [];
    const href = /^(https?:)?\/\//.test(item.link)
      ? item.link
      : withBase(item.link);
    return [
      /^(https?:)?\/\//.test(item.link)
        ? ({
            type: "external",
            label: item.label,
            href,
            order,
            badge: item.badge,
            statusBadge: item.statusBadge,
            deprecated: item.deprecated,
            icon: item.icon,
          } as SidebarItem)
        : ({
            type: "link",
            label: item.label,
            href,
            order,
            badge: item.badge,
            statusBadge: item.statusBadge,
            deprecated: item.deprecated,
            icon: item.icon,
          } as SidebarItem),
    ];
  });
}

/** Annotate Nimbus's rendered tree with the same keys (rail side). */
export function assignLazyKeys<T extends SidebarItem>(
  items: T[],
  path: string[] = [],
  depth = 0,
): T[] {
  const groups = items.filter((i) => i.type === "group") as Array<
    Extract<SidebarItem, { type: "group" }>
  >;
  const keys = siblingKeys(groups.map((g) => g.label));
  let gi = 0;
  return items.map((item) => {
    if (item.type !== "group") return item;
    const isTab = depth === 0;
    const key = isTab ? [] : [...path, keys[gi]];
    gi++;
    const next = {
      ...item,
      children: assignLazyKeys(item.children, key, depth + 1),
    } as T & { _lazyKey?: string };
    if (!isTab) next._lazyKey = key.join("/");
    return next;
  });
}

/**
 * Rail built directly from the generated config tree, scoped to the active
 * top-navigation menu entry rather than the whole tab. For example, pages in
 * `Products > Deployments` receive the Cloud rail, never the Managed
 * Postgres, ClickStack, or other Solutions trees. `keyPrefix` namespaces the
 * lazy fragments (`/nav/<locale>/...`).
 */
export function buildRailFromConfig(
  items: ConfigItem[],
  currentPath: string,
  keyPrefix: string[] = [],
): SidebarItem[] {
  // Astro can expose a pathname either with or without the configured base,
  // depending on whether this runs during a static build or at the deployed
  // URL. Index routes in their base-less form so both `/concepts` and
  // `/docs/concepts` select the Concepts rail instead of falling back to the
  // entire Database menu.
  const target = routePath(currentPath);
  const index = navigationIndex(items);
  const location = index.locations.get(target);
  const railItems = location?.railItems ?? index.tabs[0]?.items;
  if (!railItems) return [];
  const railPath = [...keyPrefix, ...(location?.railPath ?? [])];

  const rendered = toRendered(railItems, railPath);
  const mark = (nodes: SidebarItem[]): boolean => {
    let any = false;
    for (const n of nodes) {
      if (n.type === "link") {
        if (routePath(n.href) === target) {
          (n as { isCurrent?: boolean }).isCurrent = true;
          any = true;
        }
      } else if (n.type === "group") {
        const indexHit = Boolean(
          n.indexHref && routePath(n.indexHref) === target,
        );
        if (indexHit) n.indexIsCurrent = true;
        const hit = mark(n.children);
        // SidebarGroup uses the active path for the initial server-rendered
        // state. Do not overwrite the authored collapsed value here.
        if (indexHit || hit) any = true;
      }
    }
    return any;
  };
  mark(rendered);
  return rendered;
}

/** Top-level sections (tabs) for the header, from the generated config tree. */
export function sectionsFromConfig(
  items: ConfigItem[],
  currentPath: string,
): Array<{ label: string; href: string; isActive: boolean }> {
  const target = routePath(currentPath);
  const index = navigationIndex(items);
  const activeTab = index.locations.get(target)?.tabIndex ?? -1;
  return index.tabs.map((tab, tabIndex) => ({
    label: tab.label,
    href: normPath(withBase(index.firstLinks[tabIndex])),
    isActive: tabIndex === activeTab,
  }));
}

/** Mobile selectors share the desktop rail's page-to-tab index. */
export function mobileSectionsFromConfig(
  items: ConfigItem[],
  currentPath: string,
) {
  const target = routePath(currentPath);
  const index = navigationIndex(items);
  const location = index.locations.get(target);
  if (!location || location.tabIndex === 0) return [];
  const tab = index.tabs[location.tabIndex];
  const databaseHasSingleWrapper =
    location.tabIndex === 1 && tab.items.length === 1 && "items" in tab.items[0];
  const groups =
    databaseHasSingleWrapper || location.tabIndex === 2
      ? tab.items.flatMap((item) => ("items" in item ? item.items : [item]))
      : tab.items;
  const destination = (item: ConfigItem): string | undefined => {
    const href = "link" in item ? item.link : item.landing;
    if (href) return /^(https?:)?\/\//.test(href) ? href : withBase(href);
    return "items" in item
      ? item.items.map(destination).find(Boolean)
      : undefined;
  };
  return groups
    .map((item) => ({
      label: item.label,
      href: destination(item),
      isActive: internalLinks([item]).includes(target),
    }))
    .filter((item) => item.href);
}
