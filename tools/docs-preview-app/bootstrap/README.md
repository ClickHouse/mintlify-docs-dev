# English-only bootstrap experiment

This is the DOC-1277 staging build launcher. It runs independently of the Worker
and GitHub App. It does not deploy anything: it creates a static site in `dist`.

## What it does

1. Accept only `ClickHouse/mintlify-docs-dev`, an explicit branch/PR ref, and a
   full expected commit SHA. Use a reviewed, trusted commit for local testing.
2. Fetch into a fresh `tmp/bootstrap-*` checkout with shallow history and no
   submodule recursion. Reject a moved ref before checkout or installation.
3. Verify the repository pins `pnpm@10.20.0` and has a lockfile; use that pnpm
   version through `npm exec` and install with `--frozen-lockfile`.
4. Run the site's existing `pnpm run build:vercel` with
   `DOCS_DEPLOY_TARGET=english`, `DOCS_LOCALES=none`, and `DOCS_REMOTES=none`.
5. Require `dist/docs/index.html`, copy the site to the bootstrap's `dist`, and
   log fetch/install/build/collection timings plus the verified SHA. Also save
   `tmp/bootstrap-*/report.json` outside the public output.

The source repo stores the site at its root, so this first test checks out the
whole staging tree. Blob filtering does not make that root checkout docs-only.
This does NOT validate the eventual monorepo `docs/` sparse checkout or its speed.
Images are included in this first test; the preview configuration retains the
existing image rewrites to production and noindex headers.

The build environment is explicitly constructed without inherited credentials,
OIDC tokens, user Git configuration, or caller-provided build scope. Temporary
HOME and npm cache directories keep installs separate from normal user config.
This is not a sandbox: fetched build scripts still execute code. Run only trusted
commits locally, and use an isolated Vercel staging project without sensitive
files, secrets, or private-source access for later fork tests. Build dependencies
and generators can still use the network even when remote docs are disabled.

## Running the local real build

Use Node.js 24 and npm. From this directory, set the three inputs to a reviewed
commit reachable through the supplied ref, then run `npm run build`:

```sh
export DOCS_CONTENT_REPOSITORY=ClickHouse/mintlify-docs-dev
export DOCS_CONTENT_REF=refs/heads/main
export DOCS_CONTENT_SHA=<full-reviewed-commit-sha>
npm run build
```

The placeholders must be replaced before running. If the ref advances after the
SHA was selected, the bootstrap fails; inspect the new commit before updating
the SHA. Do not silently use the new head. Existing `dist` also causes failure;
remove only this bootstrap's previous output before a deliberate rerun. Scratch
checkouts and reports remain under `tmp` for inspection and consume disk space.

Timing includes a fresh dependency installation. This first version deliberately
has no shared dependency cache. Environment scope overrides other than English,
no locales, and no remotes are rejected. Production deployments are rejected.

## Verification

`npm test` uses local Git fixtures and mocked package/build commands. It checks
SHA verification, scope restrictions, credential filtering, output collection,
and failure propagation. It does not claim Nimbus itself or Vercel works yet.

## Later Vercel checkpoint

Use a separate staging project with this folder as its Root Directory, Node.js
24, framework Other, `npm run build`, and output `dist`. Supply the same content
inputs as build environment variables. Automatic Git deployments are disabled
in `vercel.json`. Do not change the existing production projects.

Vercel still clones this hosting repository initially; using a subfolder as Root
Directory does not prevent that. This staging arrangement proves build behavior,
not the final small-bootstrap-repository clone performance. The Vercel commit
shown in its UI is the bootstrap revision; the logs identify the content SHA.

## Local result — 2026-12-07

Built `61dcc1dcd36921fd623ffa20c163c1e9a4cc9a8f` from `refs/heads/main`,
the merge commit for [PR #376](https://github.com/ClickHouse/mintlify-docs-dev/pull/376).
The PR has automated approval and was merged by its author; this is not evidence
of independent human review. The build ran under Node.js 24 with a fresh cache.

| Phase | Seconds |
| --- | ---: |
| Fetch and checkout | 28.851 |
| Dependency installation | 8.302 |
| Nimbus preparation, build and postbuild | 119.028 |
| Output collection | 9.524 |
| Total | 165.706 |

Astro produced 3,635 pages. The collected output is 1,317,186,421 bytes (about
1.23 GiB). The docs home page, getting-started page, Markdown endpoints, and
sampled local asset paths exist. No translated locale directories were present.
This was a file-level smoke check, not visual or comprehensive link QA.

Remote fetching was disabled. Committed remote-document copies remain on disk,
but the active collection excludes their mounts; they are not rendered in this preview. The shallow checkout omits Git-derived page dates.
The generator reported one missing navigation page and 58 orphans; these need
separate triage, and did not fail this build. No Vercel deployment was performed;
this result does not establish Vercel timing or monorepo sparse-checkout behavior.

Local evidence (ignored build artifacts):
`../build/test_bootstrap_real_2026-12-07.log` and
`tmp/bootstrap-7ytigL/report.json`. The generated site is in `dist`.

See [output and navigation investigation](INVESTIGATION.md) for the size breakdown,
false-positive warnings, and housekeeping pages to exclude before deployment.
