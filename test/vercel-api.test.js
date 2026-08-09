import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import statusHandler from '../api/status.js';
import demoScanHandler from '../api/demo-scan.js';
import blockedControlHandler from '../api/[action].js';

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('Vercel status always reports safe preview mode', () => {
  const response = responseRecorder();
  statusHandler({}, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { mode: 'preview', defaultPath: null, canApply: false, deployment: 'vercel' });
});

test('Vercel demo scan returns synthetic files and rename previews', () => {
  const response = responseRecorder();
  demoScanHandler({ method: 'POST', body: { settings: { rename: true } } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.mode, 'preview');
  assert.equal(response.body.files.length, 6);
  assert.equal(response.body.plan.length, 6);
  assert.match(response.body.plan[0].targetName, /^2026-08-/);
  assert.equal(response.body.scanId, null);
});

test('Vercel rejects every local-control API action', () => {
  for (const action of ['scan', 'apply', 'undo']) {
    const response = responseRecorder();
    blockedControlHandler({ query: { action } }, response);
    assert.equal(response.statusCode, 403);
    assert.match(response.body.error, /로컬 파일 제어/);
  }
});

test('web assets and API requests remain inside a reverse-proxy base path', () => {
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(index, /href="\.\/styles\.css"/);
  assert.match(index, /src="\.\/app\.js"/);
  assert.doesNotMatch(app, /['"]\/api\//);
  for (const endpoint of ['api/status', 'api/demo-scan', 'api/scan', 'api/apply', 'api/undo']) {
    assert.match(app, new RegExp(`['"]${endpoint.replace('/', '\\/')}`));
  }
});
