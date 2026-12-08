/** Reveal the destination without moving an already-visible sidebar link. */
export function revealActiveSidebarLink(root: HTMLElement, storedScroll?: number): void {
  const host = root.closest<HTMLElement>(".ch-sidebar-scroll");
  const active = root.querySelector<HTMLElement>("[aria-current='page']");
  if (!host || !active || host.clientHeight === 0) return;

  if (storedScroll !== undefined) host.scrollTop = storedScroll;

  const viewport = host.getBoundingClientRect();
  const link = active.getBoundingClientRect();
  if (link.height === 0) return;
  if (link.top < viewport.top || link.bottom > viewport.bottom) {
    host.scrollTop += link.top - viewport.top - (host.clientHeight - link.height) / 2;
  }
}
