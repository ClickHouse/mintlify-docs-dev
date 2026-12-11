import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { injectReact } from "../src/plugins/vite-mintlify-snippets.ts";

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

test("runtime Inkeep scripts are exactly pinned and served first-party", () => {
  const packageJson = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.equal(packageJson.dependencies["@inkeep/cxkit-js"], "0.5.119");
  assert.equal(packageJson.dependencies["@inkeep/cxkit-mintlify"], "0.5.119");
  assert.equal(packageJson.dependencies["@inkeep/cxkit-react"], "0.5.119");

  const sources = [
    "snippets/components/GlobalSearch/GlobalSearch.jsx",
    "snippets/components/SectionSearch/SectionSearch.jsx",
  ];

  for (const source of sources) {
    const contents = read(source);
    assert.match(contents, /\/docs\/vendor\/inkeep\/0\.5\.119\/cxkit-js\.js/);
    assert.doesNotMatch(contents, /cdn\.jsdelivr\.net/);
    assert.match(contents, /sha384-\+Gf6Mr27hHCxYbuIDvsYAH5kgS5v8WYmSCrsokwyFn0SDpTn0sdeq88sHj3nphi0/);
    assert.match(contents, /\.integrity\s*=/);
  }

  const modal = read("_site/customizations/inkeep-init.js");
  assert.match(modal, /\/docs\/vendor\/inkeep\/0\.5\.119\/cxkit-mintlify\.js/);
  assert.doesNotMatch(modal, /cdn\.jsdelivr\.net/);
  assert.match(modal, /sha384-OKNhfMZ\+h0gW6FG70qh63B4y84W9fnZj2w7OfxSvMJF38jlZOgah0YnAXZ499OnJ/);

  const publicAssets = read("bin/prepare-public.ts");
  assert.match(publicAssets, /const INKEEP_VERSION = "0\.5\.119"/);
  assert.match(publicAssets, /node_modules["], asset\.packageName/);
  assert.match(publicAssets, /"vendor", "inkeep", INKEEP_VERSION/);
  assert.match(publicAssets, /expected \$\{asset\.packageName\}@\$\{INKEEP_VERSION\}/);

  const snippetsPlugin = read("src/plugins/vite-mintlify-snippets.ts");
  assert.match(snippetsPlugin, /INKEEP_CXKIT_JS_CDN_RE/);
  assert.match(snippetsPlugin, /code = code\.replace\(INKEEP_CXKIT_JS_CDN_RE, INKEEP_CXKIT_JS_URL\)/);

  const localizedSnippet = injectReact(read("snippets/ja/components/GlobalSearch/GlobalSearch.jsx"));
  assert.doesNotMatch(localizedSnippet, /cdn\.jsdelivr\.net/);
  assert.match(localizedSnippet, /\/docs\/vendor\/inkeep\/0\.5\.119\/cxkit-js\.js/);

  const sri = (file: string) => `sha384-${createHash("sha384")
    .update(fs.readFileSync(path.join(root, file)))
    .digest("base64")}`;
  assert.equal(
    sri("node_modules/@inkeep/cxkit-js/dist/embed.js"),
    "sha384-+Gf6Mr27hHCxYbuIDvsYAH5kgS5v8WYmSCrsokwyFn0SDpTn0sdeq88sHj3nphi0",
  );
  assert.equal(
    sri("node_modules/@inkeep/cxkit-mintlify/dist/index.js"),
    "sha384-OKNhfMZ+h0gW6FG70qh63B4y84W9fnZj2w7OfxSvMJF38jlZOgah0YnAXZ499OnJ",
  );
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
