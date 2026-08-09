import test from 'node:test';
import assert from 'node:assert/strict';

import { authorizationHeaders, loadRemoteToken } from '../public/auth.js';

test('loadRemoteToken stores a strong fragment token and removes it from the address bar', () => {
  const token = 'a'.repeat(48);
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  let replaced = null;
  const location = { hash: `#token=${token}`, pathname: '/app', search: '?view=files' };
  const history = { replaceState: (_state, _title, url) => { replaced = url; } };

  assert.equal(loadRemoteToken(location, history, storage), token);
  assert.equal(values.get('downdocRemoteToken'), token);
  assert.equal(replaced, '/app?view=files');
  assert.deepEqual(authorizationHeaders(token), { authorization: `Bearer ${token}` });
});

test('loadRemoteToken rejects weak tokens and does not create authorization headers', () => {
  const storage = { getItem: () => null, setItem: () => assert.fail('must not store weak token') };
  const location = { hash: '#token=short', pathname: '/', search: '' };
  const history = { replaceState: () => {} };
  assert.equal(loadRemoteToken(location, history, storage), null);
  assert.deepEqual(authorizationHeaders(null), {});
});
