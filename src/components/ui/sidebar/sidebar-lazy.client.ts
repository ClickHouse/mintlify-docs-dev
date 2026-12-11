/**
 * Loads a collapsed sidebar group's children on first expand. The group
 * renders a `<ul data-nb-lazy-src>` placeholder (/nav/<key>/); the fragment at that URL is
 * the same markup SidebarChildren renders at build time. Newly inserted
 * collapsibles are wired with Nimbus's disclosure primitive.
 */
import { makeDisclosure } from "@cloudflare/nimbus-docs/client";

const loadedFragments = new Map<string, Element>();

declare global {
  interface Window {
    __chSidebarLazyBound?: boolean;
    __chRestoreSidebarDisclosures?: (root: Element) => void;
  }
}

export function bindCollapsibles(root: Element) {
  root.querySelectorAll<HTMLElement>("[data-nb-collapsible]").forEach((el) => {
    if (el.dataset.chBound) return;
    const trigger = Array.from(el.querySelectorAll<HTMLElement>("[data-nb-collapsible-trigger]"))
      .find((candidate) => candidate.closest("[data-nb-collapsible]") === el);
    const content = Array.from(el.querySelectorAll<HTMLElement>("[data-nb-collapsible-content]"))
      .find((candidate) => candidate.closest("[data-nb-collapsible]") === el);
    if (!trigger || !content) return;
    el.dataset.chBound = "";
    makeDisclosure({ trigger, content, defaultOpen: el.dataset.nbDefaultOpen === "true" });
  });
}

function replacePlaceholder(placeholder: HTMLElement, fragment: Element): Element {
  // Keep the cached markup free of live disclosure state and generated IDs.
  const list = fragment.cloneNode(true) as Element;
  placeholder.replaceWith(list);
  window.__chRestoreSidebarDisclosures?.(list);
  return list;
}

function openPlaceholders(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-nb-lazy-src]")).filter((placeholder) =>
    placeholder.closest("[data-nb-collapsible-content]")?.getAttribute("data-nb-state") === "open",
  );
}

export function restoreLoadedSidebarGroups(root: ParentNode): void {
  for (const placeholder of openPlaceholders(root)) {
    const url = placeholder.dataset.nbLazySrc;
    const fragment = url ? loadedFragments.get(url) : undefined;
    if (fragment) restoreLoadedSidebarGroups(replacePlaceholder(placeholder, fragment));
  }
}

async function load(placeholder: HTMLElement) {
  const url = placeholder.getAttribute("data-nb-lazy-src");
  if (!url) return;
  placeholder.removeAttribute("data-nb-lazy-src");
  placeholder.setAttribute("aria-busy", "true");
  try {
    let fragment = loadedFragments.get(url);
    if (!fragment) {
      const res = await fetch(url, { headers: { accept: "text/html" } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const tpl = document.createElement("template");
      tpl.innerHTML = (await res.text()).trim();
      const list = tpl.content.querySelector("[data-nb-sidebar-children]") ?? tpl.content.firstElementChild;
      if (!list) throw new Error("empty fragment");
      fragment = list;
      loadedFragments.set(url, fragment);
    }
    const list = replacePlaceholder(placeholder, fragment);
    bindCollapsibles(list);
    await loadOpenGroups(list);
  } catch (err) {
    placeholder.setAttribute("data-nb-lazy-src", url);
    placeholder.removeAttribute("aria-busy");
    console.error("[sidebar] could not load navigation fragment", url, err);
  }
}

export async function loadOpenGroups(root: ParentNode): Promise<void> {
  await Promise.all(openPlaceholders(root).map(load));
}

if (!window.__chSidebarLazyBound) {
  window.__chSidebarLazyBound = true;
  // Capture phase so the fetch starts before the disclosure toggles open.
  document.addEventListener(
    "click",
    (event) => {
      const trigger = (event.target as Element | null)?.closest("[data-nb-collapsible-trigger]");
      if (!trigger) return;
      const group = trigger.closest("[data-nb-sidebar-group]");
      const content = group?.querySelector(":scope > [data-nb-collapsible-content]");
      const placeholder = content?.querySelector<HTMLElement>("[data-nb-lazy-src]");
      if (placeholder) void load(placeholder);
    },
    true,
  );
}
