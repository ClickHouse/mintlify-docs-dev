/**
 * Prepare the legacy Galaxy implementation as a Nimbus static asset.
 *
 * Its event envelope is shared with the marketing site, so retain the tested
 * implementation verbatim.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const input = path.join(root, "_site/customizations/galaxy.js");
const output = path.join(root, "src/generated/galaxy.js");
const source = fs.readFileSync(input, "utf8");

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, source);
