import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Supply Astro's build-time base in the Node test runner, using the real helpers.
const baseUrl = new URL("../src/lib/base.ts", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./base" && context.parentURL?.endsWith("/sidebar-lazy.ts"))
      return nextResolve(baseUrl, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url === baseUrl)
      return { ...result, source: String(result.source).replace("import.meta.env.BASE_URL", '"/docs"') };
    return result;
  },
});
const { buildRailFromConfig, collectGroups, sectionsFromConfig } = await import("../src/lib/sidebar-lazy.ts");
hooks.deregister();

const shared = { label: "Overview", link: "/clickstack/overview" };
const managed = { label: "Vue gérée", railRoot: true, items: [
  { label: "Home", link: "/clickstack/observability" },
  { label: "Self-managed", items: [{ label: "Overview", link: "/clickstack/self-configured/overview" }] },
] };
const oss = { label: "Code ouvert", railRoot: true, items: [shared,
  { label: "Guides", items: [{ label: "Deployment", link: "/clickstack/deployment/oss" }] },
] };
const navigation = [
  { label: "Home", items: [{ label: "Home", link: "/" }] },
  { label: "Databases", items: [{ label: "ClickHouse", items: [{ label: "Start", link: "/get-started" }] }] },
  { label: "Products", items: [
    { label: "Applications", items: [{ label: "Observability", items: [managed, oss] }] },
    // The same OSS landing also appears as a direct top-menu link.
    { label: "Open source", items: [{ label: "ClickStack", link: shared.link }] },
  ] },
];

test("OSS pages contain only the selected dropdown, preserving the lazy fragment path", () => {
  const rail = buildRailFromConfig(navigation, "/docs/clickstack/deployment/oss/");
  assert.deepEqual(rail.map(x => x.label), ["Overview", "Guides"]);
  const group = rail[1];
  assert.equal(group.type, "group");
  assert.equal(group._lazyKey, "applications/observability/code-ouvert/guides");
  assert(collectGroups(navigation).some(x => x.key === group._lazyKey));
  assert.equal(group.children[0].isCurrent, true);
});

test("managed and self-configured routes share the managed dropdown", () => {
  for (const path of ["observability", "self-configured/overview"])
    assert.deepEqual(buildRailFromConfig(navigation, `/docs/clickstack/${path}`).map(x => x.label), ["Home", "Self-managed"]);
});

test("duplicate menu links do not override the dropdown and header remains on Products", () => {
  assert.deepEqual(buildRailFromConfig(navigation, "/docs/clickstack/overview").map(x => x.label), ["Overview", "Guides"]);
  assert.deepEqual(sectionsFromConfig(navigation, "/docs/clickstack/overview").filter(x => x.isActive).map(x => x.label), ["Products"]);
});

test("ordinary documentation groups retain their existing scope", () => {
  assert.deepEqual(buildRailFromConfig(navigation, "/docs/get-started").map(x => x.label), ["Start"]);
});

test("localized fragment prefixes survive dropdown scoping", () => {
  const rail = buildRailFromConfig(navigation, "/docs/clickstack/deployment/oss", ["fr"]);
  assert.equal(rail[1]._lazyKey, "fr/applications/observability/code-ouvert/guides");
});
