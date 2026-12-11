import assert from "node:assert/strict";
import test from "node:test";
import { revealActiveSidebarLink } from "../src/components/ui/sidebar/sidebar-scroll.ts";

function fixture(top: number, height = 32, viewportHeight = 400) {
  const initialScrollTop = 200;
  const host = {
    scrollTop: initialScrollTop,
    clientHeight: viewportHeight,
    getBoundingClientRect: () => ({ top: 100, bottom: 100 + viewportHeight }),
  };
  const active = {
    getBoundingClientRect: () => {
      const currentTop = top - (host.scrollTop - initialScrollTop);
      return { top: currentTop, bottom: currentTop + height, height };
    },
  };
  const root = {
    closest: () => host,
    querySelector: () => active,
  } as unknown as HTMLElement;
  return { host, root };
}

test("badge destination below the sidebar viewport is centered", () => {
  const { host, root } = fixture(900);
  revealActiveSidebarLink(root);
  assert.equal(host.scrollTop, 816);
});

test("history destination above the sidebar viewport is centered", () => {
  const { host, root } = fixture(80);
  revealActiveSidebarLink(root);
  assert.equal(host.scrollTop, -4); // The browser clamps this to the scroll range.
});

test("ordinary sidebar navigation preserves scroll when the destination is visible", () => {
  for (const top of [100, 250, 468]) {
    const { host, root } = fixture(top);
    revealActiveSidebarLink(root);
    assert.equal(host.scrollTop, 200);
  }
});

test("a partially clipped destination is revealed", () => {
  const { host, root } = fixture(480);
  revealActiveSidebarLink(root);
  assert.equal(host.scrollTop, 396);
});

test("a matching tree restores its saved offset before checking visibility", () => {
  const { host, root } = fixture(250);
  revealActiveSidebarLink(root, 120);
  assert.equal(host.scrollTop, 120);
});

test("a matching tree still reveals an active destination outside the saved viewport", () => {
  const { host, root } = fixture(900);
  revealActiveSidebarLink(root, 120);
  assert.equal(host.scrollTop, 816);
});

test("pages without an active sidebar item do not change scroll", () => {
  const { host, root } = fixture(900);
  root.querySelector = () => null;
  revealActiveSidebarLink(root);
  assert.equal(host.scrollTop, 200);
});

test("hidden desktop sidebars and unmeasurable links are not scrolled", () => {
  for (const args of [[900, 32, 0], [900, 0, 400]]) {
    const { host, root } = fixture(...args as [number, number, number]);
    revealActiveSidebarLink(root);
    assert.equal(host.scrollTop, 200);
  }
});
