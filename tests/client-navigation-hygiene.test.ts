import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("ClientRouter navigation keeps the legacy anchor clearance and persistent controls", () => {
  const layout = read("src/layouts/BaseLayout.astro");
  assert.match(layout, /<ClientRouter\s*\/>/);
  assert.match(layout, /window\.__nbShellNavigationBound/);
  assert.match(layout, /event\.navigationType === "traverse"/);
  assert.match(layout, /astro:after-swap/);
  assert.match(layout, /astro:page-load/);
  assert.match(read("src/styles/prose.css"), /scroll-margin-top:\s*180px/);
  assert.match(
    read("src/components/HomepageNavbarCta.astro"),
    /transition:persist=\{`navbar-cta-/,
  );
});

test("feedback reports the current page with the documentation issue form", () => {
  const feedback = read("src/components/Feedback.astro");
  assert.match(feedback, /60_documentation-issue\.yaml/);
  assert.match(feedback, /issueUrl\.searchParams\.set\("page", Astro\.url\.pathname\)/);
});

test("runtime Inkeep scripts are exactly pinned and protected with SRI", () => {
  const sources = [
    "snippets/components/GlobalSearch/GlobalSearch.jsx",
    "snippets/components/SectionSearch/SectionSearch.jsx",
  ];

  for (const source of sources) {
    const contents = read(source);
    assert.match(contents, /@inkeep\/cxkit-js@0\.5\.119\/dist\/embed\.js/);
    assert.match(contents, /sha384-\+Gf6Mr27hHCxYbuIDvsYAH5kgS5v8WYmSCrsokwyFn0SDpTn0sdeq88sHj3nphi0/);
    assert.match(contents, /\.integrity\s*=/);
    assert.match(contents, /\.crossOrigin\s*=\s*['"]anonymous['"]/);
  }

  const modal = read("_site/customizations/inkeep-init.js");
  assert.match(modal, /@inkeep\/cxkit-mintlify@0\.5\.119\/dist\/index\.js/);
  assert.match(modal, /sha384-OKNhfMZ\+h0gW6FG70qh63B4y84W9fnZj2w7OfxSvMJF38jlZOgah0YnAXZ499OnJ/);
  assert.match(modal, /script\.crossOrigin\s*=\s*['"]anonymous['"]/);
});

test("Nimbus MutationObservers schedule their work per animation frame", () => {
  for (const source of [
    "src/components/ui/sidebar/sidebar.client.ts",
    "src/components/ui/dialog/dialog.client.ts",
    "src/scripts/kapa.ts",
  ]) {
    const contents = read(source);
    assert.doesNotMatch(contents, /new MutationObserver\((?:save|sync|preserveWidgetContainer)\)/);
    assert.match(contents, /new MutationObserver\(schedule/);
    assert.match(contents, /requestAnimationFrame/);
  }
});
