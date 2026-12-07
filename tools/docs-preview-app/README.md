# Docs Preview App prototype

Isolated DOC-1278 experiment inside `mintlify-docs-dev`. The Worker code is here;
the staging GitHub App registration, Cloudflare Worker, and Vercel project are
separate resources. Nothing is deployed by committing these files.

## What works in this first slice

- GitHub raw-body HMAC-SHA256 verification; Vercel HMAC-SHA1 verification.
- Explicit source repository, installation, and Vercel team allow-lists.
- Durable per-PR event queue and delivery deduplication.
- Refetch the live PR; drop stale head-SHA events; paginate changed files.
- English docs changes on same-repository branches; bot authors require `docs-preview`.
- A queued `Docs preview (prototype)` check, Vercel bootstrap build request,
  and one sticky comment owned by this App.
- Completion requires matching deployment ID, project, content SHA, PR, request ID,
  and a matching live Vercel deployment state. `deployment.ready` alone is not success.
- New eligible pushes cancel the previous in-flight deployment.
- Renames out of docs count. Incomplete/3,000-file lists raise an error rather than silently skipping.

`DOCS_ROOT=""` selects the staging repository layout; `DOCS_ROOT="docs/"`
selects the eventual monorepo layout. The staging filter covers Markdown, navigation,
images and snippets; toolchain-only change classification remains future work.

The bootstrap now fetches and verifies a staging content commit, then runs the
real English-only Nimbus build with remotes disabled. Its first real local build succeeded in 165.7 seconds; it has not yet completed
a Vercel deployment. See [bootstrap instructions](bootstrap/README.md).
A green prototype check must never be required for merging.

## Local verification

From this directory (independent npm package; not part of the parent pnpm workspace):

```sh
npm ci
npm run typecheck
npm test
npm run check:bundle
npm run dev
```

`GET /healthz` reports whether live mode is enabled. Default `ENABLE_LIVE=false`
returns 503 on both webhook endpoints and prevents any GitHub/Vercel mutation.
No account credentials are needed for tests, typechecking, or bundling.

## Connect the staging resources

1. Push the prototype branch when ready. Create a separate Vercel test project
   linked to `ClickHouse/mintlify-docs-dev`, with root directory
   `tools/docs-preview-app/bootstrap`, framework **Other**, build command
   `npm run build`, output directory `dist`. Disable automatic Git deployments for
   this test project so only the App requests builds. Keep existing docs projects unchanged.
2. Create a staging GitHub App. Request **Checks: write**, **Pull requests: read**,
   and **Issues: write**; subscribe to **Pull request**. Install only on
   `ClickHouse/mintlify-docs-dev`. Organization approval may be needed.
3. Configure `wrangler.jsonc`: App ID, installation ID, Vercel team/project IDs,
   project name, and `BOOTSTRAP_SHA` set to the full pushed commit containing this
   bootstrap. `BOOTSTRAP_REF` is the prototype branch. Pin the bootstrap independently
   of PR content; never execute code from a PR in the Worker.
4. Authenticate with scoped access to the company Cloudflare staging Worker and set the secrets:

   ```sh
   npx wrangler login
   npx wrangler secret put GITHUB_APP_PRIVATE_KEY
   npx wrangler secret put GITHUB_WEBHOOK_SECRET
   npx wrangler secret put VERCEL_TOKEN
   npx wrangler secret put VERCEL_WEBHOOK_SECRET
   ```

   Enter secrets through the CLI prompts, never commit them. For the Workers
   WebCrypto path, convert the GitHub private key to PKCS#8 if necessary:

   ```sh
   openssl pkcs8 -topk8 -inform PEM -outform PEM -nocrypt -in app-key.pem -out app-key-pkcs8.pem
   ```

   The Vercel token must access only the intended test resources where your account
   permits that restriction. Do not reuse existing production deployment tokens.
5. Deploy with live mode still disabled: `npm run deploy`. Set the App webhook URL
   to `https://<worker-host>/webhooks/github`. Create Vercel team webhooks scoped to
   the test project for `deployment.succeeded`, `deployment.error`, and
   `deployment.canceled`, targeting `/webhooks/vercel`; store its generated secret.
6. Set `ENABLE_LIVE=true` and redeploy only after verifying the account and IDs.
   Open a same-repository staging PR changing an English docs page. Expect the
   prototype check and comment, followed by the Nimbus preview URL. Existing
   site-preview workflows may independently build their normal previews too.

The three `DOCS_CONTENT_*` variables select the staging content repository, ref,
and full SHA. Only the root-layout `ClickHouse/mintlify-docs-dev` repository is
currently supported by the bootstrap; monorepo sparse checkout is a later step.

## Failure handling and limits

The queue persists accepted work before returning 202. Failed jobs are stored as
`error:<provider>:<delivery-id>` in Durable Object storage and logged without payloads
or secrets. Failed delivery IDs are released so webhook redelivery can retry.
There is no automatic reconciliation or operator dashboard yet. Use Cloudflare
logs and GitHub/Vercel webhook delivery inspection to diagnose failures.

Before check/deployment creation, a durable intent is saved. If the POST response
is lost, the intent blocks further creation for that PR instead of risking duplicate
builds. This prototype has no automated intent recovery: inspect the provider's
records and implement reconciliation before resuming that PR. A fresh disposable
PR can be used for further experiments. Do not blindly delete intents in production.

Deduplication records currently have no expiry; queues are limited to 100 events
per PR. Partial comment failures may leave the UI stale until redelivery. No alarms
poll builds whose completion webhook never arrives. These are explicit hardening
items, not production guarantees.

Not implemented: forks, private remote sources, remote scope, translations,
production pushes, check rerequests, toolchain-change scope, error-summary output,
closed-PR cleanup, retention, and safe replay/reconciliation of ambiguous writes.
Only same-repository branch previews are enabled. Complete these and run real
end-to-end acceptance before installing on `ClickHouse/ClickHouse`.

## References

Original prototype code informed by these implementations; no source copied:

- [DOC-1278](https://linear.app/clickhouse/issue/DOC-1278)
- [ci-gate design and checks](https://github.com/ClickHouse/data-plane-application/tree/main/ci-gate)
- [ClickHouse GitHub App helpers](https://github.com/ClickHouse/control-plane/tree/main/packages/@cp/github-app)
- [Worker GitHub App example](https://github.com/gr2m/cloudflare-worker-github-app-example)
- [ClickHouse kill-switch Worker](https://github.com/ClickHouse/prodsec_poc_test/tree/main/extras/openapi-load-tests/kill-switch-worker)
- [Webhook tunnel used by ClickHouse's Vercel integration](https://github.com/peter-leonov/webhooks-proxy-tunnel)
- [Existing Nimbus preview workflow](https://github.com/ClickHouse/mintlify-docs-dev/blob/main/.github/workflows/site-preview.yml)
- [Vercel deployment webhooks](https://vercel.com/docs/webhooks/webhooks-api)
