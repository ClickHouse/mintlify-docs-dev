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
  assert.match(layout, /historyScrollByEntry\.set\(currentHistoryIndex/);
  assert.match(layout, /historyScrollByEntry\.get\(targetHistoryIndex\)/);
  assert.doesNotMatch(layout, /historyScrollByEntry\.(?:set|get)\(event\.(?:from|to)\.href/);
  assert.match(
    layout,
    /astro:after-swap[\s\S]*historyScrollDeadline = performance\.now\(\) \+ HISTORY_SCROLL_TIMEOUT_MS/,
  );
  assert.doesNotMatch(
    layout,
    /astro:before-preparation[\s\S]*historyScrollDeadline = performance\.now\(\)[\s\S]*astro:before-swap/,
  );
  assert.match(layout, /window\.addEventListener\("wheel", cancelPendingHistoryScroll/);
  assert.match(layout, /window\.addEventListener\("touchstart", cancelPendingHistoryScroll/);
  assert.match(layout, /HISTORY_SCROLL_KEYS\.has\(event\.key\)\) cancelPendingHistoryScroll\(event\)/);
  assert.match(layout, /event && \(!event\.isTrusted \|\| !historyScrollCanCancel\)/);
  assert.match(layout, /astro:after-swap[\s\S]*historyScrollCanCancel = pendingHistoryScroll !== undefined/);
  assert.doesNotMatch(layout, /astro:before-preparation[\s\S]*historyScrollCanCancel = true[\s\S]*astro:before-swap/);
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

test("Astro Inkeep integrations use the exact bundled React package", () => {
  const packageJson = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.equal(packageJson.dependencies["@inkeep/cxkit-react"], "0.5.119");
  assert.equal(packageJson.dependencies["@inkeep/cxkit-js"], undefined);
  assert.equal(packageJson.dependencies["@inkeep/cxkit-mintlify"], undefined);

  const sources = [
    "src/components/InkeepSearch.tsx",
    "snippets/components/GlobalSearch/GlobalSearch.jsx",
    "snippets/components/SectionSearch/SectionSearch.jsx",
  ];

  for (const source of sources) {
    const contents = read(source);
    assert.match(contents, /from ["']@inkeep\/cxkit-react["']/);
    assert.doesNotMatch(contents, /cdn\.jsdelivr\.net/);
    assert.doesNotMatch(contents, /document\.createElement\(["']script["']\)/);
  }
  assert.match(read("src/layouts/BaseLayout.astro"), /<InkeepSearch client:only="react"\s*\/>/);
  assert.match(read("snippets/components/GlobalSearch/GlobalSearch.jsx"), /<InkeepEmbeddedSearch \{\.\.\.config\} \/>/);
  assert.match(read("snippets/components/SectionSearch/SectionSearch.jsx"), /<InkeepEmbeddedSearch \{\.\.\.config\} \/>/);

  // The docs.json customization is a legacy Mintlify fallback. It remains a
  // runtime embed, so require an exact version, SRI, and anonymous CORS.
  const modal = read("_site/customizations/inkeep-init.js");
  assert.match(modal, /@inkeep\/cxkit-mintlify@0\.5\.119\/dist\/index\.js/);
  assert.match(modal, /sha384-OKNhfMZ\+h0gW6FG70qh63B4y84W9fnZj2w7OfxSvMJF38jlZOgah0YnAXZ499OnJ/);
  assert.match(modal, /script\.crossOrigin = ['"]anonymous['"]/);

  const wrappers = read("bin/gen-compat-wrappers.ts");
  assert.match(wrappers, /PACKAGE_INKEEP_COMPONENTS/);
  assert.match(wrappers, /PACKAGE_INKEEP_COMPONENTS\.has\(name\) \? 'client:load' : 'client:visible'/);
  assert.match(wrappers, /v\.locale !== null && PACKAGE_INKEEP_COMPONENTS\.has\(name\)/);
  const snippetsPlugin = read("src/plugins/vite-mintlify-snippets.ts");
  assert.match(snippetsPlugin, /PACKAGE_INKEEP_COMPONENTS\.has\(m\[3\]\) \? "" : \(m\[1\] \?\? ""\)/);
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
