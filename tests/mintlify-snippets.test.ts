import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mintlifySnippets } from "../src/plugins/vite-mintlify-snippets.ts";

function writeFile(root: string, relativePath: string, contents = "") {
  const file = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}

test("resolves snippets from the importing remote before shared snippets", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mintlify-snippets-"));
  try {
    writeFile(root, "src/compat/interactive-components.json", '{"components":[]}');
    writeFile(root, "remotes.json", '{"remotes":[{"mount":"products/clickhouse-private"}]}');
    const remoteSnippet = writeFile(
      root,
      "products/clickhouse-private/snippets/chart-values/onprem-clickhouse-cluster.mdx",
      "Remote snippet",
    );
    writeFile(root, "snippets/chart-values/onprem-clickhouse-cluster.mdx", "Shared snippet");
    const importer = writeFile(root, "products/clickhouse-private/reference/chart-values.mdx");
    const plugin = mintlifySnippets();
    plugin.configResolved?.({ root } as never);

    assert.equal(
      plugin.resolveId?.("/snippets/chart-values/onprem-clickhouse-cluster.mdx", importer, {} as never),
      `\0clickhouse:snippet-mdx:${remoteSnippet}`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
