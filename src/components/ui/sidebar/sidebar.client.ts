/** Sidebar runtime: filter, persistence, "/" shortcut. */

import { mount } from "@cloudflare/nimbus-docs/client";
import { loadOpenGroups } from "./sidebar-lazy.client";
import { revealActiveSidebarLink } from "./sidebar-scroll";

const STORAGE_KEY = "sidebar-state";
let sidebarNavigationScrollPending: number | undefined;
let sidebarNavigationScrollInFlight: number | undefined;

interface SidebarState {
  hash: string;
  open: Record<string, boolean>;
  scroll: number;
}

function ownedTrigger(group: HTMLElement): HTMLElement | undefined {
  return Array.from(group.querySelectorAll<HTMLElement>("[data-nb-collapsible-trigger]"))
    .find((candidate) => candidate.closest("[data-nb-sidebar-group]") === group);
}

function ownedLabel(group: HTMLElement): HTMLElement | undefined {
  return Array.from(group.querySelectorAll<HTMLElement>("[data-nb-sidebar-group-label]"))
    .find((candidate) => candidate.closest("[data-nb-sidebar-group]") === group);
}

function groupKey(group: HTMLElement): string {
  const labels: string[] = [];
  let current: HTMLElement | null = group;
  while (current) {
    const label = ownedLabel(current)?.textContent?.trim().replace(/\s+/g, " ") ?? "";
    labels.unshift(label);
    current = current.parentElement?.closest<HTMLElement>("[data-nb-sidebar-group]") ?? null;
  }
  return labels.join("\u001f");
}

export function initSidebar(root: HTMLElement): () => void {
  const teardowns: Array<() => void> = [];
  const persist = root.hasAttribute("data-nb-sidebar-persist");
  let storedScroll: number | undefined;
  if (persist) {
    try {
      const state = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
      if (state?.hash === root.dataset.nbSidebarHash && Number.isFinite(state.scroll)) {
        storedScroll = state.scroll;
      }
    } catch {}
  }

  // The incoming document carries the live offset during an Astro swap;
  // session storage is used only when loading a document from scratch.
  if (root.dataset.chSidebarScroll !== undefined) {
    storedScroll = Number(root.dataset.chSidebarScroll);
    delete root.dataset.chSidebarScroll;
  }

  // Apply the transferred offset before async lazy-group restoration. Waiting
  // for loadOpenGroups leaves the new sidebar visibly parked at the top and
  // then jumps it back several frames after the page swap.
  if (persist && storedScroll !== undefined) {
    const scrollHost = root.closest<HTMLElement>(".ch-sidebar-scroll");
    if (scrollHost) scrollHost.scrollTop = storedScroll;
  }

  const filterTeardown = initFilter(root);
  if (filterTeardown) teardowns.push(filterTeardown);

  if (persist) {
    const persistTeardown = initPersistence(root);
    if (persistTeardown) teardowns.push(persistTeardown);
  }

  // Nimbus mounts on initial load and astro:page-load. Wait for restored lazy
  // groups before measuring, then reveal only an offscreen active link. Never
  // use scrollIntoView here: it can also move the document away from a badge's
  // destination heading.
  let cancelled = false;
  const frame = requestAnimationFrame(async () => {
    await loadOpenGroups(root);
    if (cancelled) return;
    if (persist) {
      const scrollHost = root.closest<HTMLElement>(".ch-sidebar-scroll");
      if (root.hasAttribute("data-ch-sidebar-preserve-scroll") && storedScroll !== undefined) {
        // A sidebar link was necessarily visible when selected. Keep the rail
        // pixel-stable instead of re-centering each adjacent destination.
        if (scrollHost) scrollHost.scrollTop = storedScroll;
      } else {
        revealActiveSidebarLink(root, storedScroll);
      }
      root.removeAttribute("data-ch-sidebar-preserve-scroll");
    }
  });
  teardowns.push(() => {
    cancelled = true;
    cancelAnimationFrame(frame);
  });

  return () => teardowns.forEach((t) => t());
}

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

function initFilter(root: HTMLElement): (() => void) | null {
  const input = root.querySelector<HTMLInputElement>("[data-nb-sidebar-filter-input]");
  // SidebarFilter sits above the scroll container that owns Sidebar. Resolve
  // it from the enclosing navigation region so the desktop rail and the
  // cloned mobile drawer share the same binding path.
  const inputElement =
    input ?? root.closest("nav")?.querySelector<HTMLInputElement>("[data-nb-sidebar-filter-input]") ?? null;
  if (!inputElement) return null;

  function handleInput() {
    const query = inputElement!.value.trim().toLowerCase();
    if (!query) {
      resetFilter(root);
      return;
    }
    applyFilter(root, query);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      inputElement!.value = "";
      handleInput();
      inputElement!.blur();
    }
  }

  inputElement.addEventListener("input", handleInput);
  inputElement.addEventListener("keydown", handleKeydown);

  return () => {
    inputElement.removeEventListener("input", handleInput);
    inputElement.removeEventListener("keydown", handleKeydown);
    resetFilter(root);
  };
}

function resetFilter(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>("[data-nb-sidebar-hidden]").forEach((el) => {
    el.removeAttribute("data-nb-sidebar-hidden");
  });
  // Reset groups opened by the filter back to their saved state.
  root
    .querySelectorAll<HTMLElement>("[data-nb-sidebar-group][data-nb-opened-by-filter]")
    .forEach((group) => {
      const trigger = ownedTrigger(group);
      trigger?.click();
      group.removeAttribute("data-nb-opened-by-filter");
    });
}

function applyFilter(root: HTMLElement, query: string): void {
  const links = root.querySelectorAll<HTMLElement>("[data-nb-sidebar-link]");
  const groups = root.querySelectorAll<HTMLElement>("[data-nb-sidebar-group]");

  links.forEach((link) => link.setAttribute("data-nb-sidebar-hidden", ""));
  groups.forEach((group) => group.setAttribute("data-nb-sidebar-hidden", ""));

  links.forEach((link) => {
    const text = link.textContent?.toLowerCase() ?? "";
    if (!text.includes(query)) return;
    link.removeAttribute("data-nb-sidebar-hidden");
    revealAncestors(link, root);
  });

  groups.forEach((group) => {
    const label = group.querySelector("[data-nb-sidebar-group-label]");
    const text = label?.textContent?.toLowerCase() ?? "";
    if (!text.includes(query)) return;
    group.removeAttribute("data-nb-sidebar-hidden");
    openGroup(group);
    group.querySelectorAll<HTMLElement>("[data-nb-sidebar-link], [data-nb-sidebar-group]")
      .forEach((child) => child.removeAttribute("data-nb-sidebar-hidden"));
  });
}

function revealAncestors(el: HTMLElement, scope: Element): void {
  let parent: HTMLElement | null = el.parentElement;
  while (parent && parent !== scope) {
    if (parent.hasAttribute("data-nb-sidebar-group")) {
      parent.removeAttribute("data-nb-sidebar-hidden");
      openGroup(parent);
    }
    parent = parent.parentElement;
  }
}

function openGroup(group: HTMLElement): void {
  const trigger = ownedTrigger(group);
  if (!trigger) return;
  if (trigger.getAttribute("data-nb-state") === "open") return;
  group.setAttribute("data-nb-opened-by-filter", "");
  trigger.click();
}

// ---------------------------------------------------------------------------
// Persistence (open state + scroll)
// ---------------------------------------------------------------------------

function initPersistence(root: HTMLElement): (() => void) | null {
  // The fixed <aside> clips overflow; the nested navigation pane owns the
  // actual scrollbar. Persist that pane so its position survives route swaps.
  const scrollHost: HTMLElement =
    root.closest<HTMLElement>(".ch-sidebar-scroll") ??
    root.closest<HTMLElement>("aside") ??
    root;
  const hash = root.dataset.nbSidebarHash ?? "";

  function markSidebarNavigation(target: EventTarget | null): void {
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>("a[href]");
    if (!link || !root.contains(link) || link.target === "_blank") return;

    const destination = new URL(link.href, location.href);
    const isNavigation =
      destination.origin === location.origin &&
      (destination.pathname !== location.pathname || destination.search !== location.search);
    sidebarNavigationScrollPending = isNavigation ? scrollHost.scrollTop : undefined;
  }

  // Record the source before Astro's click interception starts the transition.
  // Keyboard activation is captured on keydown for the same reason.
  function handleSidebarPointerDown(event: PointerEvent): void {
    sidebarNavigationScrollPending = undefined;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    markSidebarNavigation(event.target);
  }

  function handleSidebarKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.key !== "Enter") return;
    sidebarNavigationScrollPending = undefined;
    markSidebarNavigation(event.target);
  }

  root.addEventListener("pointerdown", handleSidebarPointerDown);
  root.addEventListener("keydown", handleSidebarKeyDown);

  function readState(): SidebarState {
    const groups = root.querySelectorAll<HTMLElement>("[data-nb-sidebar-group]");
    const open: Record<string, boolean> = {};
    groups.forEach((group) => {
      const trigger = ownedTrigger(group);
      // Fixed section headings have no disclosure trigger and always remain
      // open. Recording them as open also repairs state written by older code.
      open[groupKey(group)] = !trigger || trigger.getAttribute("data-nb-state") === "open";
    });
    return { hash, open, scroll: scrollHost.scrollTop };
  }

  function save() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(readState()));
    } catch {}
  }

  let saveFrame = 0;
  function scheduleSave() {
    if (saveFrame) return;
    saveFrame = requestAnimationFrame(() => {
      saveFrame = 0;
      save();
    });
  }

  // Observe the whole tree so disclosures inserted by lazy navigation
  // fragments are persisted too. A restored or lazy-loaded branch can update
  // many disclosure attributes together, so persist at most once per frame.
  const observer = new MutationObserver(scheduleSave);
  observer.observe(root, {
    subtree: true,
    attributes: true,
    attributeFilter: ["data-nb-state"],
  });

  function handleVisibility() {
    if (document.visibilityState === "hidden") save();
  }
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pagehide", save);

  function handleScroll() {
    scheduleSave();
  }
  scrollHost.addEventListener("scroll", handleScroll);

  return () => {
    // Nimbus tears down mounted components on astro:before-swap, before a
    // listener registered by this component would run. Save synchronously here
    // so the destination receives the outgoing tree's actual scroll position.
    save();
    observer.disconnect();
    root.removeEventListener("pointerdown", handleSidebarPointerDown);
    root.removeEventListener("keydown", handleSidebarKeyDown);
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("pagehide", save);
    scrollHost.removeEventListener("scroll", handleScroll);
    cancelAnimationFrame(saveFrame);
  };
}

// ---------------------------------------------------------------------------
// Global `/` shortcut — bound once at module load
// ---------------------------------------------------------------------------

(function bindFilterShortcut() {
  if (document.documentElement.hasAttribute("data-nb-sidebar-shortcut-bound")) return;
  document.documentElement.setAttribute("data-nb-sidebar-shortcut-bound", "");

  document.addEventListener("keydown", (e) => {
    if (e.key !== "/") return;
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable)
    ) {
      return;
    }
    const desktopInput = document.querySelector<HTMLInputElement>(
      "[data-nb-sidebar-persist] ~ * [data-nb-sidebar-filter-input], [data-nb-desktop-sidebar] [data-nb-sidebar-filter-input]",
    );
    if (!desktopInput) return;
    e.preventDefault();
    desktopInput.focus();
  });
})();

// Transfer position only between identical navigation trees. Register before
// mount so this runs while the outgoing sidebar is still mounted.
let pendingSidebarScroll: number | undefined;

document.addEventListener("astro:before-preparation", () => {
  sidebarNavigationScrollInFlight = sidebarNavigationScrollPending;
  sidebarNavigationScrollPending = undefined;
});

document.addEventListener("astro:before-swap", (event) => {
  const current = document.querySelector<HTMLElement>("[data-nb-sidebar-persist]");
  const incoming = (event as Event & { newDocument: Document }).newDocument
    .querySelector<HTMLElement>("[data-nb-sidebar-persist]");
  const host = current?.closest<HTMLElement>(".ch-sidebar-scroll");
  if (host && current && incoming && current.dataset.nbSidebarHash === incoming.dataset.nbSidebarHash) {
    // Nimbus can reposition the outgoing rail while handling the click. For a
    // sidebar navigation, transfer the offset captured before that handling.
    pendingSidebarScroll = sidebarNavigationScrollInFlight ?? host.scrollTop;
    incoming.dataset.chSidebarScroll = String(pendingSidebarScroll);
    if (sidebarNavigationScrollInFlight !== undefined) {
      incoming.setAttribute("data-ch-sidebar-preserve-scroll", "");
    }
  } else {
    pendingSidebarScroll = undefined;
  }
});

// Restore in the swap lifecycle, before the sidebar island remounts or its
// lazy groups finish loading. This avoids exposing a frame at scrollTop=0.
document.addEventListener("astro:after-swap", () => {
  const transferredScroll = pendingSidebarScroll;
  pendingSidebarScroll = undefined;
  sidebarNavigationScrollInFlight = undefined;
  if (transferredScroll === undefined) return;
  const incoming = document.querySelector<HTMLElement>("[data-nb-sidebar-persist]");
  const host = incoming?.closest<HTMLElement>(".ch-sidebar-scroll");
  if (host) host.scrollTop = transferredScroll;
});

mount("[data-nb-sidebar]", initSidebar);
