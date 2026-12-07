// Generates Nimbus `sidebar.items` from the Mintlify navigation
// (docs.json -> $ref navigation.json files) so the POC keeps today's exact
// order, grouping and labels. Also writes reports/nav-vs-disk.md.
//
//   node bin/gen-sidebar.ts            # English -> src/generated/sidebar.items.json
//   node bin/gen-sidebar.ts --locale es # -> src/generated/sidebar.items.es.json
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { execFileSync } from "node:child_process";
import { readScope } from "../src/lib/scope.ts";
import { canonicalPagePath, isHousekeepingPage } from "../src/lib/content-files.ts";
import { staleSiblingPages } from "../src/lib/stale-siblings.ts";
import {
  apiMethodVariant,
  getApiOperationByPointer,
  getApiOperations,
  type HttpMethod,
} from "../src/lib/openapi.ts";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

const root = process.cwd();
// `--locale es` generates one locale; without it, English plus every locale
// selected by `DOCS_LOCALES`. Vercel uses that mode before its translations
// artifact is split into isolated locale build processes.
const localeArg = process.argv.indexOf("--locale");
const scope = readScope(root);
if (localeArg < 0 && !process.env.__GEN_SIDEBAR_CHILD) {
  for (const l of scope.locales) {
    execFileSync(process.execPath, [process.argv[1], "--locale", l], {
      stdio: "inherit",
      env: { ...process.env, __GEN_SIDEBAR_CHILD: "1" },
    });
  }
}
const locale = localeArg >= 0 ? process.argv[localeArg + 1] : null;
const contentRoot = locale ? path.join(root, locale) : root;
const urlPrefix = locale ? `/${locale}` : "";
const outDir = path.join(root, "src/generated");
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------- loading
function readJson(p: string): Json {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}
const remotesFile = path.join(root, "remotes.json");
const remotes: Array<{
  name: string;
  label: string;
  repo: string;
  mount: string;
  navigationPathPrefix?: string;
  sourceRef: string;
}> = fs.existsSync(remotesFile)
  ? (
      readJson(remotesFile) as {
        remotes: Array<{
          name: string;
          label: string;
          repo: string;
          mount: string;
          navigationPathPrefix?: string;
        }>;
      }
    ).remotes.map((r) => ({
      ...r,
      // Mintlify's sourceRef names the GitHub repository (sometimes under an older name).
      sourceRef: r.repo,
    }))
  : [];
const previewRemote = scope.remotePreview
  ? remotes.find((remote) => remote.name === scope.remotePreview?.name)
  : undefined;
if (scope.remotePreview && !previewRemote) {
  throw new Error(
    `gen-sidebar: preview scope names unknown remote "${scope.remotePreview.name}"`,
  );
}

function remoteIsOmitted(remote: (typeof remotes)[number]): boolean {
  if (previewRemote && previewRemote.name !== remote.name) return true;
  const stateFile = path.join(root, ".remote", `${remote.name}.json`);
  if (!fs.existsSync(stateFile)) return false;
  const state = readJson(stateFile) as Obj;
  if (!state.skipped) return false;
  const reason = String(state.reason ?? "");
  if (
    reason !== "excluded-from-base-preview" &&
    reason !== "excluded-from-remote-preview" &&
    reason !== "excluded-from-untrusted-vercel-preview"
  ) {
    throw new Error(
      `gen-sidebar: remote ${remote.name} has an unknown omission reason: ${reason}`,
    );
  }
  return true;
}

/**
 * Source repositories publish Mintlify navigation alongside their pages. Most
 * use a mount-root navigation.json; the original private source uses docs.json
 * instead, so retain that format as a fallback below.
 */
function readRemoteNavigation(remote: (typeof remotes)[number]): Obj | null {
  const localized = path.join(contentRoot, remote.mount, "navigation.json");
  const english = path.join(root, remote.mount, "navigation.json");
  const file = fs.existsSync(localized)
    ? localized
    : fs.existsSync(english)
      ? english
      : null;
  if (!file) return null;
  return rewriteRemoteNavigationPaths(readJson(file) as Obj, remote);
}

/** Preserve an upstream navigation tree while moving a remote to a new URL mount. */
function rewriteRemoteNavigationPaths(
  navigation: Obj,
  remote: (typeof remotes)[number],
): Obj {
  const sourcePrefix = remote.navigationPathPrefix?.replace(/^\/+|\/+$/g, "");
  if (!sourcePrefix) return navigation;
  const rewrite = (value: Json): Json => {
    if (typeof value === "string") {
      return value === sourcePrefix || value.startsWith(`${sourcePrefix}/`)
        ? `${remote.mount}${value.slice(sourcePrefix.length)}`
        : value;
    }
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, rewrite(child)]),
      ) as Obj;
    }
    return value;
  };
  return rewrite(navigation) as Obj;
}

function isInOmittedRemote(filePath: string): boolean {
  const relativePath = path.relative(root, filePath).replaceAll("\\", "/");
  return remotes.some((remote) => {
    return (
      remoteIsOmitted(remote) &&
      (relativePath === remote.mount ||
        relativePath.startsWith(`${remote.mount}/`))
    );
  });
}

function resolveRefs(node: Json, baseDir: string): Json {
  if (Array.isArray(node)) return node.map((n) => resolveRefs(n, baseDir));
  if (node && typeof node === "object") {
    const o = node as Obj;
    if (typeof o.$ref === "string") {
      // `{ "$ref": "./x.json" }` is replaced by the file; sibling keys (e.g.
      // `{ "language": "es", "$ref": "./es/docs.json" }`) are kept on top.
      const p = path.normalize(path.join(baseDir, o.$ref));
      if (!fs.existsSync(p) && isInOmittedRemote(p)) return null;
      const target = resolveRefs(readJson(p), path.dirname(p));
      const rest = Object.fromEntries(
        Object.entries(o)
          .filter(([k]) => k !== "$ref")
          .map(([k, v]) => [k, resolveRefs(v, baseDir)]),
      );
      return target && typeof target === "object" && !Array.isArray(target)
        ? { ...(target as Obj), ...rest }
        : target;
    }
    return Object.fromEntries(
      Object.entries(o).map(([k, v]) => [k, resolveRefs(v, baseDir)]),
    );
  }
  return node;
}

// Locale navigation lives in `<locale>/docs.json` as a `{ language, tabs }`
// fragment pulled into the root file's `navigation.languages` via `$ref`, so
// every locale is resolved from the root docs.json.
const docsJsonPath = path.join(root, "docs.json");
const docsJson = resolveRefs(
  readJson(docsJsonPath),
  path.dirname(docsJsonPath),
) as Obj;
const languages = ((docsJson.navigation as Obj).languages ?? []) as Obj[];
const lang = languages.find((l) => l.language === (locale ?? "en"));
if (!lang)
  throw new Error(
    `gen-sidebar: no navigation for language "${locale ?? "en"}" in docs.json`,
  );
const tabs = (lang.tabs ?? []) as Obj[];

// ---------------------------------------------------------------- labels
type NavBadge = {
  text: string;
  variant: "success" | "info" | "warning" | "danger" | "note";
};
const labelCache = new Map<
  string,
  {
    label: string;
    exists: boolean;
    badge?: NavBadge;
    icon?: string;
    hidden?: boolean;
  }
>();
function pageInfo(page: string): {
  label: string;
  exists: boolean;
  badge?: NavBadge;
  icon?: string;
  hidden?: boolean;
} {
  const cached = labelCache.get(page);
  if (cached) return cached;
  // Locale nav references are `es/...`; strip the locale so files resolve.
  const rel =
    locale && page.startsWith(locale + "/")
      ? page.slice(locale.length + 1)
      : page;
  const extensions = [".mdx", ".md"];
  // Prefer the directory index, matching the content collection when a stale
  // sibling file exists beside it. Explicit /index paths resolve identically.
  const candidates = [rel.endsWith("/index") ? rel : `${rel}/index`, rel]
    .flatMap((name) => extensions.map((extension) => name + extension));
  const localizedFile = candidates
    .map((name) => path.join(contentRoot, name))
    .find((f) => fs.existsSync(f));
  // Locale navigation can reference pages which have not been translated yet.
  // Those routes are backed by the English entry in the Astro route, so use
  // its frontmatter for a useful sidebar label instead of the path segment.
  const englishFile = locale
    ? candidates
        .map((name) => path.join(root, name))
        .find((f) => fs.existsSync(f))
    : undefined;
  const file = localizedFile ?? englishFile;
  let label = rel.split("/").pop() ?? rel;
  let badge: NavBadge | undefined;
  let icon: string | undefined;
  let hidden = false;
  if (file) {
    const src = fs.readFileSync(file, "utf8");
    const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m) {
      try {
        const fm = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
        const st = fm.sidebarTitle ?? fm.title;
        if (typeof st === "string" && st.trim()) label = st.trim();
        if (typeof fm.icon === "string" && fm.icon.trim())
          icon = fm.icon.trim();
        hidden = fm.hidden === true;
        if (typeof fm.openapi === "string") {
          const method = fm.openapi
            .match(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\//i)?.[1]
            ?.toLowerCase() as HttpMethod | undefined;
          if (method)
            badge = {
              text: method.toUpperCase(),
              variant: apiMethodVariant(method),
            };
        }
      } catch {
        // fall back to the path segment
      }
    }
  }
  const info = { label, exists: Boolean(file), badge, icon, hidden };
  labelCache.set(page, info);
  return info;
}
// Preview builds omit the reference section (DOCS_REFERENCE=off); its links
// then point at production so the rail stays complete.
const referenceOff = !scope.reference;
const PRODUCTION_ORIGIN = "https://clickhouse.com/docs";

function isPreviewRoute(rel: string): boolean {
  if (!previewRemote) return true;
  const normalized = rel.replace(/^\/+|\/+$/g, "").replace(/\/index$/, "");
  return (
    normalized === previewRemote.mount ||
    normalized.startsWith(`${previewRemote.mount}/`)
  );
}

function pageLink(page: string): string {
  const rel =
    locale && page.startsWith(locale + "/")
      ? page.slice(locale.length + 1)
      : page;
  // The homepage is the native src/pages/index.astro route, not a collection page.
  if (rel === "index")
    return previewRemote ? `${PRODUCTION_ORIGIN}/` : `${urlPrefix}/`;
  // Index pages are canonical at /folder (see pathId in src/content.config.ts).
  const link = `${urlPrefix}/${rel.replace(/\/index$/, "")}`;
  if (!isPreviewRoute(rel)) return `${PRODUCTION_ORIGIN}${link}`;
  if (referenceOff && rel.startsWith("reference/"))
    return `${PRODUCTION_ORIGIN}${link}`;
  return link;
}

function configuredLink(link: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(link)) return link;
  return pageLink(link.replace(/^\/+/, ""));
}

/** Prefix every page path in a remote navigation tree with its mount directory. */
function prefixPages(nodes: Json[], mount: string): Json[] {
  return nodes.map((n) => {
    if (typeof n === "string") return `${mount}/${n}`;
    if (n && typeof n === "object" && !Array.isArray(n)) {
      const o = { ...(n as Obj) };
      if (Array.isArray(o.pages))
        o.pages = prefixPages(o.pages as Json[], mount);
      return o;
    }
    return n;
  });
}

function remoteProductionLink(remote: (typeof remotes)[number]): NimbusItem {
  return {
    label: remote.label,
    link: `${PRODUCTION_ORIGIN}/${remote.mount}`,
  };
}

// ---------------------------------------------------------------- reports
const missing: string[] = [];
const skipped: string[] = [];
const orderDrift: string[] = [];
const seenPages = new Set<string>();

function noteOrder(groupPath: string, pages: string[]) {
  // Compare the authored order with the alphabetical disk order of the same set.
  const sorted = [...pages].sort((a, b) => a.localeCompare(b));
  if (pages.length > 1 && pages.some((p, i) => p !== sorted[i])) {
    orderDrift.push(
      `${groupPath}: ${pages.length} pages, authored order differs from alphabetical`,
    );
  }
}

// ---------------------------------------------------------------- conversion
type NimbusItem =
  | {
      label: string;
      link: string;
      badge?: NavBadge;
      statusBadge?: string;
      deprecated?: boolean;
      icon?: string;
      hidden?: boolean;
    }
  | {
      label: string;
      items: NimbusItem[];
      collapsed?: boolean;
      segment?: string;
      landing?: string;
      icon?: string;
      section?: boolean;
    };

type NimbusGroup = Extract<NimbusItem, { items: NimbusItem[] }>;

function preserveGroupPresentation(
  group: NimbusGroup,
  source: Obj,
): NimbusGroup {
  group.collapsed =
    typeof source.expanded === "boolean" ? !source.expanded : true;
  if (typeof source.icon === "string") group.icon = source.icon;
  if (typeof source.root === "string") {
    group.segment = pageLink(source.root);
    // The root's own page, when it exists, is where the label links.
    const rootPage = pageInfo(source.root + "/index").exists
      ? source.root + "/index"
      : source.root;
    if (pageInfo(rootPage).exists) {
      group.landing = pageLink(rootPage);
      seenPages.add(rootPage);
    }
  }
  return group;
}

function convertPages(pages: Json[], groupPath: string): NimbusItem[] {
  const out: NimbusItem[] = [];
  const stringPages: string[] = [];
  for (const p of pages) {
    if (typeof p === "string") {
      stringPages.push(p);
      if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\//i.test(p)) {
        if (previewRemote) {
          seenPages.add(p);
          out.push({
            label: p,
            link: `${PRODUCTION_ORIGIN}/products/cloud/api-reference`,
          });
          continue;
        }
        const operation = getApiOperationByPointer("cloud", p);
        seenPages.add(p);
        out.push({
          label: operation.title,
          link: pageLink(operation.route),
          badge: {
            text: operation.method.toUpperCase(),
            variant: apiMethodVariant(operation.method),
          },
        });
        continue;
      }
      const info = pageInfo(p);
      if (!info.exists) missing.push(`${groupPath}: ${p}`);
      seenPages.add(p);
      out.push({
        label: info.label,
        link: pageLink(p),
        badge: info.badge,
        icon: info.icon,
        hidden: info.hidden || undefined,
      });
      continue;
    }
    if (p && typeof p === "object") {
      const o = p as Obj;
      if (
        typeof o.__apiLabel === "string" &&
        typeof o.__apiLink === "string" &&
        typeof o.__apiMethod === "string"
      ) {
        const method = o.__apiMethod as HttpMethod;
        out.push({
          label: o.__apiLabel,
          link: configuredLink(o.__apiLink),
          badge: {
            text: method.toUpperCase(),
            variant: apiMethodVariant(method),
          },
        });
        continue;
      }
      if (typeof o.group === "string" || o.sourceRef !== undefined) {
        out.push(...convertGroupEntries(o, groupPath));
        continue;
      }
      if (Array.isArray(o.pages)) {
        out.push(...convertPages(o.pages as Json[], groupPath));
        continue;
      }
      skipped.push(`${groupPath}: ${JSON.stringify(o).slice(0, 120)}`);
    }
  }
  noteOrder(groupPath, stringPages);
  return out;
}

/**
 * Expand an unlabelled remote navigation reference directly into its authored
 * groups. Locale builds use the English remote tree when that repository has
 * no translated checkout; the localized page route then supplies English
 * content with a translated fallback notice.
 */
function convertGroupEntries(g: Obj, parentPath: string): NimbusItem[] {
  if (g.sourceRef === undefined || typeof g.group === "string")
    return [convertGroup(g, parentPath)];

  const remote = remotes.find((r) => r.sourceRef === String(g.sourceRef));
  if (!remote)
    throw new Error(
      `gen-sidebar: sourceRef ${String(g.sourceRef)} has no entry in remotes.json`,
    );
  if (remoteIsOmitted(remote)) {
    skipped.push(
      `${parentPath}: sourceRef ${String(g.sourceRef)} omitted by build scope; linked to production`,
    );
    return [remoteProductionLink(remote)];
  }
  const navigation = readRemoteNavigation(remote);
  if (navigation) {
    // navigation.json already stores paths rooted at its final mount. Let the
    // normal Mintlify navigation converter preserve its labels and grouping.
    return convertMenu([navigation], parentPath);
  }
  const localizedDocsJson = path.join(contentRoot, remote.mount, "docs.json");
  const englishDocsJson = path.join(root, remote.mount, "docs.json");
  const remoteDocsJson =
    localizedDocsJson && fs.existsSync(localizedDocsJson)
      ? localizedDocsJson
      : englishDocsJson && fs.existsSync(englishDocsJson)
        ? englishDocsJson
        : null;

  if (!remoteDocsJson)
    throw new Error(
      `gen-sidebar: sourceRef ${String(g.sourceRef)} was not fetched`,
    );

  const remoteConfig = readJson(remoteDocsJson) as Obj;
  const groups = ((remoteConfig.navigation as Obj)?.groups ?? []) as Json[];
  return prefixPages(groups, remote.mount).flatMap((node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return [];
    return convertGroupEntries(node as Obj, parentPath);
  });
}

function convertGroup(g: Obj, parentPath: string): NimbusItem {
  const label = String(g.group);
  const groupPath = `${parentPath} > ${label}`;
  const openapi =
    g.openapi && typeof g.openapi === "object" && !Array.isArray(g.openapi)
      ? (g.openapi as Obj)
      : undefined;
  let sourcePages: Json[] = (g.pages as Json[]) ?? [];
  let scopedRemoteLink: NimbusItem | null = null;
  if (previewRemote && openapi) {
    const directory = String(openapi.directory ?? "").replace(/^\/+|\/+$/g, "");
    scopedRemoteLink = {
      label: "API reference",
      link: `${PRODUCTION_ORIGIN}/${directory}`,
    };
    skipped.push(
      `${groupPath}: OpenAPI pages omitted by remote preview scope; linked to production`,
    );
  } else if (openapi && sourcePages.length === 0) {
    const directory = String(openapi.directory ?? "");
    const collection = directory.startsWith("clickstack/")
      ? "clickstack"
      : "cloud";
    const byTag = new Map<string, ReturnType<typeof getApiOperations>>();
    for (const operation of getApiOperations(collection)) {
      const operations = byTag.get(operation.tag) ?? [];
      operations.push(operation);
      byTag.set(operation.tag, operations);
    }
    sourcePages = [...byTag.entries()].map(([tag, operations]) => ({
      group: tag,
      pages: operations.map((operation) => ({
        __apiLabel: operation.title,
        __apiLink: `/${operation.route}`,
        __apiMethod: operation.method,
      })),
    }));
  }
  if (g.sourceRef !== undefined) {
    // Remote repository docs (remotes.json). When the fetcher has placed the
    // remote's own docs.json in its mount directory, its groups are expanded
    // here with page paths prefixed by the mount; otherwise the group is empty.
    const remote = remotes.find((r) => r.sourceRef === String(g.sourceRef));
    if (!remote)
      throw new Error(
        `gen-sidebar: sourceRef ${String(g.sourceRef)} has no entry in remotes.json`,
      );
    if (remoteIsOmitted(remote)) {
      scopedRemoteLink = remoteProductionLink(remote);
      skipped.push(
        `${groupPath}: sourceRef ${String(g.sourceRef)} omitted by build scope; linked to production`,
      );
    } else if (readRemoteNavigation(remote)) {
      sourcePages = ((readRemoteNavigation(remote) as Obj).pages ??
        []) as Json[];
    } else {
      const remoteDocsJson = path.join(contentRoot, remote.mount, "docs.json");
      if (!fs.existsSync(remoteDocsJson)) {
        throw new Error(
          `gen-sidebar: sourceRef ${String(g.sourceRef)} was not fetched`,
        );
      }
      const rd = readJson(remoteDocsJson) as Obj;
      const groups = ((rd.navigation as Obj)?.groups ?? []) as Json[];
      sourcePages = prefixPages(groups, remote.mount);
    }
  }
  const items = scopedRemoteLink
    ? [scopedRemoteLink]
    : convertPages(sourcePages, groupPath);
  // Preserve Mintlify's authored initial disclosure state. Collapsed groups
  // still load lazily, while expanded groups reproduce the live rail.
  const group: NimbusGroup = {
    label,
    items,
  };
  return preserveGroupPresentation(group, g);
}

function convertMenu(menu: Obj[], tabPath: string): NimbusItem[] {
  // `href: "#"` entries are section headers: they own the items that follow.
  const out: NimbusItem[] = [];
  let current: NimbusGroup | null = null;
  const push = (item: NimbusItem) =>
    current ? current.items.push(item) : out.push(item);
  for (const m of menu) {
    const label = String(m.item ?? m.group ?? "");
    if (m.href === "#") {
      const section: NimbusGroup = {
        label,
        items: [],
        collapsed: false,
        icon: typeof m.icon === "string" ? m.icon : undefined,
        section: true,
      };
      current = section;
      out.push(section);
      continue;
    }
    if (typeof m.href === "string") {
      push({
        label,
        link: configuredLink(m.href),
        icon: typeof m.icon === "string" ? m.icon : undefined,
      });
      continue;
    }
    if (typeof m.group === "string") {
      push(convertGroup(m, tabPath));
      continue;
    }
    if (Array.isArray(m.dropdowns)) {
      const dd = (m.dropdowns as Obj[]).map((d) => ({
        label: String(d.dropdown),
        items: convertPages(
          (d.pages as Json[]) ?? [],
          `${tabPath} > ${label} > ${String(d.dropdown)}`,
        ),
        collapsed: true,
      }));
      push({ label, items: dd, collapsed: true });
      continue;
    }
    if (m.sourceRef !== undefined) {
      for (const entry of convertGroupEntries(m, tabPath)) push(entry);
      continue;
    }
    if (Array.isArray(m.pages)) {
      push(
        preserveGroupPresentation(
          {
            label,
            items: convertPages(m.pages as Json[], `${tabPath} > ${label}`),
          },
          m,
        ),
      );
      continue;
    }
    if (Array.isArray(m.groups)) {
      push(
        preserveGroupPresentation(
          {
            label,
            items: (m.groups as Obj[]).flatMap((g) =>
              convertGroupEntries(g, `${tabPath} > ${label}`),
            ),
          },
          m,
        ),
      );
      continue;
    }
    skipped.push(`${tabPath}: menu item ${JSON.stringify(m).slice(0, 120)}`);
  }
  return out;
}

const items: NimbusItem[] = tabs.map((t) => {
  const label = String(t.tab);
  if (Array.isArray(t.menu))
    return {
      label,
      items: convertMenu(t.menu as Obj[], label),
      collapsed: false,
    };
  if (Array.isArray(t.pages))
    return {
      label,
      items: convertPages(t.pages as Json[], label),
      collapsed: false,
    };
  if (Array.isArray(t.groups))
    return {
      label,
      items: (t.groups as Obj[]).flatMap((g) => convertGroupEntries(g, label)),
      collapsed: false,
    };
  skipped.push(`tab ${label}: unsupported shape`);
  return { label, items: [], collapsed: false };
});

// Enrich every API link, whether authored as a page, operation pointer, or tag group.
// Keys use pageLink so localized navigation receives the same operation metadata.
if (!previewRemote) {
  const apiPages = new Map(
    [...getApiOperations("cloud"), ...getApiOperations("clickstack")].map(
      (operation) => [pageLink(operation.route), operation],
    ),
  );
  const enrichApiLinks = (nodes: NimbusItem[]) => {
    for (const item of nodes) {
      if ("items" in item) {
        enrichApiLinks(item.items);
        continue;
      }
      const operation = apiPages.get(item.link);
      if (!operation) continue;
      item.statusBadge = operation.badge;
      item.deprecated = operation.operation.deprecated || undefined;
    }
  };
  enrichApiLinks(items);
}

const outFile = path.join(
  outDir,
  locale ? `sidebar.items.${locale}.json` : "sidebar.items.json",
);
fs.writeFileSync(outFile, JSON.stringify(items, null, 2) + "\n");

// ---------------------------------------------------------------- nav vs disk
const SECTIONS = [
  "get-started",
  "concepts",
  "guides",
  "reference",
  "products",
  "clickstack",
  "integrations",
  "resources",
  "chdb",
];
const onDisk: string[] = [];
(function walk(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith("_") || e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.mdx?$/.test(e.name) && !isHousekeepingPage(e.name))
      onDisk.push(path.relative(contentRoot, p).replace(/\.mdx?$/, ""));
  }
})(contentRoot);
const stalePages = new Set(
  staleSiblingPages(contentRoot, SECTIONS).map((p) => p.replace(/\.mdx?$/, "")),
);
const inSections = onDisk.filter((p) => {
  if (!SECTIONS.some((s) => p.startsWith(s + "/"))) return false;
  if (stalePages.has(p)) return false;
  if (!scope.reference && p.startsWith("reference/")) return false;
  if (previewRemote) return p.startsWith(`${previewRemote.mount}/`);
  if (!scope.remotes && remotes.some((remote) => p.startsWith(`${remote.mount}/`))) return false;
  return true;
});
const seenRel = new Set(
  [...seenPages].map((p) =>
    canonicalPagePath(locale && p.startsWith(locale + "/") ? p.slice(locale.length + 1) : p),
  ),
);
const orphans = inSections.filter((p) => !seenRel.has(canonicalPagePath(p)));

const reportDir = path.join(root, "reports");
fs.mkdirSync(reportDir, { recursive: true });
const report = [
  `# Navigation vs disk (${locale ?? "en"}, generated ${new Date().toISOString().slice(0, 10)})`,
  "",
  `- Tabs: ${items.length}; pages referenced by navigation: ${seenPages.size}; in-scope content pages on disk: ${inSections.length}.`,
  `- Navigation entries without a file: ${missing.length}.`,
  `- Files not referenced by navigation (orphans, still built and reachable by URL): ${orphans.length}.`,
  `- Groups whose authored order differs from alphabetical disk order: ${orderDrift.length}.`,
  `- Navigation constructs skipped by the generator: ${skipped.length}.`,
  "",
  "## Navigation entries without a file",
  ...missing.map((m) => `- ${m}`),
  "",
  "## Orphans (on disk, not in navigation)",
  ...orphans.map((o) => `- ${o}`),
  "",
  "## Groups with authored order != alphabetical",
  ...orderDrift.map((o) => `- ${o}`),
  "",
  "## Skipped constructs",
  ...skipped.map((s) => `- ${s}`),
  "",
].join("\n");
fs.writeFileSync(
  path.join(reportDir, locale ? `nav-vs-disk.${locale}.md` : "nav-vs-disk.md"),
  report,
);

console.log(
  `gen-sidebar: ${items.length} tabs, ${seenPages.size} pages -> ${path.relative(root, outFile)}; ` +
    `${missing.length} missing, ${orphans.length} orphans, ${orderDrift.length} groups reordered, ${skipped.length} skipped`,
);
