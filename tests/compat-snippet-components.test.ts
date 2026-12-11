import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(root, "src/compat/interactive-components.json"), "utf8"));

test("interactive snippet components have a source file and support flat component paths", () => {
  for (const name of ["CloudRegionsMap", "PreviewFeatures", "ClickStackLogoCard"]) {
    assert.ok(manifest.components.includes(name));
    const nested = path.join(root, "snippets/components", name, `${name}.jsx`);
    const flat = path.join(root, "snippets/components", `${name}.jsx`);
    assert.ok(fs.existsSync(nested) || fs.existsSync(flat), `${name} source is missing`);
  }
  const plugin = fs.readFileSync(path.join(root, "src/plugins/vite-mintlify-snippets.ts"), "utf8");
  assert.match(plugin, /Treat both forms/);
});
