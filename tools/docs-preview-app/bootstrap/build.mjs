import { mkdir, writeFile } from 'node:fs/promises';
const keys = ['DOCS_CONTENT_REPOSITORY', 'DOCS_CONTENT_SHA', 'DOCS_CONTENT_REF'];
const values = Object.fromEntries(keys.map(k => {
  if (!process.env[k]) throw new Error(`Missing ${k}`);
  return [k, process.env[k]];
}));
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Docs Preview prototype</title><h1>Deployment plumbing works</h1><p>This probe displays the requested revision. It does not fetch or render Nimbus content.</p><pre>${escape(JSON.stringify(values, null, 2))}</pre></html>`);
