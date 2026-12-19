'use strict';

// Lobby240p's own version (1.1): read from CHANGELOG.md, given by /api/about.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const { createAboutInfo, parseChangelog } = require('../system/aboutInfo');

const CHANGELOG = `# Changelog

## Unreleased

### Added

- **Next thing:** a [link](guide/x.md) and \`code\`,
  over two lines.

## [1.1.0] - 2027-01-20

An introduction that is no entry.

### Added

**A group**

- **Games** are played from a folder.
- A plain entry.

### Fixed

- Something that takes a good many words to describe, more than fit a title of one row.

## [1.0.0] - 2026-12-12

### Added

- Old.
`;

function appWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-about-'));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

test('the changelog is read as releases with plain-text entries', () => {
  const [unreleased, release, first] = parseChangelog(CHANGELOG);
  assert.deepEqual(unreleased, {
    version: null,
    date: null,
    entries: [{ kind: 'Added', title: 'Next thing', text: 'A link and code, over two lines.' }],
  });
  assert.equal(release.version, '1.1.0');
  assert.equal(release.date, '2027-01-20');
  assert.deepEqual(release.entries.slice(0, 2), [
    { kind: 'Added', title: 'Games', text: 'Games are played from a folder.' },
    { kind: 'Added', title: 'A plain entry.', text: 'A plain entry.' },
  ]);
  assert.equal(release.entries[2].kind, 'Fixed');
  assert.match(release.entries[2].title, /^Something that takes .*…$/);
  assert.ok(release.entries[2].title.length <= 71);
  assert.match(release.entries[2].text, /of one row\.$/);
  assert.equal(first.entries.length, 1);
  assert.deepEqual(parseChangelog(CHANGELOG.replace(/\n/g, '\r\n')), parseChangelog(CHANGELOG), 'Windows line ends');
});

test('a release, a copy between releases, a git clone and a missing changelog', () => {
  const released = appWith({ 'CHANGELOG.md': CHANGELOG.replace(/## Unreleased[\s\S]*?(?=## \[1\.1\.0\])/, '') });
  const between = appWith({ 'CHANGELOG.md': CHANGELOG });
  const empty = appWith({});
  try {
    const about = createAboutInfo({ appDir: released, platform: 'win32', nodeVersion: '22.1.0' }).read();
    assert.equal(about.version, '1.1.0');
    assert.equal(about.date, '2027-01-20');
    assert.equal(about.git, false);
    assert.equal(about.unreleased, false);
    assert.equal(about.news.length, 3);
    assert.equal(about.node, '22.1.0');
    assert.equal(about.platform, 'Windows');
    assert.equal(about.startedFrom, 'system/');

    fs.mkdirSync(path.join(between, '.git'));
    const clone = createAboutInfo({ appDir: between }).read();
    assert.equal(clone.version, '1.1.0');
    assert.equal(clone.git, true);
    assert.equal(clone.unreleased, true);
    assert.deepEqual(clone.news.map((entry) => entry.title), ['Next thing']);

    const unknown = createAboutInfo({ appDir: empty }).read();
    assert.equal(unknown.version, null);
    assert.deepEqual(unknown.news, []);
  } finally {
    for (const dir of [released, between, empty]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('/api/about answers for this copy, whose changelog names its version', async () => {
  const { server, HOST } = require('../system/server');
  await new Promise((resolve) => { server.listen(0, HOST, resolve); });
  try {
    const url = `http://${HOST}:${server.address().port}/api/about`;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    const about = await response.json();
    assert.match(about.version, /^\d+\.\d+\.\d+$/);
    assert.match(about.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(about.news.length > 0);
    for (const entry of about.news) {
      assert.ok(entry.kind && entry.title && entry.text);
      assert.doesNotMatch(entry.text, /\*\*|`|\]\(/);
    }
    assert.equal((await fetch(url, { method: 'POST' })).status, 405);
    assert.equal((await fetch(url, { headers: { Origin: 'http://example.com' } })).status, 403);
  } finally {
    await closeServer(server);
  }
});
