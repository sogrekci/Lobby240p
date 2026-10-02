#!/usr/bin/env node
'use strict';

// Builds a large fake library for measuring the launcher (Phase 7.3d):
// thousands of games with gamelists, artwork and empty ROM files, in a
// folder of its own, never in this repository's games/. Serve it with a
// second server:
//
//   node tools/large-library.js /tmp/lobby-large
//   PORT=8090 LOBBY240P_TEST_ARCHIVE_ROOT=/tmp/lobby-large node system/server.js
//
// --systems lists <folder>:<games>[:<kind>], kind one of
//   art    a gamelist whose games all name an image (the default)
//   noart  a gamelist without artwork
//   scan   no gamelist: only ROM files (the folder scan reads them)
// Every tenth game also gets a (Europe) version, for 1G1R. The demo
// pictures (system/demo/media/*.png, 800×600) are copied once into the folder and
// every game's image is a hard link to one of them: its own URL, as in a
// real library, without using disk space. --force replaces an existing
// folder.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SYSTEMS = 'nes:5000,snes:3000,megadrive:2000,psx:1500:noart,gba:1000:scan';
const EXTENSIONS = Object.freeze({ nes: 'nes', snes: 'sfc', megadrive: 'md', psx: 'cue', gba: 'gba', gb: 'gb', n64: 'z64' });
const PICTURES = ['1.png', '2.png', '3.png'].map((name) => path.resolve(__dirname, '..', 'system', 'demo', 'media', name));
const GENRES = ['Platform', 'Shooter', 'Racing', 'Puzzle', 'Fighting', 'Role-Playing', 'Sports'];

function parseArguments(argv) {
  const options = { dir: null, systems: DEFAULT_SYSTEMS, force: false };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--systems') options.systems = argv[++index];
    else if (argument === '--force') options.force = true;
    else if (!options.dir) options.dir = argument;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (!options.dir) throw new Error('Usage: node tools/large-library.js <dir> [--systems nes:5000,psx:1500:noart,gba:1000:scan] [--force]');
  return options;
}

function parseSystems(text) {
  return text.split(',').map((entry) => {
    const [id, count, kind = 'art'] = entry.split(':');
    if (!/^[a-z0-9]+$/.test(id) || !/^[0-9]+$/.test(count) || !['art', 'noart', 'scan'].includes(kind)) {
      throw new Error(`Bad system entry: ${entry}`);
    }
    return { id, count: Number(count), kind };
  });
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildSystem(romsDir, pictures, { id, count, kind }) {
  const dir = path.join(romsDir, id);
  const extension = EXTENSIONS[id] || 'bin';
  fs.mkdirSync(path.join(dir, 'media', 'images'), { recursive: true });
  const entries = [];
  for (let number = 1; number <= count; number++) {
    const title = `${id.toUpperCase()} Game ${String(number).padStart(5, '0')}`;
    const versions = number % 10 === 0 ? ['USA', 'Europe'] : ['USA'];
    for (const region of versions) {
      const name = `${title} (${region})`;
      fs.writeFileSync(path.join(dir, `${name}.${extension}`), '');
      let image = null;
      if (kind === 'art') {
        image = `./media/images/${name}.png`;
        fs.linkSync(pictures[number % pictures.length], path.join(dir, 'media', 'images', `${name}.png`));
      }
      entries.push({ name, file: `./${name}.${extension}`, image, number });
    }
  }
  if (kind === 'scan') return entries.length;
  const games = entries.map((entry) => [
    '  <game>',
    `    <path>${escapeXml(entry.file)}</path>`,
    `    <name>${escapeXml(entry.name)}</name>`,
    `    <desc>A generated game for measuring Lobby240p with a large library.</desc>`,
    `    <releasedate>${1985 + (entry.number % 20)}0101T000000</releasedate>`,
    `    <genre>${GENRES[entry.number % GENRES.length]}</genre>`,
    `    <players>${1 + (entry.number % 2)}</players>`,
    `    <rating>${((entry.number % 10) / 10).toFixed(1)}</rating>`,
    entry.image ? `    <image>${escapeXml(entry.image)}</image>` : null,
    '  </game>',
  ].filter(Boolean).join('\n'));
  fs.writeFileSync(path.join(dir, 'gamelist.xml'), `<?xml version="1.0"?>\n<gameList>\n${games.join('\n')}\n</gameList>\n`);
  return entries.length;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const root = path.resolve(options.dir);
  const repository = path.resolve(__dirname, '..');
  if (root === repository || root.startsWith(`${repository}${path.sep}`)) {
    throw new Error('The large library must be outside this repository.');
  }
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0) {
    if (!options.force) throw new Error(`${root} is not empty (use --force to replace it).`);
    fs.rmSync(root, { recursive: true, force: true });
  }
  const romsDir = path.join(root, 'games', 'roms');
  fs.mkdirSync(romsDir, { recursive: true });
  const picturesDir = path.join(root, 'pictures');
  fs.mkdirSync(picturesDir);
  const pictures = PICTURES.map((source) => {
    const copy = path.join(picturesDir, path.basename(source));
    fs.copyFileSync(source, copy);
    return copy;
  });
  let total = 0;
  for (const system of parseSystems(options.systems)) {
    const files = buildSystem(romsDir, pictures, system);
    total += files;
    console.log(`${system.id}: ${files} ROM files (${system.kind})`);
  }
  console.log(`${total} ROM files in ${root}`);
  console.log(`Serve it: PORT=8090 LOBBY240P_TEST_ARCHIVE_ROOT=${root} node system/server.js`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
