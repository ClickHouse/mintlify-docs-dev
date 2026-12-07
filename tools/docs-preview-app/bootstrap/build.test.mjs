import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build, childEnvironment, readRequest } from './build.mjs';

const scratch = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tmp');
mkdirSync(scratch, { recursive: true });
const fixtures = mkdtempSync(path.join(scratch, 'tests-'));
const origin = path.join(fixtures, 'origin');
mkdirSync(origin);
const gitEnv = childEnvironment(process.env, fixtures);
const git = args => execFileSync('git', args, { cwd: origin, env: gitEnv, encoding: 'utf8' }).trim();
git(['init', '--quiet', '--initial-branch=main']);
writeFileSync(path.join(origin, 'package.json'), JSON.stringify({ packageManager: 'pnpm@10.20.0' }));
writeFileSync(path.join(origin, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
git(['add', '.']);
git(['-c', 'user.name=Bootstrap test', '-c', 'user.email=bootstrap@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
const sha = git(['rev-parse', 'HEAD']);
const request = { DOCS_CONTENT_REPOSITORY: 'ClickHouse/mintlify-docs-dev', DOCS_CONTENT_REF: 'refs/heads/main', DOCS_CONTENT_SHA: sha };

function exercise({ expectedSha = sha, failInstall = false, missingOutput = false } = {}) {
  const root = mkdtempSync(path.join(fixtures, 'run-'));
  const packageCalls = [];
  const env = { ...request, DOCS_CONTENT_SHA: expectedSha, PATH: process.env.PATH, VERCEL_TOKEN: 'secret-sentinel', VERCEL_OIDC_TOKEN: 'oidc-sentinel', GH_TOKEN: 'github-sentinel', NODE_OPTIONS: '--require=bad-file' };
  const run = (command, args, options) => {
    assert.equal(options.env.VERCEL_TOKEN, undefined);
    assert.equal(options.env.VERCEL_OIDC_TOKEN, undefined);
    assert.equal(options.env.GH_TOKEN, undefined);
    assert.equal(options.env.NODE_OPTIONS, undefined);
    if (command === 'git') {
      // Exercise real fetch/checkout semantics without network access.
      const localArgs = args[0] === 'remote' ? [...args.slice(0, 3), `file://${origin}`] : args;
      return execFileSync(command, localArgs, { cwd: options.cwd, env: options.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    assert.equal(command, 'npm');
    packageCalls.push(args);
    assert.equal(options.env.DOCS_REMOTES, 'none');
    assert.equal(options.env.DOCS_LOCALES, 'none');
    assert.equal(options.env.DOCS_DEPLOY_TARGET, 'english');
    assert.equal(readFileSync(path.join(options.cwd, 'package.json'), 'utf8'), readFileSync(path.join(origin, 'package.json'), 'utf8'));
    if (args.includes('install') && failInstall) throw new Error('fixture install failure');
    if (args.includes('build:vercel') && !missingOutput) {
      mkdirSync(path.join(options.cwd, 'dist/docs'), { recursive: true });
      writeFileSync(path.join(options.cwd, 'dist/docs/index.html'), '<h1>fixture output</h1>');
    }
  };
  return { root, packageCalls, execute: () => build({ env, root, run }) };
}

test('valid branch and PR refs are accepted; unrelated repositories and unsafe refs rejected', () => {
  assert.equal(readRequest(request).sha, sha);
  assert.equal(readRequest({ ...request, DOCS_CONTENT_REF: 'refs/pull/12/head' }).ref, 'refs/pull/12/head');
  for (const override of [
    { DOCS_CONTENT_REPOSITORY: 'ClickHouse/ClickHouse' },
    { DOCS_CONTENT_SHA: 'main' },
    { DOCS_CONTENT_REF: '--upload-pack=evil' },
  ]) assert.throws(() => readRequest({ ...request, ...override }));
});

test('scope expansion and production requests are rejected', () => {
  for (const override of [
    { DOCS_DEPLOY_TARGET: 'translations' }, { DOCS_LOCALES: 'all' },
    { DOCS_REMOTES: 'all' }, { VERCEL_ENV: 'production' },
  ]) assert.throws(() => readRequest({ ...request, ...override }));
});

test('a moved ref fails before checkout installation or output publication', () => {
  const attempt = exercise({ expectedSha: '0'.repeat(40) });
  assert.throws(attempt.execute, /Content ref moved/);
  assert.equal(attempt.packageCalls.length, 0);
  assert.equal(existsSync(path.join(attempt.root, 'dist')), false);
});

test('verified content produces output and a report; credentials are not inherited', () => {
  const attempt = exercise();
  const report = attempt.execute();
  assert.equal(report.sha, sha);
  assert.equal(attempt.packageCalls.length, 2);
  assert.ok(attempt.packageCalls[0].includes('--frozen-lockfile'));
  assert.equal(readFileSync(path.join(attempt.root, 'dist/docs/index.html'), 'utf8'), '<h1>fixture output</h1>');
  assert.ok(report.timingsMs.total >= 0);
  assert.throws(attempt.execute, /dist already exists/);
});

test('dependency failure propagates without running the build', () => {
  const attempt = exercise({ failInstall: true });
  assert.throws(attempt.execute, /fixture install failure/);
  assert.equal(attempt.packageCalls.length, 1);
  assert.equal(existsSync(path.join(attempt.root, 'dist')), false);
});

test('successful build command without a Nimbus page is not reported as success', () => {
  const attempt = exercise({ missingOutput: true });
  assert.throws(attempt.execute, /did not produce/);
  assert.equal(existsSync(path.join(attempt.root, 'dist')), false);
});
