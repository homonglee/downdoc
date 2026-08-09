import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createServer } from '../src/server.js';

async function withServer(t, options = {}) {
  const server = createServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test('status distinguishes trusted local requests from tunneled requests', async (t) => {
  const base = await withServer(t);
  const local = await (await fetch(`${base}/api/status`)).json();
  const tunneled = await (await fetch(`${base}/api/status`, { headers: { 'x-forwarded-for': '203.0.113.10' } })).json();
  assert.equal(local.mode, 'local');
  assert.equal(tunneled.mode, 'preview');
});

test('tunneled requests cannot scan local files', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-api-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'private.txt'), 'secret');
  const base = await withServer(t, { allowedRoot: root });
  const response = await fetch(`${base}/api/scan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
    body: JSON.stringify({ path: root, settings: {} }),
  });
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /private\.txt|secret/);
});

test('authenticated tunneled requests can scan only the configured root', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-remote-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'remote-report.pdf'), 'remote');
  const base = await withServer(t, { allowedRoot: root, remoteToken: 'test-remote-token' });
  const headers = {
    'authorization': 'Bearer test-remote-token',
    'content-type': 'application/json',
    'x-forwarded-for': '203.0.113.10',
  };

  const status = await (await fetch(`${base}/api/status`, { headers })).json();
  const response = await fetch(`${base}/api/scan`, {
    method: 'POST', headers, body: JSON.stringify({ path: root, settings: {} }),
  });
  const payload = await response.json();

  assert.equal(status.mode, 'remote');
  assert.equal(status.canApply, true);
  assert.equal(status.defaultPath, path.resolve(root));
  assert.equal(response.status, 200);
  assert.equal(payload.mode, 'remote');
  assert.equal(payload.files[0].name, 'remote-report.pdf');
});

test('local scan returns a real plan only for the configured root', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-api-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'report.pdf'), 'report');
  const base = await withServer(t, { allowedRoot: root });
  const response = await fetch(`${base}/api/scan`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: root, settings: {} }),
  });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.files[0].name, 'report.pdf');
  assert.equal(payload.plan[0].category, 'Documents');
});
