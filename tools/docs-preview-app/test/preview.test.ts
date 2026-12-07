import { describe, it, expect, vi } from 'vitest';
import { eligible, conclusion, type PR } from '../src/policy';
import { processJob, type State, type Services, type Job } from '../src/engine';
import { verify } from '../src/signature';
const repo = 'ClickHouse/mintlify-docs-dev';
const sha = 'a'.repeat(40);
const pr: PR = { state: 'open', head: { sha, repo: { full_name: repo, private: true } }, user: { type: 'User' }, labels: [], changed_files: 1 };
function fixture() {
  let state: State | undefined;
  const api: Services = {
    projectId: 'prj_test', docsRoot: '', installationId: 1,
    pr: vi.fn(async () => structuredClone(pr)), files: vi.fn(async () => [{ filename: 'guides/test.mdx' }]),
    check: vi.fn(async () => 7), update: vi.fn(async () => {}),
    deploy: vi.fn(async () => ({ id: 'dpl_test', url: 'test.vercel.app' })),
    deployment: vi.fn(async () => ({ id: 'dpl_test', readyState: 'READY', url: 'test.vercel.app', projectId: 'prj_test', meta: { requestId: 'delivery-1', sourceSha: sha, sourceRepository: repo, pullRequest: '1' } })),
    cancel: vi.fn(async () => {}), comment: vi.fn(async () => {}),
  };
  return { api, state: () => state, save: async (next: State) => { state = structuredClone(next); } };
}
const github: Job = { kind: 'github', id: 'delivery-1', repo, pr: 1, sha };
const vercel: Job = { kind: 'vercel', id: 'evt_1', repo, pr: 1, type: 'deployment.succeeded', deploymentId: 'dpl_test' };
describe('scope', () => {
  it.each(['docs/guides/a.mdx', 'docs/images/a.png'])('accepts monorepo path %s', filename => expect(eligible(pr, [{ filename }], repo)).toBe(true));
  it.each(['docs/fr/a.mdx', 'src/a.cpp', '.github/workflows/a.yml'])('skips %s', filename => expect(eligible(pr, [{ filename }], repo)).toBe(false));
  it('counts renames out of docs', () => expect(eligible(pr, [{ filename: 'archive/a.md', previous_filename: 'docs/a.md' }], repo)).toBe(true));
  it('handles staging root layout', () => expect(eligible(pr, [{ filename: 'guides/a.mdx' }], repo, '')).toBe(true));
  it('does not classify the prototype README as docs', () => expect(eligible(pr, [{ filename: 'tools/docs-preview-app/README.md' }], repo, '')).toBe(false));
  it('rejects incomplete file lists', () => expect(() => eligible({ ...pr, changed_files: 3000 }, [{ filename: 'src/a' }], repo)).toThrow('incomplete'));
  it('skips bot authors unless explicitly labeled', () => {
    const bot = { ...pr, user: { type: 'Bot' } };
    expect(eligible(bot, [{ filename: 'docs/a.md' }], repo)).toBe(false);
    expect(eligible({ ...bot, labels: [{ name: 'docs-preview' }] }, [{ filename: 'docs/a.md' }], repo)).toBe(true);
  });
  it('rejects forks in this initial slice', () => expect(eligible({ ...pr, head: { sha, repo: { full_name: 'other/fork', private: false } } }, [{ filename: 'docs/a.md' }], repo)).toBe(false));
});
describe('deployment lifecycle with mocked services', () => {
  it('creates a check, requests a deployment, then reports its verified result', async () => {
    const f = fixture(); await processJob(github, undefined, f.api, f.save);
    expect(f.state()?.phase).toBe('building');
    expect(f.api.check).toHaveBeenCalledWith(repo, sha, 'delivery-1');
    await processJob(vercel, f.state(), f.api, f.save);
    expect(f.api.update).toHaveBeenLastCalledWith(repo, 7, 'completed', 'success', 'https://test.vercel.app/');
    expect(f.state()?.phase).toBe('complete');
  });
  it('does not create anything for non-docs changes', async () => {
    const f = fixture(); vi.mocked(f.api.files).mockResolvedValue([{ filename: 'src/a.ts' }]);
    await processJob(github, undefined, f.api, f.save); expect(f.api.check).not.toHaveBeenCalled(); expect(f.api.deploy).not.toHaveBeenCalled();
  });
  it('drops stale PR delivery', async () => {
    const f = fixture(); await processJob({ ...github, sha: 'b'.repeat(40) }, undefined, f.api, f.save);
    expect(f.api.deploy).not.toHaveBeenCalled();
  });
  it('does not redeploy on duplicate PR delivery', async () => {
    const f = fixture(); await processJob(github, undefined, f.api, f.save); await processJob(github, f.state(), f.api, f.save);
    expect(f.api.deploy).toHaveBeenCalledTimes(1);
  });
  it('does not report success from an old deployment after a new push', async () => {
    const f = fixture(); await processJob(github, undefined, f.api, f.save); vi.mocked(f.api.update).mockClear();
    vi.mocked(f.api.pr).mockResolvedValue({ ...pr, head: { ...pr.head, sha: 'b'.repeat(40) } });
    await processJob(vercel, f.state(), f.api, f.save); expect(f.api.update).not.toHaveBeenCalled();
  });
  it('rejects a result from another Vercel project', async () => {
    const f = fixture(); await processJob(github, undefined, f.api, f.save);
    const d = await f.api.deployment('dpl_test'); vi.mocked(f.api.deployment).mockResolvedValue({ ...d, projectId: 'wrong' });
    await expect(processJob(vercel, f.state(), f.api, f.save)).rejects.toThrow('correlation');
  });
  it('reports build errors as failures', async () => {
    const f = fixture(); await processJob(github, undefined, f.api, f.save);
    const d = await f.api.deployment('dpl_test'); vi.mocked(f.api.deployment).mockResolvedValue({ ...d, readyState: 'ERROR' });
    await processJob({ ...vercel, type: 'deployment.error' }, f.state(), f.api, f.save);
    expect(f.api.update).toHaveBeenLastCalledWith(repo, 7, 'completed', 'failure', undefined);
  });
  it('leaves ambiguous POSTs for operator inspection instead of repeating them', async () => {
    const f = fixture(); vi.mocked(f.api.deploy).mockRejectedValue(new Error('timeout'));
    await expect(processJob(github, undefined, f.api, f.save)).rejects.toThrow('timeout');
    await expect(processJob(github, f.state(), f.api, f.save)).rejects.toThrow('Unresolved');
    expect(f.api.deploy).toHaveBeenCalledTimes(1);
  });
  it('does not treat deployment.ready as successful', () => expect(conclusion('deployment.ready')).toBeUndefined());
});
describe('raw-body HMAC verification', () => {
  it.each(['github', 'vercel'] as const)('verifies %s and rejects tampering', async kind => {
    const raw = '{"a":1}', secret = 'test-only-secret';
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: kind === 'github' ? 'SHA-256' : 'SHA-1' }, false, ['sign']);
    const signature = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw))), b => b.toString(16).padStart(2, '0')).join('');
    const header = kind === 'github' ? `sha256=${signature}` : signature;
    expect(await verify(raw, header, secret, kind)).toBe(true);
    expect(await verify('{ "a":1}', header, secret, kind)).toBe(false);
    expect(await verify(raw, header, 'wrong', kind)).toBe(false);
    expect(await verify(raw, null, secret, kind)).toBe(false);
  });
});
