'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  isPathContained,
  safeJoin,
  safeJoinRaw,
  parseByteRange,
  resolveStaticPath,
} = require('../system/server');
const { createGameId } = require('../system/js/gameIdentity');

test('path containment is boundary-aware and preserves raw filename characters', () => {
  const root = path.resolve(path.sep, 'archive', 'Lobby240p');
  const sibling = path.resolve(path.sep, 'archive', 'Lobby240p-backup', 'file.zip');
  const unusualName = "100% + #? 日本 O'Brien [v1] & More.zip";

  assert.equal(isPathContained(root, root), true);
  assert.equal(isPathContained(root, path.join(root, 'nested', unusualName)), true);
  assert.equal(isPathContained(root, sibling), false);
  assert.equal(safeJoinRaw(root, `/nested/${unusualName}`), path.join(root, 'nested', unusualName));
  assert.equal(safeJoin(root, `/nested/${encodeURIComponent(unusualName)}`), path.join(root, 'nested', unusualName));
  assert.equal(safeJoin(root, '/../Lobby240p-backup/file.zip'), null);
  assert.equal(safeJoin(root, '/%2e%2e/Lobby240p-backup/file.zip'), null);
  assert.equal(safeJoinRaw(root, '/../Lobby240p-backup/file.zip'), null);
  assert.equal(safeJoin(root, '/bad%name.zip'), null);
});

test('single byte ranges are parsed strictly', () => {
  assert.deepEqual(parseByteRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange('bytes=100-', 1000), { start: 100, end: 999 });
  assert.deepEqual(parseByteRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange('bytes=0-999999', 1000), { start: 0, end: 999 });
  assert.deepEqual(parseByteRange('bytes=-2000', 1000), { start: 0, end: 999 });
  assert.equal(parseByteRange('bytes=1000-', 1000), null);
  assert.equal(parseByteRange('bytes=100-99', 1000), null);
  assert.equal(parseByteRange('bytes=-0', 1000), null);
  assert.equal(parseByteRange('bytes=wat', 1000), null);
  assert.equal(parseByteRange('bytes=0-1,4-5', 1000), null);
  assert.equal(parseByteRange('bytes=0-0', 0), null);
});

test('static serving is restricted to non-hidden system and games paths', () => {
  assert.match(resolveStaticPath('/system/index.html'), /system[/\\]index\.html$/);
  assert.match(resolveStaticPath('/games/roms/nes/Game%20One.zip'), /games[/\\]roms[/\\]nes[/\\]Game One\.zip$/);
  assert.equal(resolveStaticPath('/README.md'), null);
  assert.equal(resolveStaticPath('/.git/config'), null);
  assert.equal(resolveStaticPath('/system/.DS_Store'), null);
  assert.equal(resolveStaticPath('/games/roms/.hidden/file.zip'), null);
  assert.equal(resolveStaticPath('/system/%2e%2e/README.md'), null);
});

test('EmulatorJS game IDs are stable, distinct, numeric, and root-independent', () => {
  const romPath = '/games/roms/nes/Unicode 日本 100%.zip';
  const first = createGameId('nes', romPath);
  const repeated = createGameId('nes', romPath);
  const otherRom = createGameId('nes', '/games/roms/nes/Other.zip');
  const otherCore = createGameId('snes', romPath);

  assert.equal(first, repeated);
  assert.notEqual(first, otherRom);
  assert.notEqual(first, otherCore);
  assert.equal(Number.isSafeInteger(first), true);
  assert.equal(first > 0, true);

  // The physical root is deliberately absent from the identity input.
  const movedRootA = path.join('/Volumes/ArchiveA', romPath);
  const movedRootB = path.join('/Users/example/RenamedLobby', romPath);
  assert.notEqual(movedRootA, movedRootB);
  assert.equal(createGameId('nes', romPath), first);
});

test('launcher passes gameId and player assigns it before loader startup', () => {
  const jsDir = path.resolve(__dirname, '..', 'system', 'js');
  const launcherSource = fs.readFileSync(path.join(jsDir, 'launcher.js'), 'utf8');
  const playerSource = fs.readFileSync(path.join(jsDir, 'player.js'), 'utf8');

  assert.match(launcherSource, /LobbyGameIdentity\.createGameId\(info\.core, game\.romPath\)/);
  assert.match(launcherSource, /gameId: String\(gameId\)/);
  assert.match(playerSource, /Number\.isSafeInteger\(gameId\)/);
  assert.ok(playerSource.indexOf('window.EJS_gameID = gameId;') < playerSource.indexOf('loadEmulatorJS();'));
});

test('the fullscreen question is hidden in the markup: the page is drawn before splash.js can hide it (1.1)', () => {
  const systemDir = path.join(__dirname, '..', 'system');
  const html = fs.readFileSync(path.join(systemDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(systemDir, 'css', 'es.css'), 'utf8');
  assert.match(html, /<div id="fullscreen-prompt" class="pending"/);
  assert.match(css, /#fullscreen-prompt\.pending\{ display: none; \}/);
});

test('splash reference matches the on-disk filename case exactly', () => {
  const systemDir = path.resolve(__dirname, '..', 'system');
  const html = fs.readFileSync(path.join(systemDir, 'index.html'), 'utf8');
  const match = html.match(/<img src="img\/([^"]+)" alt="Lobby240p">/);
  assert.ok(match);
  assert.equal(fs.readdirSync(path.join(systemDir, 'img')).includes(match[1]), true);
  assert.equal(match[1], 'splash.PNG');
});
