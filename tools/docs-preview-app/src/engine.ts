import { eligible, conclusion, type PR, type FileChange } from './policy';
export interface Job {
  kind: 'github' | 'vercel'; id: string; repo: string; pr: number;
  sha?: string; type?: string; deploymentId?: string;
}
export interface State {
  sha: string; requestId: string; installationId: number;
  checkId?: number; deploymentId?: string; url?: string;
  phase: 'check-intent' | 'deploy-intent' | 'building' | 'complete';
}
export interface Services {
  pr(repo: string, pr: number): Promise<PR>;
  files(repo: string, pr: number): Promise<FileChange[]>;
  check(repo: string, sha: string, requestId: string): Promise<number>;
  update(repo: string, id: number, status: string, outcome?: string, url?: string): Promise<void>;
  deploy(repo: string, pr: number, sha: string, requestId: string): Promise<{ id: string; url: string }>;
  deployment(id: string): Promise<{ id: string; readyState: string; url: string; projectId: string; meta: Record<string, string> }>;
  cancel(id: string): Promise<void>;
  comment(repo: string, pr: number, body: string): Promise<void>;
  projectId: string; docsRoot: string;
  installationId: number;
}
export async function processJob(job: Job, old: State | undefined, api: Services, save: (s: State) => Promise<void>): Promise<void> {
  const pr = await api.pr(job.repo, job.pr);
  if (job.kind === 'vercel') {
    const result = conclusion(job.type!);
    if (!result || !old || old.phase !== 'building' || old.deploymentId !== job.deploymentId) return;
    if (pr.state !== 'open' || pr.head.sha !== old.sha) return;
    const d = await api.deployment(old.deploymentId!);
    const expected = { success: 'READY', failure: 'ERROR', cancelled: 'CANCELED' }[result];
    if (d.id !== old.deploymentId || d.projectId !== api.projectId ||
      d.meta.requestId !== old.requestId || d.meta.sourceSha !== old.sha ||
      d.meta.sourceRepository !== job.repo || d.meta.pullRequest !== String(job.pr)) {
      throw new Error('Deployment correlation mismatch');
    }
    if (d.readyState !== expected) throw new Error('Webhook and live deployment state disagree');
    const url = previewURL(d.url);
    await api.update(job.repo, old.checkId!, 'completed', result, result === 'success' ? url : undefined);
    await api.comment(job.repo, job.pr, `Docs preview: **${result}** for \`${old.sha}\`.${result === 'success' ? `\n\n[Open prototype preview](${url})` : ''}`);
    await save({ ...old, phase: 'complete' });
    return;
  }
  if (pr.state !== 'open' || pr.head.sha !== job.sha) return;
  // An ambiguous POST must be resolved manually, never replayed automatically.
  if (old && ['check-intent', 'deploy-intent'].includes(old.phase)) {
    throw new Error('Unresolved creation intent; inspect GitHub/Vercel before retrying');
  }
  const matches = eligible(pr, await api.files(job.repo, job.pr), job.repo, api.docsRoot);
  if (old && old.phase === 'building') {
    if (matches && old.sha === job.sha) {
      await api.update(job.repo, old.checkId!, 'in_progress');
      await api.comment(job.repo, job.pr, `Docs preview requested for \`${old.sha}\`. Waiting for Vercel.`);
      return;
    }
    await api.cancel(old.deploymentId!);
    await api.update(job.repo, old.checkId!, 'completed', matches ? 'cancelled' : 'neutral');
    await save({ ...old, phase: 'complete' });
  }
  if (!matches) {
    if (old) {
      await api.update(job.repo, old.checkId!, 'completed', 'neutral');
      await api.comment(job.repo, job.pr, 'No eligible English docs changes remain. No preview was requested.');
    }
    return;
  }
  if (old?.sha === job.sha && old.phase === 'complete') return;
  let state: State = { sha: job.sha!, requestId: job.id, installationId: api.installationId, phase: 'check-intent' };
  await save(state);
  const checkId = await api.check(job.repo, state.sha, state.requestId);
  state = { ...state, checkId, phase: 'deploy-intent' };
  await save(state);
  const deployment = await api.deploy(job.repo, job.pr, state.sha, state.requestId);
  state = { ...state, deploymentId: deployment.id, url: previewURL(deployment.url), phase: 'building' };
  await save(state);
  // This means the build request is being processed, not that Vercel has begun executing it.
  await api.update(job.repo, checkId, 'in_progress');
  await api.comment(job.repo, job.pr, `Docs preview requested for \`${state.sha}\`. Waiting for Vercel.`);
}
export function previewURL(host: string): string {
  const url = new URL(host.startsWith('https://') ? host : `https://${host}`);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.vercel.app') || url.username || url.password || url.port) {
    throw new Error('Unexpected preview hostname');
  }
  return url.href;
}
