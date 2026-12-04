// Fetches docs owned by other repositories into their mount directories so the
// primary collection builds them at their current URLs. Sources, in order:
//   1. a shallow, blob-filtered Git checkout with only the configured path,
//   2. a GitHub tarball fallback when sparse checkout is unavailable,
//   3. a shallow, blob-filtered Git SSH checkout for local private remotes.
// Production reads each repository's configured default branch (normally
// `main`). A source-repository
// preview replaces exactly one source with an immutable commit SHA and omits
// the other remote sources. Fork previews fetch the PR ref from the registered
// base repository, then verify it resolves to that immutable SHA.
// Base-repository previews omit every remote. Only
// production and the `connect-preview` custom environment may use Vercel
// Connect. Remote content is copied but never parsed or imported here.
// Usage: node bin/fetch-remotes.ts
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { getToken } from "@vercel/connect";
import { readScope } from "../src/lib/scope.ts";

interface Remote {
  name: string;
  repo: string;
  path: string;
  mount: string;
  /** Production branch. Omit for the standard main branch. */
  ref?: string;
  private?: boolean;
  /** Source-relative files or directories which are not site documentation. */
  exclude?: string[];
}
const root = process.cwd();
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "remotes.json"), "utf8"),
) as { remotes: Remote[] };
const scope = readScope(root);
const stateDir = path.join(root, ".remote");
const usePrefetchedRemotes = process.env.DOCS_REMOTES_PREFETCHED === "1";
// Local development deliberately keeps the committed copies that are still
// needed by Mintlify and translations. Vercel deployments opt in explicitly.
const swapTrackedMounts = process.env.DOCS_REMOTES_SWAP === "1";
const vercelTarget = (
  process.env.VERCEL_TARGET_ENV ??
  process.env.VERCEL_ENV ??
  ""
).trim();
if (process.env.VERCEL === "1" && !vercelTarget) {
  throw new Error(
    "fetch-remotes: VERCEL_TARGET_ENV/VERCEL_ENV is required; enable Vercel system environment variables",
  );
}
const isCredentialFreeVercelEnvironment =
  process.env.VERCEL === "1" &&
  vercelTarget !== "production" &&
  vercelTarget !== "connect-preview";
fs.mkdirSync(stateDir, { recursive: true });

type Authentication = "anonymous" | "environment-token" | "vercel-connect";

interface GitHubAuthentication {
  authentication: Authentication;
  token?: string;
}

async function githubAuthentication(
  remote: Remote,
  repository: string,
): Promise<GitHubAuthentication> {
  const environmentToken = (
    process.env.GH_TOKEN ??
    process.env.GITHUB_TOKEN ??
    ""
  ).trim();
  if (environmentToken) {
    if (process.env.VERCEL === "1") {
      throw new Error(
        "fetch-remotes: GH_TOKEN/GITHUB_TOKEN must not be passed to Vercel; configure Vercel Connect instead",
      );
    }
    return { authentication: "environment-token", token: environmentToken };
  }

  const connector = (process.env.DOCS_GITHUB_CONNECTOR ?? "").trim();
  const oidcToken = (process.env.VERCEL_OIDC_TOKEN ?? "").trim();
  if (connector && remote.private) {
    if (!oidcToken) {
      throw new Error(
        "fetch-remotes: VERCEL_OIDC_TOKEN is required when DOCS_GITHUB_CONNECTOR is configured",
      );
    }
    if (isCredentialFreeVercelEnvironment) {
      throw new Error(
        `fetch-remotes: Vercel Connect is not allowed in the ${vercelTarget || "unknown"} environment`,
      );
    }
    const token = await getToken(connector, {
      subject: { type: "app" },
      authorizationDetails: [
        {
          type: "github_app_installation",
          repositories: [repository],
          permissions: ["contents:read"],
        },
      ],
    });
    return { authentication: "vercel-connect", token };
  }

  return { authentication: "anonymous" };
}

function gitEnvironment(token?: string): NodeJS.ProcessEnv {
  if (!token) return process.env;
  return {
    ...process.env,
    // Keep the token out of command arguments and repository configuration.
    // This child is the only process allowed to use remote credentials.
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
    GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}`,
  };
}

interface CheckedOutSource {
  source: string;
  commit: string;
}

function checkoutSparseGit(
  repositoryUrl: string,
  ref: string,
  sourcePath: string,
  destination: string,
  token?: string,
  expectedCommit?: string,
): CheckedOutSource {
  const environment = gitEnvironment(token);
  const checkout = path.join(destination, "checkout");
  const git = (args: string[]) =>
    execFileSync("git", args, { env: environment, stdio: "pipe" });

  git(["init", checkout]);
  git(["-C", checkout, "remote", "add", "origin", repositoryUrl]);
  if (sourcePath !== ".") {
    git(["-C", checkout, "sparse-checkout", "init", "--cone"]);
    git(["-C", checkout, "sparse-checkout", "set", "--cone", sourcePath]);
  }
  // Fetching the requested ref directly supports base-repository PR refs,
  // immutable commit SHAs, and the normal main branch. With sparse checkout
  // enabled, Git only downloads blobs required by sourcePath during checkout.
  git([
    "-C",
    checkout,
    "fetch",
    "--depth",
    "1",
    "--filter=blob:none",
    "origin",
    ref,
  ]);
  git(["-C", checkout, "checkout", "--detach", "FETCH_HEAD"]);
  const commit = git(["-C", checkout, "rev-parse", "HEAD"])
    .toString()
    .trim()
    .toLowerCase();
  if (expectedCommit && commit !== expectedCommit) {
    throw new Error(
      `fetch-remotes: ${repositoryUrl}@${ref} resolved to ${commit}, expected ${expectedCommit}`,
    );
  }
  return { source: path.join(checkout, sourcePath), commit };
}

async function downloadGitHubArchive(
  remote: Remote,
  repository: string,
  ref: string,
  destination: string,
  credentials: GitHubAuthentication,
): Promise<Authentication> {
  const { authentication } = credentials;
  let token = credentials.token;
  try {
    if (remote.private && !token) {
      throw new Error(
        `fetch-remotes: private remote ${remote.name} requires Vercel Connect or an explicit GitHub token`,
      );
    }
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      `https://api.github.com/repos/${repository}/tarball/${encodeURIComponent(ref)}`,
      { headers, redirect: "follow" },
    );
    if (!response.ok) {
      throw new Error(
        `fetch-remotes: GitHub archive request failed for ${repository}@${ref}: ${response.status} ${response.statusText}`,
      );
    }
    fs.writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
    return authentication;
  } finally {
    token = undefined;
  }
}

function cleanMount(mount: string) {
  fs.rmSync(mount, { recursive: true, force: true });
  fs.mkdirSync(mount, { recursive: true });
}

function mountHasTrackedFiles(mount: string): boolean {
  const relativeMount = path.relative(root, mount).replaceAll("\\", "/");
  if (
    !relativeMount ||
    relativeMount.startsWith("../") ||
    path.isAbsolute(relativeMount)
  ) {
    throw new Error(`fetch-remotes: mount escapes the repository: ${mount}`);
  }
  return (
    execFileSync("git", ["ls-files", "--", relativeMount], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim().length > 0
  );
}

function omitMount(mount: string): boolean {
  if (mountHasTrackedFiles(mount)) {
    return true;
  }
  cleanMount(mount);
  return false;
}

function isExcluded(relativePath: string, excluded: string[]): boolean {
  return excluded.some(
    (entry) => relativePath === entry || relativePath.startsWith(`${entry}/`),
  );
}

function copyTree(
  src: string,
  dst: string,
  excluded: string[] = [],
  relativePath = "",
) {
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules" || e.name === ".idea")
      continue;
    const s = path.join(src, e.name),
      d = path.join(dst, e.name);
    const relative = relativePath ? `${relativePath}/${e.name}` : e.name;
    if (isExcluded(relative, excluded)) continue;
    if (e.isSymbolicLink()) {
      throw new Error(
        `fetch-remotes: symbolic links are not allowed in remote content: ${s}`,
      );
    }
    if (e.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      n += copyTree(s, d, excluded, relative);
    } else if (/\.(mdx?|json|png|jpe?g|gif|svg|webp)$/i.test(e.name)) {
      fs.copyFileSync(s, d);
      n++;
    }
  }
  return n;
}

const remoteNames = new Set(manifest.remotes.map((remote) => remote.name));
if (scope.remotePreview && !remoteNames.has(scope.remotePreview.name)) {
  throw new Error(
    `fetch-remotes: preview scope names unknown remote "${scope.remotePreview.name}"`,
  );
}

for (const r of manifest.remotes) {
  const mount = path.join(root, r.mount);
  const productionRef = r.ref ?? "main";
  if (!scope.remotes) {
    const reason = "excluded-from-base-preview";
    const usingCommittedCopy = omitMount(mount);
    fs.writeFileSync(
      path.join(stateDir, `${r.name}.json`),
      JSON.stringify(
        {
          name: r.name,
          repo: r.repo,
          ref: productionRef,
          skipped: true,
          reason,
        },
        null,
        2,
      ),
    );
    console.log(
      `fetch-remotes: ${r.name} omitted by build scope (${reason})${usingCommittedCopy ? `; committed copy is in use at ${r.mount}` : ""}`,
    );
    continue;
  }

  const selectedPreview =
    scope.remotePreview?.name === r.name ? scope.remotePreview : undefined;
  const excludedFromRemotePreview = Boolean(
    scope.remotePreview && !selectedPreview,
  );
  if (excludedFromRemotePreview) {
    const reason = "excluded-from-remote-preview";
    const usingCommittedCopy = omitMount(mount);
    fs.writeFileSync(
      path.join(stateDir, `${r.name}.json`),
      JSON.stringify(
        {
          name: r.name,
          repo: r.repo,
          ref: productionRef,
          skipped: true,
          reason,
        },
        null,
        2,
      ),
    );
    console.log(
      `fetch-remotes: ${r.name} omitted by build scope (${reason})${usingCommittedCopy ? `; committed copy is in use at ${r.mount}` : ""}`,
    );
    continue;
  }

  if (isCredentialFreeVercelEnvironment && r.private) {
    if (selectedPreview) {
      throw new Error(
        `fetch-remotes: private remote ${r.name} previews must target the connect-preview Vercel environment`,
      );
    }
    const reason = "excluded-from-untrusted-vercel-preview";
    const usingCommittedCopy = omitMount(mount);
    fs.writeFileSync(
      path.join(stateDir, `${r.name}.json`),
      JSON.stringify(
        {
          name: r.name,
          repo: r.repo,
          ref: productionRef,
          skipped: true,
          reason,
        },
        null,
        2,
      ),
    );
    console.log(
      `fetch-remotes: ${r.name} omitted by build scope (${reason})${usingCommittedCopy ? `; committed copy is in use at ${r.mount}` : ""}`,
    );
    continue;
  }

  if (selectedPreview && selectedPreview.repository !== r.repo) {
    throw new Error(
      `fetch-remotes: repository "${selectedPreview.repository}" is not registered for remote "${r.name}"`,
    );
  }
  const ref = selectedPreview?.ref ?? productionRef;
  const fetchRef = selectedPreview?.pullRequestRef ?? ref;
  const fetchRepository = selectedPreview?.repository ?? r.repo;
  const expectedCommit = selectedPreview?.ref;
  const sourceRepository = selectedPreview?.sourceRepository ?? r.repo;
  if (usePrefetchedRemotes) {
    const stateFile = path.join(stateDir, `${r.name}.json`);
    if (!fs.existsSync(stateFile))
      throw new Error(`fetch-remotes: prefetched state missing for ${r.name}`);
    const state = JSON.parse(fs.readFileSync(stateFile, "utf8")) as {
      name?: string;
      repo?: string;
      sourceRepository?: string;
      ref?: string;
      skipped?: boolean;
    };
    if (
      state.skipped ||
      state.name !== r.name ||
      state.repo !== r.repo ||
      (state.sourceRepository ?? state.repo) !== sourceRepository ||
      state.ref !== ref
    ) {
      throw new Error(
        `fetch-remotes: prefetched state for ${r.name} does not match ${sourceRepository}@${ref}`,
      );
    }
    if (!fs.existsSync(mount))
      throw new Error(
        `fetch-remotes: prefetched mount missing for ${r.name}: ${mount}`,
      );
    console.log(
      `fetch-remotes: ${r.name} using prefetched artifact ${sourceRepository}@${ref}`,
    );
    continue;
  }

  let source: string | null = null;
  let sourceKind: "github-sparse" | "github-api" | "github-ssh-sparse" | null =
    null;
  let authentication: Authentication | "ssh" | null = null;
  let temporaryDirectory: string | null = null;
  let commit = "unknown";

  try {
    const credentials = await githubAuthentication(r, fetchRepository);
    if (!r.private || credentials.token) {
      const tmp = fs.mkdtempSync(path.join(stateDir, `${r.name}-`));
      temporaryDirectory = tmp;
      try {
        const checkedOut = checkoutSparseGit(
          `https://github.com/${fetchRepository}.git`,
          fetchRef,
          r.path,
          tmp,
          credentials.token,
          expectedCommit,
        );
        source = checkedOut.source;
        sourceKind = "github-sparse";
        authentication = credentials.authentication;
        commit = checkedOut.commit;
      } catch (error) {
        if (selectedPreview?.pullRequestRef) throw error;
        // GitHub archives remain a portable fallback for hosts without partial
        // clone support. Do not surface child-process output because it may
        // include transport details from an authenticated request.
        fs.rmSync(path.join(tmp, "checkout"), { recursive: true, force: true });
        const tar = path.join(tmp, "src.tgz");
        authentication = await downloadGitHubArchive(
          r,
          fetchRepository,
          fetchRef,
          tar,
          credentials,
        );
        execFileSync("tar", ["-xzf", tar, "-C", tmp]);
        const extracted = fs
          .readdirSync(tmp)
          .find((directory) => directory !== "src.tgz");
        if (!extracted)
          throw new Error(
            `fetch-remotes: archive for ${r.name} contained no root directory`,
          );
        source = path.join(tmp, extracted, r.path);
        sourceKind = "github-api";
        commit = (extracted.split("-").pop() ?? "unknown").toLowerCase();
        if (expectedCommit && commit !== expectedCommit) {
          throw new Error(
            `fetch-remotes: archive for ${r.name} resolved to ${commit}, expected ${expectedCommit}`,
          );
        }
      }
    } else if (!process.env.CI) {
      const tmp = fs.mkdtempSync(path.join(stateDir, `${r.name}-`));
      temporaryDirectory = tmp;
      const checkedOut = checkoutSparseGit(
        `git@github.com:${fetchRepository}.git`,
        fetchRef,
        r.path,
        tmp,
        undefined,
        expectedCommit,
      );
      source = checkedOut.source;
      sourceKind = "github-ssh-sparse";
      authentication = "ssh";
      commit = checkedOut.commit;
    }

    if (!source) {
      throw new Error(
        `fetch-remotes: private remote ${r.name} (${fetchRepository}@${fetchRef}) requires Vercel Connect, GH_TOKEN/GITHUB_TOKEN, or local SSH access`,
      );
    }
    if (!fs.existsSync(source))
      throw new Error(
        `fetch-remotes: source path does not exist for ${r.name}: ${source}`,
      );

    const trackedMount = mountHasTrackedFiles(mount);
    const destination = trackedMount
      ? path.join(stateDir, "mounts", r.name)
      : mount;
    cleanMount(destination);
    const files = copyTree(source, destination, r.exclude);
    const swapped = !trackedMount || swapTrackedMounts;
    if (trackedMount && swapTrackedMounts) {
      cleanMount(mount);
      copyTree(destination, mount);
    }
    fs.writeFileSync(
      path.join(stateDir, `${r.name}.json`),
      JSON.stringify(
        {
          name: r.name,
          repo: r.repo,
          sourceRepository,
          ref,
          source: sourceKind,
          authentication,
          commit,
          fetchedAt: new Date().toISOString(),
          files,
          staged: trackedMount,
          swapped,
        },
        null,
        2,
      ),
    );
    if (trackedMount && !swapTrackedMounts) {
      console.log(
        `fetch-remotes: ${r.name} <- ${sourceKind}/${authentication} ${fetchRepository}@${fetchRef} (${commit.slice(0, 12)}): ${files} files staged in .remote/mounts/${r.name}; committed copy is in use at ${r.mount}`,
      );
    } else {
      console.log(
        `fetch-remotes: ${r.name} <- ${sourceKind}/${authentication} ${fetchRepository}@${fetchRef} (${commit.slice(0, 12)}): ${files} files into ${r.mount}`,
      );
    }
  } finally {
    if (temporaryDirectory)
      fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}
