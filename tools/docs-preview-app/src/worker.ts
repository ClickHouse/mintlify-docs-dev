import { DurableObject } from 'cloudflare:workers';
import { services, type Config } from './api';
import { processJob, type Job, type State } from './engine';
import { conclusion } from './policy';
import { verify } from './signature';
interface Env extends Config { PREVIEWS: DurableObjectNamespace<Preview> }
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/healthz' && request.method === 'GET') return Response.json({ ok: true, live: env.ENABLE_LIVE === 'true' });
    if (!['/webhooks/github', '/webhooks/vercel'].includes(path) || request.method !== 'POST') return new Response('Not found', { status: 404 });
    if (env.ENABLE_LIVE !== 'true') return new Response('Prototype disabled; configure sandbox accounts first', { status: 503 });
    // Bound webhook buffering without trusting Content-Length.
    const reader = request.body?.getReader();
    if (!reader) return new Response('Missing body', { status: 400 });
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2_000_000) { await reader.cancel(); return new Response('Too large', { status: 413 }); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
    const raw = new TextDecoder().decode(bytes);
    const kind = path.endsWith('/github') ? 'github' : 'vercel';
    if (!await verify(raw, request.headers.get(kind === 'github' ? 'x-hub-signature-256' : 'x-vercel-signature'),
      kind === 'github' ? env.GITHUB_WEBHOOK_SECRET : env.VERCEL_WEBHOOK_SECRET, kind)) return new Response('Invalid signature', { status: 401 });
    let body: any;
    try { body = JSON.parse(raw); } catch { return new Response('Invalid JSON', { status: 400 }); }
    let job: Job;
    if (kind === 'github') {
      if (request.headers.get('x-github-event') !== 'pull_request' || !['opened', 'reopened', 'synchronize', 'labeled', 'unlabeled'].includes(body.action)) return new Response('Ignored');
      if (['labeled', 'unlabeled'].includes(body.action) && body.label?.name !== 'docs-preview') return new Response('Ignored');
      if (String(body.installation?.id) !== env.GITHUB_INSTALLATION_ID) return new Response('Installation not allowed', { status: 403 });
      job = { kind, id: request.headers.get('x-github-delivery') ?? '', repo: body.repository?.full_name, pr: body.number, sha: body.pull_request?.head?.sha };
    } else {
      if (!conclusion(body.type)) return new Response('Ignored');
      const d = body.payload?.deployment;
      if (body.payload?.team?.id !== env.VERCEL_ORG_ID) return new Response('Team not allowed', { status: 403 });
      job = { kind, id: body.id, repo: d?.meta?.sourceRepository, pr: Number(d?.meta?.pullRequest), type: body.type, deploymentId: d?.id };
    }
    if (job.repo !== env.SOURCE_REPOSITORY) return new Response('Repository not allowed', { status: 403 });
    if (typeof job.id !== 'string' || !/^[\w-]{1,200}$/.test(job.id) || !Number.isSafeInteger(job.pr) || job.pr < 1 ||
      (kind === 'github' && !/^[a-f0-9]{40}$/.test(job.sha ?? '')) ||
      (kind === 'vercel' && typeof job.deploymentId !== 'string')) return new Response('Invalid event fields', { status: 400 });
    const stub = env.PREVIEWS.getByName(`${job.repo}#${job.pr}`);
    await stub.enqueue(job);
    return new Response('Accepted', { status: 202 });
  },
};
// HTTP handlers persist jobs and return quickly. Only the alarm mutates preview state.
export class Preview extends DurableObject<Env> {
  async enqueue(job: Job): Promise<void> {
    await this.ctx.storage.transaction(async tx => {
      const key = `event:${job.kind}:${job.id}`;
      if (await tx.get(key)) return;
      const queue = (await tx.get<Job[]>('queue')) ?? [];
      if (queue.length >= 100) throw new Error('Prototype queue limit reached');
      queue.push(job);
      await tx.put('queue', queue);
      await tx.put(key, true);
      await tx.setAlarm(Date.now() + 100);
    });
  }
  async alarm(): Promise<void> {
    const queue = (await this.ctx.storage.get<Job[]>('queue')) ?? [];
    if (!queue.length) return;
    const job = queue[0];
    let failed = false;
    try {
      await processJob(job, await this.ctx.storage.get<State>('state'), services(this.env), state => this.ctx.storage.put('state', state));
      await this.ctx.storage.delete(`error:${job.kind}:${job.id}`);
    } catch (error) {
      // Do not repeat an external POST after an ambiguous network failure.
      // Failed jobs are retained for diagnosis; automatic recovery is deliberately deferred.
      failed = true;
      await this.ctx.storage.put(`error:${job.kind}:${job.id}`,  { job, message: error instanceof Error ? error.message : 'Unknown error', at: new Date().toISOString() });
      console.error('Preview job failed', { kind: job.kind, id: job.id, repo: job.repo, pr: job.pr });
    }
    await this.ctx.storage.transaction(async tx => {
      if (failed) await tx.delete(`event:${job.kind}:${job.id}`);
      const current = (await tx.get<Job[]>('queue')) ?? [];
      await tx.put('queue', current.filter(j => !(j.id === job.id && j.kind === job.kind)));
      if (current.length > 1) await tx.setAlarm(Date.now() + 100);
    });
  }
}
