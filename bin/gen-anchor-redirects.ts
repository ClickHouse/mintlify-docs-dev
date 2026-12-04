// Extract fragment redirects for the client-side redirect script. Server-side
// redirects are configured by Vercel in vercel.json.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const base = "/docs";
type Redirect = { source: string; destination: string };

function withBase(value: string): string {
  return /^https?:\/\//.test(value) || value === base || value.startsWith(`${base}/`)
    ? value
    : `${base}${value}`;
}

const redirects = JSON.parse(
  fs.readFileSync(path.join(root, "_site/redirects.json"), "utf8"),
) as Redirect[];
const anchors = redirects
  .filter(({ source }) => source.trim().includes("#"))
  .map(({ source, destination }) => ({
    source: withBase(source.trim()),
    destination: withBase(destination.trim()),
  }));

const output = path.join(root, "src/generated/anchor-redirects.json");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(anchors, null, 2)}\n`);
console.log(`gen-anchor-redirects: ${anchors.length} fragment redirects`);
