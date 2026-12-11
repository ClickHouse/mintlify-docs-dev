/**
 * Build the public asset view consumed by Astro.
 *
 * Full builds retain the existing public trees. A remote preview exposes only
 * shared chrome icons and explicitly declared assets from its selected mount,
 * preventing Astro from copying the entire documentation image corpus.
 */
import fs from "node:fs";
import path from "node:path";
import { interpolateDocsVariables, readDocsVariables } from "../src/lib/docs-variables.ts";
import { readScope } from "../src/lib/scope.ts";

interface RemoteAsset { source: string; mount: string }
interface Remote { name: string; repo: string; mount: string; assets?: RemoteAsset[] }

const root = process.cwd();
const scope = readScope(root);
const output = path.join(root, ".remote", "public-build");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "remotes.json"), "utf8")) as { remotes: Remote[] };
const INKEEP_VERSION = "0.5.119";
const INKEEP_VENDOR_ASSETS = [
  { packageName: "@inkeep/cxkit-js", source: "dist/embed.js", destination: "cxkit-js.js" },
  { packageName: "@inkeep/cxkit-mintlify", source: "dist/index.js", destination: "cxkit-mintlify.js" },
] as const;

function relativeManifestPath(value: string, field: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.split("/").includes("..")) {
    throw new Error(`prepare-public: ${field} must be a non-empty relative path`);
  }
  return normalized;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function interpolateRemoteVariables(remote: Remote): { files: number; replacements: number } {
  const directory = path.join(root, remote.mount);
  const configFile = path.join(directory, "docs.json");
  if (!fs.existsSync(configFile)) return { files: 0, replacements: 0 };

  const config = JSON.parse(fs.readFileSync(configFile, "utf8")) as { variables?: unknown };
  const variables = readDocsVariables(config.variables, `${remote.name}/docs.json`);
  if (!variables) return { files: 0, replacements: 0 };

  let files = 0;
  let replacements = 0;
  const visit = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.mdx?$/.test(entry.name)) {
        const original = fs.readFileSync(file, "utf8");
        const result = interpolateDocsVariables(original, variables, path.relative(root, file));
        if (result.replacements) {
          fs.writeFileSync(file, result.content);
          files++;
          replacements += result.replacements;
        }
      }
    }
  };
  visit(directory);
  return { files, replacements };
}

function rewriteRemoteAssetUrls(remote: Remote): number {
  const assets = (remote.assets ?? []).map((asset, index) => ({
    source: relativeManifestPath(asset.source, `${remote.name}.assets[${index}].source`),
    mount: relativeManifestPath(asset.mount, `${remote.name}.assets[${index}].mount`),
  }));
  if (!assets.length) return 0;

  const directory = path.join(root, remote.mount);
  let changed = 0;
  const visit = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.mdx?$/.test(entry.name)) {
        const original = fs.readFileSync(file, "utf8");
        let rewritten = original;
        for (const asset of assets) {
          const pattern = new RegExp(`(^|[^A-Za-z0-9/_-])/${escapeRegExp(asset.source)}/`, "gm");
          rewritten = rewritten.replace(pattern, (_match, prefix: string) => `${prefix}/${asset.mount}/`);
        }
        if (rewritten !== original) {
          fs.writeFileSync(file, rewritten);
          changed++;
        }
      }
    }
  };
  visit(directory);
  return changed;
}

function materialize(source: string, destination: string): void {
  if (!fs.existsSync(source)) throw new Error(`prepare-public: asset source does not exist: ${source}`);
  if (fs.existsSync(destination)) {
    throw new Error(`prepare-public: asset destination collides: ${destination}`);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const resolvedSource = fs.realpathSync(source);
  const sourceStat = fs.statSync(resolvedSource);
  if (sourceStat.isDirectory()) {
    fs.cpSync(resolvedSource, destination, { recursive: true, dereference: true });
  } else {
    fs.copyFileSync(resolvedSource, destination);
  }
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

if (scope.deployTarget === "translations") {
  // Locale routes reference the shared `/docs/images` and `/docs/img` paths,
  // which the default English application owns. Do not copy that corpus into
  // the translation project's build workspace or deployment.
} else if (scope.remotePreview) {
  materialize(path.join(root, "public", "favicon.svg"), path.join(output, "favicon.svg"));
  materialize(path.join(root, "images", "logo.svg"), path.join(output, "images", "logo.svg"));
  materialize(path.join(root, "images", "icons"), path.join(output, "images", "icons"));
} else {
  for (const entry of fs.readdirSync(path.join(root, "public"))) {
    if (entry === "images" || entry === "img") continue;
    materialize(path.join(root, "public", entry), path.join(output, entry));
  }
  materialize(path.join(root, "images"), path.join(output, "images"));
  materialize(path.join(root, "img"), path.join(output, "img"));
}

// Serve the prebuilt Inkeep browser bundles from the docs origin so the CSP
// does not need to trust every script on a third-party CDN. The package and
// public URL versions intentionally move together to keep deploys cache-safe.
if (scope.deployTarget !== "translations") {
  for (const asset of INKEEP_VENDOR_ASSETS) {
    const packageRoot = path.join(root, "node_modules", asset.packageName);
    const packageManifest = JSON.parse(
      fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"),
    ) as { version?: string };
    if (packageManifest.version !== INKEEP_VERSION) {
      throw new Error(
        `prepare-public: expected ${asset.packageName}@${INKEEP_VERSION}, found ${packageManifest.version ?? "unknown"}`,
      );
    }
    materialize(
      path.join(packageRoot, asset.source),
      path.join(output, "vendor", "inkeep", INKEEP_VERSION, asset.destination),
    );
  }
}

for (const remote of manifest.remotes) {
  if (scope.remotePreview && scope.remotePreview.name !== remote.name) continue;
  const stateFile = path.join(root, ".remote", `${remote.name}.json`);
  if (!fs.existsSync(stateFile)) throw new Error(`prepare-public: missing fetch state for remote "${remote.name}"`);
  const state = JSON.parse(fs.readFileSync(stateFile, "utf8")) as {
    name?: string;
    repo?: string;
    skipped?: boolean;
    reason?: string;
  };
  if (state.name !== remote.name || state.repo !== remote.repo) {
    throw new Error(`prepare-public: fetch state for remote "${remote.name}" does not match remotes.json`);
  }
  if (state.skipped) {
    if (
      state.reason === "excluded-from-base-preview"
      || state.reason === "excluded-from-untrusted-vercel-preview"
    ) continue;
    throw new Error(`prepare-public: remote "${remote.name}" was omitted but its assets were requested`);
  }

  const interpolatedVariables = interpolateRemoteVariables(remote);
  if (interpolatedVariables.replacements) {
    console.log(
      `prepare-public: interpolated ${interpolatedVariables.replacements} ${remote.name} variable references in ${interpolatedVariables.files} files`,
    );
  }

  const rewrittenAssetReferences = rewriteRemoteAssetUrls(remote);
  if (rewrittenAssetReferences) {
    console.log(`prepare-public: rewrote asset references in ${rewrittenAssetReferences} ${remote.name} files`);
  }

  if (scope.deployTarget !== "translations") {
    for (const [index, asset] of (remote.assets ?? []).entries()) {
      const source = relativeManifestPath(asset.source, `${remote.name}.assets[${index}].source`);
      const mount = relativeManifestPath(asset.mount, `${remote.name}.assets[${index}].mount`);
      materialize(path.join(root, remote.mount, source), path.join(output, mount));
    }
  }
}

const scopeLabel = scope.remotePreview
  ? `source preview ${scope.remotePreview.name}`
  : scope.remotes
    ? "full site"
    : "base preview";
console.log(`prepare-public: ${scopeLabel} -> ${path.relative(root, output)}`);
