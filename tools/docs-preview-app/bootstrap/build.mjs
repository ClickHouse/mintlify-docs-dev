import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bootstrapRoot = path.dirname(fileURLToPath(import.meta.url));
const pnpmVersion = '10.20.0';

// This first build experiment deliberately supports only the public staging repo.
export function readRequest(env) {
  if (env.DOCS_CONTENT_REPOSITORY !== 'ClickHouse/mintlify-docs-dev') {
    throw new Error('DOCS_CONTENT_REPOSITORY must be ClickHouse/mintlify-docs-dev');
  }
  const sha = env.DOCS_CONTENT_SHA ?? '';
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('DOCS_CONTENT_SHA must be a full lowercase commit SHA');
  const ref = env.DOCS_CONTENT_REF ?? '';
  if (!/^refs\/(heads\/[A-Za-z0-9_./-]+|pull\/[1-9][0-9]*\/head)$/.test(ref)) {
    throw new Error('DOCS_CONTENT_REF must be refs/heads/<branch> or refs/pull/<number>/head');
  }
  for (const [key, expected] of Object.entries({
    DOCS_DEPLOY_TARGET: 'english', DOCS_LOCALES: 'none', DOCS_REMOTES: 'none',
  })) {
    if (env[key] !== undefined && env[key] !== expected) throw new Error(`${key} must be ${expected}`);
  }
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'preview') {
    throw new Error('This bootstrap is for preview deployments only');
  }
  return { repository: env.DOCS_CONTENT_REPOSITORY, ref, sha };
}

export function childEnvironment(env, home) {
  // No inherited tokens, OIDC identity, npm config, Git config, or NODE_OPTIONS.
  // This is environment hygiene, not a sandbox for running untrusted code locally.
  return {
    PATH: env.PATH,
    HOME: home,
    TMPDIR: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    npm_config_cache: path.join(home, '.npm'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    CI: 'true',
    DOCS_DEPLOY_TARGET: 'english',
    DOCS_LOCALES: 'none',
    DOCS_REMOTES: 'none',
    VERCEL_ENV: 'preview',
    ...(env.VERCEL === '1' ? { VERCEL: '1' } : {}),
  };
}

function execute(command, args, options) {
  return execFileSync(command, args, {
    ...options,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
}

export function build({ env = process.env, root = bootstrapRoot, run = execute } = {}) {
  const request = readRequest(env);
  const output = path.join(root, 'dist');
  if (existsSync(output)) throw new Error('dist already exists; remove the previous bootstrap output before running again');
  const scratch = path.join(root, 'tmp');
  mkdirSync(scratch, { recursive: true });
  const work = mkdtempSync(path.join(scratch, 'bootstrap-'));
  const checkout = path.join(work, 'source');
  const home = path.join(work, 'home');
  mkdirSync(checkout);
  mkdirSync(home);
  const cleanEnv = childEnvironment(env, home);
  const options = { cwd: checkout, env: cleanEnv };
  const timings = {};
  const start = performance.now();
  function phase(name, action) {
    const before = performance.now();
    console.log(`[bootstrap] ${name}: starting`);
    const result = action();
    timings[name] = Math.round(performance.now() - before);
    console.log(`[bootstrap] ${name}: ${timings[name]} ms`);
    return result;
  }
  console.log(`[bootstrap] ${request.repository} ${request.ref} at ${request.sha}`);
  phase('fetch', () => {
    run('git', ['check-ref-format', request.ref], options);
    run('git', ['init', '--quiet'], options);
    run('git', ['remote', 'add', 'origin', `https://github.com/${request.repository}.git`], options);
    run('git', ['-c', 'submodule.recurse=false', 'fetch', '--depth=1', '--filter=blob:none', '--no-tags', '--recurse-submodules=no', 'origin', request.ref], options);
    const actual = run('git', ['rev-parse', 'FETCH_HEAD^{commit}'], { ...options, capture: true }).trim();
    if (actual !== request.sha) throw new Error(`Content ref moved: expected ${request.sha}, fetched ${actual}. Nothing was built.`);
    run('git', ['-c', 'submodule.recurse=false', 'checkout', '--detach', request.sha], options);
  });
  // Staging stores the site at repository root. A monorepo docs-only sparse
  // checkout is a later experiment; this must not claim to validate that path.
  const manifest = JSON.parse(readFileSync(path.join(checkout, 'package.json'), 'utf8'));
  if (manifest.packageManager !== `pnpm@${pnpmVersion}`) {
    throw new Error(`Expected packageManager pnpm@${pnpmVersion}; review the bootstrap pin before updating it`);
  }
  if (!existsSync(path.join(checkout, 'pnpm-lock.yaml'))) throw new Error('Missing pnpm-lock.yaml');
  if (existsSync(path.join(checkout, '.preview-scope.json'))) throw new Error('Committed .preview-scope.json is not supported by this staging test');
  const pnpm = args => run('npm', ['exec', '--yes', `--package=pnpm@${pnpmVersion}`, '--', 'pnpm', ...args], options);
  phase('install', () => pnpm(['install', '--frozen-lockfile']));
  phase('build', () => pnpm(['run', 'build:vercel']));
  const siteOutput = path.join(checkout, 'dist');
  if (!existsSync(path.join(siteOutput, 'docs', 'index.html'))) {
    throw new Error('Nimbus did not produce dist/docs/index.html');
  }
  phase('collect', () => cpSync(siteOutput, output, { recursive: true, errorOnExist: true, force: false }));
  timings.total = Math.round(performance.now() - start);
  const report = { ...request, scope: { target: 'english', locales: 'none', remotes: 'none' }, timingsMs: timings };
  // Keep provenance outside the public website output.
  writeFileSync(path.join(work, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[bootstrap] complete: ${JSON.stringify(report)}`);
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build();
