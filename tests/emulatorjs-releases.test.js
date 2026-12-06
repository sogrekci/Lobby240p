'use strict';

// CHECK FOR NEW VERSIONS on the server: which GitHub releases count, the
// kept answer in runtime/ and the failures (system/emulatorjsReleases.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDataStore } = require('../system/dataStore');
const { parseReleases, createReleaseChecker, RELEASES_FILE } = require('../system/emulatorjsReleases');

const release = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, published_at: '2026-01-02T03:04:05Z', ...extra });

test('only stable releases newer than the reference count, newest first, without the v', () => {
  const versions = parseReleases([
    release('v4.3.0-pre', { prerelease: true }),
    release('v4.4.0', { draft: true }),
    release('v4.2.10'),
    release('v4.3.0'),
    release('4.2.4', { published_at: 'yesterday' }),
    release('v4.3.0'),
    release('v4.2.3'),
    release('v4.2.2'),
    release('v5.0.0'),
    release('nightly'),
    release('v4.3.1-rc1'),
    { tag_name: 'v4.9.9' },
    null,
  ], '4.2.3');
  assert.deepEqual(versions, [
    { version: '4.3.0', publishedAt: '2026-01-02T03:04:05Z' },
    { version: '4.2.10', publishedAt: '2026-01-02T03:04:05Z' },
    { version: '4.2.4', publishedAt: null },
  ]);
  assert.deepEqual(parseReleases([], '4.2.3'), []);
  assert.throws(() => parseReleases({ message: 'Not Found' }, '4.2.3'), /unexpected answer/);
});

function setup(t, fetchImpl) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby-releases-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataStore = createDataStore(root);
  const checker = createReleaseChecker({ dataStore, fetchImpl, reference: '4.2.3', now: () => new Date('2026-12-06T12:00:00Z') });
  return { root, dataStore, checker };
}

test('a check keeps its answer in runtime/ and a failed one keeps the last answer', async (t) => {
  let answer = async () => new Response(JSON.stringify([release('v4.2.4')]));
  let calls = 0;
  const { root, checker } = setup(t, (...args) => { calls++; return answer(...args); });
  assert.deepEqual(checker.stored(), { checkedAt: null, versions: [] });

  const result = await checker.check();
  const expected = { checkedAt: '2026-12-06T12:00:00.000Z', versions: [{ version: '4.2.4', publishedAt: '2026-01-02T03:04:05Z' }] };
  assert.deepEqual(result, expected);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'runtime', RELEASES_FILE), 'utf8')), expected);
  assert.deepEqual(checker.stored(), expected);

  answer = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(checker.check(), { name: 'ReleaseCheckError', message: 'could not reach GitHub' });
  answer = async () => new Response('nope', { status: 500 });
  await assert.rejects(checker.check(), { message: 'GitHub answered HTTP 500' });
  answer = async () => new Response('<html>');
  await assert.rejects(checker.check(), { message: 'unexpected answer from GitHub' });
  answer = async () => { const error = new Error('timed out'); error.name = 'TimeoutError'; throw error; };
  await assert.rejects(checker.check(), { message: 'GitHub did not answer in time' });
  assert.deepEqual(checker.stored(), expected);
  assert.equal(calls, 5);
});

test('two checks at once share one request', async (t) => {
  let release1;
  let calls = 0;
  const { checker } = setup(t, () => { calls++; return new Promise((resolve) => { release1 = resolve; }); });
  const first = checker.check();
  const second = checker.check();
  release1(new Response('[]'));
  assert.deepEqual(await first, await second);
  assert.equal(calls, 1);
});

test('a kept answer that was edited by hand is cleaned on reading', (t) => {
  const { dataStore, checker } = setup(t, async () => { throw new Error('unused'); });
  dataStore.writeText('runtime', RELEASES_FILE, JSON.stringify({
    checkedAt: '2026-12-06T12:00:00.000Z',
    versions: [{ version: '4.2.4' }, { version: '4.2.2' }, { version: '../../x' }, { version: '4.3.0-pre' }, 'junk'],
  }));
  assert.deepEqual(checker.stored(), { checkedAt: '2026-12-06T12:00:00.000Z', versions: [{ version: '4.2.4', publishedAt: null }] });
  dataStore.writeText('runtime', RELEASES_FILE, '{broken');
  assert.deepEqual(checker.stored(), { checkedAt: null, versions: [] });
  dataStore.writeText('runtime', RELEASES_FILE, JSON.stringify({ checkedAt: 'never', versions: [{ version: '4.2.4' }] }));
  assert.deepEqual(checker.stored(), { checkedAt: null, versions: [] });
});
