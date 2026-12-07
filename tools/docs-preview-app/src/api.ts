import { Octokit } from 'octokit';
import { createAppAuth } from '@octokit/auth-app';
import type { Services } from './engine';
import type { PR, FileChange } from './policy';
export interface Config {
  ENABLE_LIVE: string; SOURCE_REPOSITORY: string; DOCS_ROOT: string;
  GITHUB_APP_ID: string; GITHUB_INSTALLATION_ID: string; GITHUB_APP_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET: string; VERCEL_WEBHOOK_SECRET: string;
  VERCEL_TOKEN: string; VERCEL_ORG_ID: string; VERCEL_PROJECT_ID: string; VERCEL_PROJECT_NAME: string;
  BOOTSTRAP_REPOSITORY: string; BOOTSTRAP_REF: string; BOOTSTRAP_SHA: string;
}
export function services(env: Config): Services {
  const octokit = new Octokit({ authStrategy: createAppAuth,
    auth: { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n'), installationId: Number(env.GITHUB_INSTALLATION_ID) },
    retry: { enabled: false }, throttle: { enabled: false }, request: { timeout: 10000 } });
  const parts = (repo: string) => { const [owner, name] = repo.split('/'); return { owner, repo: name }; };
  const call = async (path: string, method = 'GET', body?: unknown): Promise<any> => {
    const url = new URL(`https://api.vercel.com${path}`);
    url.searchParams.set('teamId', env.VERCEL_ORG_ID);
    const res = await fetch(url, { method, headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Vercel ${method} ${path}: HTTP ${res.status}`);
    return res.json();
  };
  return {
    docsRoot: env.DOCS_ROOT, projectId: env.VERCEL_PROJECT_ID, installationId: Number(env.GITHUB_INSTALLATION_ID),
    async pr(repo, number) { return (await octokit.rest.pulls.get({ ...parts(repo), pull_number: number })).data as PR; },
    async files(repo, number) { return await octokit.paginate(octokit.rest.pulls.listFiles, { ...parts(repo), pull_number: number, per_page: 100 }) as FileChange[]; },
    async check(repo, sha, requestId) {
      const id = Number((await octokit.rest.checks.create({ ...parts(repo), name: 'Docs preview (prototype)', head_sha: sha, external_id: requestId, status: 'queued' })).data.id);
      if (!Number.isSafeInteger(id)) throw new Error('Unsafe check ID');
      return id;
    },
    async update(repo, id, status, outcome, url) {
      await octokit.rest.checks.update({ ...parts(repo), check_run_id: id, status: status as 'completed' | 'in_progress',
        conclusion: outcome as 'success' | 'failure' | 'cancelled' | 'neutral' | undefined,
        details_url: url, ...(status === 'completed' ? { completed_at: new Date().toISOString() } : {}) });
    },
    async deploy(repo, pr, sha, requestId) {
      if (!/^[a-f0-9]{40}$/.test(env.BOOTSTRAP_SHA)) throw new Error('Pin BOOTSTRAP_SHA before enabling live mode');
      const [org, bootstrap] = env.BOOTSTRAP_REPOSITORY.split('/');
      return call('/v13/deployments', 'POST', {
        name: env.VERCEL_PROJECT_NAME, project: env.VERCEL_PROJECT_ID,
        gitSource: { type: 'github', org, repo: bootstrap, ref: env.BOOTSTRAP_REF, sha: env.BOOTSTRAP_SHA },
        build: { env: { DOCS_CONTENT_REPOSITORY: repo, DOCS_CONTENT_SHA: sha, DOCS_CONTENT_REF: `refs/pull/${pr}/head` } },
        meta: { sourceRepository: repo, sourceSha: sha, pullRequest: String(pr), requestId },
      });
    },
    deployment(id) { return call(`/v13/deployments/${encodeURIComponent(id)}`); },
    async cancel(id) {
      const d = await call(`/v13/deployments/${encodeURIComponent(id)}`);
      if (['READY', 'ERROR', 'CANCELED'].includes(d.readyState)) return;
      await call(`/v12/deployments/${encodeURIComponent(id)}/cancel`, 'PATCH');
    },
    async comment(repo, pr, body) {
      const marker = '<!-- docs-preview-app-prototype -->';
      const comments = await octokit.paginate(octokit.rest.issues.listComments, { ...parts(repo), issue_number: pr, per_page: 100 });
      const existing = comments.find(c => c.performed_via_github_app?.id === Number(env.GITHUB_APP_ID) && c.body?.startsWith(marker));
      const text = `${marker}\n${body}`;
      if (existing) await octokit.rest.issues.updateComment({ ...parts(repo), comment_id: existing.id, body: text });
      else await octokit.rest.issues.createComment({ ...parts(repo), issue_number: pr, body: text });
    },
  };
}
