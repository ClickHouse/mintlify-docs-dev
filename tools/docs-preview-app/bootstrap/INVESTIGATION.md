# Bootstrap output investigation — 2026-12-07

Source: `61dcc1dcd36921fd623ffa20c163c1e9a4cc9a8f`; existing local output in
`dist`. Read-only analysis of generated files and source; no rebuild or deployment.

## Output size

Total: 1,317,186,421 bytes (1.23 GiB), including 3,635 HTML files.

| Category | Bytes | Approximate MiB |
| --- | ---: | ---: |
| HTML | 1,049,122,755 | 1,001 |
| WebP images | 146,179,336 | 139 |
| JPG images | 24,406,854 | 23 |
| PNG images | 14,529,117 | 14 |
| Text / LLM endpoints | 37,965,416 | 36 |
| Markdown | 29,522,960 | 28 |
| JavaScript | 6,162,588 | 6 |

Two non-overlapping components account for about 67% of HTML bytes:

- Desktop sidebar markup: 380,161,629 bytes (363 MiB), across 2,777 pages.
  `src/layouts/DocsLayout.astro` renders the sidebar into each document.
  The getting-started page is 244,730 bytes, with about 188 KB in navigation
  elements (including navigation beyond the desktop sidebar).
- Inline API playground JSON: 320,923,880 bytes (306 MiB), across 242 pages.
  `src/components/api/ApiPlayground.astro` enumerates every operation in the
  API collection and embeds the endpoint data and document components in each
  operation page. The create-clickpipe page is 2,475,672 bytes, of which about
  1.54 MB is this configuration alone.

These are subsets of HTML, not additional output. The bootstrap's scratch
checkout, Git history and node_modules are outside `dist` and are not included.
This run includes images and the complete English reference section. It has no
translated locale directories. These are uncompressed disk sizes, not measured
HTTP transfer sizes. Example: the 105,538-byte homepage compresses to 26,525 bytes
with Python gzip; no aggregate transfer-size or Vercel limit claim was tested.

Suggested optimization order: share/lazy-load API playground data per collection;
consider excluding preview images using the existing production rewrites; assess
sidebar payload separately while preserving initial navigation and accessibility.
Do not remove valid pages just to lower output size.

## Navigation warning classification

The generated `reports/nav-vs-disk.md` reports 1 missing page and 58 orphans.

The missing entry is `Products > ClickStack: clickstack`. It is a checker defect:
`pageInfo` looks for `clickstack.mdx` / `.md`, not `clickstack/index.mdx`. The
index source and `/docs/clickstack/index.html` exist. The sidebar emits the right
URL but falls back to a lowercase `clickstack` label instead of page metadata.

| Orphans | Count | Interpretation |
| --- | ---: | --- |
| Registered remote mounts | 41 | Excluded by this preview's content scope; none have an emitted HTML route. The report scans disk instead of the active collection. |
| Group landing pages | 5 | Present in generated sidebar `landing` properties and built, but absent from the report's `seenPages` set. |
| `reference/AGENTS` | 1 | Actual unintended documentation output. |
| Other pages absent from sidebar | 11 | Built and reachable; editorial intent needs review, not automatic deletion. |

Five group landings: `clickstack/api-reference`, `reference/settings/formats`,
`reference/settings/merge-tree-settings`, `reference/settings/session-settings`,
and `resources/develop-contribute/index`.

Eleven actual sidebar omissions:

- Six `clickstack/managed-onboarding` pages: `instrument-application`,
  `managed-getting-started`, `monitoring-aws-cloudwatch-logs`,
  `monitoring-kubernetes`, `setting-up-your-opentelemetry-collector`,
  `tuning-clickstack-schema`.
- Four `products/agentic-data-stack` pages: `docker-setup`,
  `components/langfuse`, `components/librechat`, `components/mcp-server`.
  Their navigation file lists them, but `docs.json` references only the overview
  rather than that navigation file.
- `concepts/features/interfaces/odbc/index`: the main navigation uses the remote
  ODBC source entry instead; this legacy local page remains built.

The broad collection glob also publishes six README pages, even though the
navigation report excludes README files when scanning disk:
`products/README`, `guides/README`, `concepts/README`, `reference/README`,
`get-started/README`, `get-started/quickstarts/README`.

Recommended before deployment: exclude housekeeping files from content output;
make navigation diagnostics aware of index resolution, active scope and group
landings. Review the 11 remaining sidebar omissions with content owners.
These are source-site/reporting issues, not evidence that bootstrap orchestration
failed. No source-site fixes have been applied in this investigation.

## Local fixes and rebuild — 2026-12-07

Applied three source changes to the local build checkout on top of
`61dcc1dcd36921fd623ffa20c163c1e9a4cc9a8f`: shared housekeeping exclusions,
content collection filtering, and navigation checker index/landing/scope handling.
This is a build of that commit plus local modifications, not the pristine commit.

Rebuild: 119.034 seconds (dependencies and checkout reused; not a new cold
bootstrap timing). Output: 3,628 HTML pages, 9,249 files, 1,316,612,613 bytes.
All seven housekeeping pages are absent from HTML and Markdown output. The
ClickStack page and five group landing routes remain. The navigation report now
shows zero missing pages and exactly the 11 editorial omissions listed above.
Their output pages still exist. API playground payloads were not changed.

Output assertions are recorded in
`../build/test_navigation_output_2026-12-07.log`; build output is recorded in
`../build/test_bootstrap_navigation_2026-12-07.log`. The preview's `dist` was
replaced only after validation. The previous output is preserved at
`tmp/before-housekeeping-dist`. Nothing was pushed or deployed to Vercel.


## Monorepo fetch-only verification — 2026-12-07

Result: PASS locally and on the existing Vercel staging project. This probe
ran the intended sparse-fetch procedure independently of `build.mjs`; the normal
bootstrap is unchanged and still needs the monorepo integration work.

Pinned source: `ClickHouse/ClickHouse` commit
`c74b35ebd3f8612ed68028eccbccbab07af188f5`.
Probe source is retained in Git history in commit `c2c81fc62` as
`tools/docs-preview-app/bootstrap/verify-fetch.mjs`; removed afterward to keep
the implementation clean.

| Measurement | Local | Vercel |
| --- | ---: | ---: |
| Initial shallow, blob-filtered fetch | 0.739 s | 0.578 s |
| Sparse checkout | 30.341 s | 32.113 s |
| Git pack bytes after initial fetch | 3,819,302 | 3,819,302 |
| Git pack bytes after checkout | 367,472,177 | 367,472,177 |
| Docs files checked out | 31,758 | 31,758 |
| Worktree bytes | 713,830,304 | 713,830,304 |
| Initialized submodules | 0 | 0 |

Vercel created-to-ready time: 37.603 s. No previous build cache used.
All 31,656 distinct docs blobs were present; only the root `.gitattributes`
blob was downloaded outside the docs blob set. Initial fetch contained zero
blobs. Checkout contained only `.git` and `docs`; 138 submodule references
were not initialized, `.git/modules` was absent, and all three traced HTTPS
remote calls targeted only the monorepo. Verification disabled lazy fetching.
Pack sizes are stored Git data, not exact network traffic measurements.

The test includes all docs languages and does not run Nimbus. It validates
monorepo fetch/checkout inside Vercel, not the complete docs build duration
or Vercel's initial Git-import clone. A small separate bootstrap repository
is still needed to avoid that initial monorepo clone in the eventual design.

The Preview was created through `POST /v13/deployments` with `target: staging`
and three inline files (probe, minimal package, deployment-only configuration).
No `projectSettings` override was used: its API documentation describes
persistent settings. Normal project build settings, environment variables,
and Git link were compared before/after and unchanged. Normal repo config
and `build.mjs` were not edited.

Deployment: https://vercel.com/clickhouse/docs-preview-bootstrap-staging/EZgGrieNDu2MtfDmqnk8SZX3TLrG

Report: https://docs-preview-bootstrap-staging-flsjuycd8-clickhouse.vercel.app/report.json

Local evidence (ignored artifacts):
- `tools/docs-preview-app/build/test_fetch_only_2026-12-07.log`
- `tools/docs-preview-app/build/test_fetch_only_vercel_full_2026-12-07.log`
- `tmp/vercel-staging/fetch-probe-report.json`
- `tmp/vercel-staging/fetch-probe-project-before.json` and corresponding `after` snapshot

The deployed report may require Vercel authentication. The preview deployment
is retained as evidence; the temporary script is removed in a subsequent commit.
