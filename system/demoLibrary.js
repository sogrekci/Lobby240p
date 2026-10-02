'use strict';

// The demo library (Phase 7.4b): an optional set of fictional games that
// shows what Lobby240p does before the user has games of their own.
//
// The pack ships in system/demo/: pool.txt (every entry the maintainer wrote:
// name, description and details), media/ (five pictures and five videos) and
// placeholder.zip (not a game). Installing writes runtime/demo/: per demo
// system a gamelist.xml of 20 entries from the pool and a placeholder file
// per game, plus install.json. The server serves them as /games/demo/roms/…
// and the media as /games/demo/media/…, so the demo games have library paths
// of their own (Favorites, history, collections and STATISTICS work) while
// games/ is never written. Removing deletes runtime/demo/.

const fs = require('fs');
const path = require('path');

const DEMO_SYSTEMS = Object.freeze(['arcade', 'atari5200', 'gb', 'gba', 'mastersystem', 'megadrive', 'nds', 'nes', 'psx', 'snes']);
const GAMES_PER_SYSTEM = 20;
const MEDIA_COUNT = 5;
const INSTALL_VERSION = 1;
const POOL_KEYS = Object.freeze(['NAME', 'DESC', 'GENRE', 'DEVELOPER', 'PUBLISHER', 'RELEASED', 'RATING', 'PLAYERS']);

// pool.txt: blocks of "KEY: value" lines ended by "---"; # comments.
function parsePool(text) {
  const entries = [];
  let current = {};
  const finish = () => {
    if (current.NAME && current.DESC) entries.push(current);
    current = {};
  };
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line === '---') {
      finish();
      continue;
    }
    const match = /^([A-Z]+):\s*(.*)$/.exec(line);
    if (match && POOL_KEYS.includes(match[1])) current[match[1]] = match[2];
  }
  finish();
  return entries;
}

// A file name for a game's placeholder: the name without characters file
// systems refuse, never starting with a dot.
function demoFileName(name) {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim().slice(0, 120);
  return `${safe || 'Game'}.zip`;
}

function shuffled(items, random) {
  const copy = items.slice();
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

// The demo: per system 20 entries with different names (entries repeat
// across systems), each with a random picture and video (1–5).
function planDemo(entries, random = Math.random) {
  const systems = {};
  for (const systemId of DEMO_SYSTEMS) {
    const names = new Set();
    const games = [];
    for (const entry of shuffled(entries, random)) {
      if (games.length >= GAMES_PER_SYSTEM) break;
      if (names.has(entry.NAME.toLowerCase())) continue;
      names.add(entry.NAME.toLowerCase());
      games.push({
        ...entry,
        file: demoFileName(entry.NAME),
        image: 1 + Math.floor(random() * MEDIA_COUNT),
        video: 1 + Math.floor(random() * MEDIA_COUNT),
      });
    }
    systems[systemId] = games;
  }
  return systems;
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// A gamelist.xml of one demo system. Media paths go up to /games/demo/media/.
function gamelistXml(games) {
  const lines = ['<?xml version="1.0"?>', '<gameList>'];
  for (const game of games) {
    lines.push('\t<game>');
    lines.push(`\t\t<path>./${escapeXml(game.file)}</path>`);
    lines.push(`\t\t<name>${escapeXml(game.NAME)}</name>`);
    lines.push(`\t\t<desc>${escapeXml(game.DESC)}</desc>`);
    if (game.RATING) lines.push(`\t\t<rating>${escapeXml(game.RATING)}</rating>`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(game.RELEASED || '')) {
      lines.push(`\t\t<releasedate>${game.RELEASED.replace(/-/g, '')}T000000</releasedate>`);
    }
    for (const [tag, key] of [['developer', 'DEVELOPER'], ['publisher', 'PUBLISHER'], ['genre', 'GENRE'], ['players', 'PLAYERS']]) {
      if (game[key]) lines.push(`\t\t<${tag}>${escapeXml(game[key])}</${tag}>`);
    }
    lines.push(`\t\t<image>../../media/${game.image}.png</image>`);
    lines.push(`\t\t<video>../../media/${game.video}.mp4</video>`);
    lines.push('\t</game>');
  }
  lines.push('</gameList>', '');
  return lines.join('\n');
}

function createDemoLibrary({ dataStore, packDir }) {
  const poolPath = path.join(packDir, 'pool.txt');
  const placeholderPath = path.join(packDir, 'placeholder.zip');

  function readInstall() {
    let text;
    try {
      text = dataStore.readText('runtime', 'demo/install.json');
    } catch (error) {
      return null;
    }
    if (text === null) return null;
    try {
      const install = JSON.parse(text);
      return install?.version === INSTALL_VERSION && install.systems && typeof install.systems === 'object' ? install : null;
    } catch (error) {
      return null;
    }
  }

  // { installed, systems: { id: count }, poolEntries }
  function status() {
    const install = readInstall();
    let poolEntries = 0;
    try {
      poolEntries = parsePool(fs.readFileSync(poolPath, 'utf8')).length;
    } catch (error) {
      poolEntries = 0;
    }
    return {
      installed: !!install,
      systems: install ? Object.fromEntries(Object.entries(install.systems).map(([id, games]) => [id, games.length])) : {},
      poolEntries,
      installedAt: install?.installedAt || null,
    };
  }

  // The demo systems and their games' file names, for /api/systems and the
  // existence check.
  function installedSystems() {
    const install = readInstall();
    if (!install) return new Map();
    return new Map(Object.entries(install.systems).map(([id, games]) => [id, new Set(games.map((game) => game.file))]));
  }

  function remove() {
    dataStore.removeDirectory('runtime', 'demo');
  }

  // Writes a fresh demo (an existing one is replaced).
  function install(random = Math.random) {
    const entries = parsePool(fs.readFileSync(poolPath, 'utf8'));
    if (entries.length === 0) throw new Error('The demo pool is empty');
    const placeholder = fs.readFileSync(placeholderPath);
    const systems = planDemo(entries, random);
    remove();
    for (const [systemId, games] of Object.entries(systems)) {
      dataStore.writeText('runtime', `demo/roms/${systemId}/gamelist.xml`, gamelistXml(games));
      for (const game of games) dataStore.writeFile('runtime', `demo/roms/${systemId}/${game.file}`, placeholder);
    }
    const record = {
      version: INSTALL_VERSION,
      installedAt: Date.now(),
      systems: Object.fromEntries(Object.entries(systems).map(([id, games]) => [id, games.map((game) => ({
        name: game.NAME, file: game.file, image: game.image, video: game.video,
      }))])),
    };
    // Written last: a demo without install.json is not installed.
    dataStore.writeText('runtime', 'demo/install.json', `${JSON.stringify(record, null, 2)}\n`);
    return status();
  }

  return Object.freeze({ status, install, remove, installedSystems });
}

module.exports = {
  DEMO_SYSTEMS,
  GAMES_PER_SYSTEM,
  parsePool,
  planDemo,
  gamelistXml,
  demoFileName,
  createDemoLibrary,
};
