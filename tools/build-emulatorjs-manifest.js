#!/usr/bin/env node
'use strict';

// Dev-time tool: builds the manifest of one EmulatorJS version from the
// official versioned CDN, for Lobby240p's runtime installer.
//
//   node tools/build-emulatorjs-manifest.js 4.2.3 [4.2.2 ...]
//   node tools/build-emulatorjs-manifest.js --systems-only 4.2.3 [...]
//     (refreshes only the system → core table of existing manifests)
//
// Writes system/data/emulatorjs/<version>.json listing every file an offline
// runtime needs, with its size and SHA-256. Files are streamed and hashed,
// never stored. The file set is derived from that version's own sources:
//   - shared files: loader.js, the files loader.js loads, the compression
//     helpers referenced by emulator.min.js, version.json;
//   - translations: data/localization/*.json from the GitHub release tag;
//   - cores: every core named in src/emulator.js getCores(), in each of the
//     four variants (plain, -thread, -legacy, -thread-legacy) that exists,
//     plus cores/reports/<core>.json and what emulator.min.js loads beside a
//     core (cores/ppsspp-assets.zip: the PSP's fonts).
// Zero dependencies; Node 18+ (global fetch).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const runtime = require('../system/js/emulatorjsRuntime');

const OUTPUT_DIR = path.resolve(__dirname, '..', 'system', 'data', 'emulatorjs');
const CORE_VARIANTS = ['', '-thread', '-legacy', '-thread-legacy'];
const CONCURRENCY = 4;
const RETRIES = 3;

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

// Streams one file and returns { size, sha256 }, or null when it does not
// exist (404). Other failures are retried, then thrown.
async function hashRemote(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const declared = Number(response.headers.get('content-length'));
      const hash = crypto.createHash('sha256');
      let size = 0;
      for await (const chunk of response.body) {
        hash.update(chunk);
        size += chunk.length;
      }
      if (Number.isFinite(declared) && declared > 0 && declared !== size) {
        throw new Error(`truncated: ${size} of ${declared} bytes`);
      }
      return { size, sha256: hash.digest('hex') };
    } catch (error) {
      if (attempt >= RETRIES) throw new Error(`${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

// The getCores() table in src/emulator.js: EmulatorJS system → cores, the
// first core being the default EmulatorJS uses for that system.
function parseCoreTable(emulatorSource) {
  const match = /getCores\(\)\s*\{\s*let\s+rv\s*=\s*\{([\s\S]*?)\};/.exec(emulatorSource);
  if (!match) throw new Error('getCores() table not found in src/emulator.js');
  const systems = {};
  for (const entry of match[1].matchAll(/"([A-Za-z0-9_]+)"\s*:\s*\[([^\]]*)\]/g)) {
    systems[entry[1]] = [...entry[2].matchAll(/"([a-z0-9_]+)"/g)].map((name) => name[1]);
  }
  if (Object.keys(systems).length === 0) throw new Error('getCores() table is empty');
  return systems;
}

function parseCoreNames(emulatorSource) {
  return [...new Set(Object.values(parseCoreTable(emulatorSource)).flat())].sort();
}

function parseLoaderFiles(loaderSource) {
  const files = new Set();
  // Older releases use single quotes, 4.2.3 double quotes.
  for (const match of loaderSource.matchAll(/load(?:Script|Style)\((["'])([^"']+\.min\.(?:js|css))\1\)/g)) {
    files.add(match[2]);
  }
  if (files.size === 0) throw new Error('no minified files found in loader.js');
  return [...files];
}

function parseCompressionFiles(emulatorMinSource) {
  const files = new Set(emulatorMinSource.match(/compression\/[a-z0-9_.-]+\.(?:js|wasm)/g) || []);
  if (files.size === 0) throw new Error('no compression helpers found in emulator.min.js');
  return [...files].sort();
}

// cores/<core>-assets.zip, by core.
function parseCoreAssets(emulatorMinSource) {
  return [...new Set(emulatorMinSource.match(/cores\/[a-z0-9_]+-assets\.zip/g) || [])]
    .map((file) => ({ path: file, core: file.slice('cores/'.length, -'-assets.zip'.length), required: true }));
}

async function listLocalizationFiles(version) {
  const url = `https://api.github.com/repos/EmulatorJS/EmulatorJS/git/trees/v${version}?recursive=1`;
  const tree = JSON.parse(await fetchText(url));
  if (tree.truncated) throw new Error('GitHub tree listing is truncated');
  return tree.tree
    .map((entry) => entry.path)
    .filter((entryPath) => /^data\/localization\/[^/]+\.json$/.test(entryPath))
    .map((entryPath) => entryPath.slice('data/'.length))
    .sort();
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function buildManifest(version) {
  if (!runtime.isValidVersion(version)) throw new Error(`not a supported 4.x version: ${version}`);
  const base = runtime.cdnDataUrl(version);
  console.log(`\n== EmulatorJS ${version} (${base})`);

  const loaderSource = await fetchText(`${base}loader.js`);
  const emulatorMinSource = await fetchText(`${base}emulator.min.js`);
  const emulatorSource = await fetchText(`${base}src/emulator.js`);
  const versionJson = JSON.parse(await fetchText(`${base}version.json`));
  if (versionJson.version !== version) {
    throw new Error(`version.json reports ${versionJson.version}, expected ${version}`);
  }

  const cores = parseCoreNames(emulatorSource);
  const candidates = [
    ...['loader.js', 'version.json', ...parseLoaderFiles(loaderSource), ...parseCompressionFiles(emulatorMinSource)]
      .map((file) => ({ path: file, core: null, required: true })),
    ...(await listLocalizationFiles(version)).map((file) => ({ path: file, core: null, required: true })),
  ];
  for (const core of cores) {
    candidates.push({ path: `cores/reports/${core}.json`, core, required: false });
    for (const variant of CORE_VARIANTS) {
      candidates.push({ path: `cores/${core}${variant}-wasm.data`, core, required: false });
    }
  }
  candidates.push(...parseCoreAssets(emulatorMinSource));
  console.log(`${cores.length} cores, ${candidates.length} candidate files`);

  let done = 0;
  let bytes = 0;
  const hashed = await mapLimit(candidates, CONCURRENCY, async (candidate) => {
    const result = await hashRemote(base + candidate.path);
    done++;
    if (result) bytes += result.size;
    if (done % 20 === 0 || done === candidates.length) {
      console.log(`  ${done}/${candidates.length} checked, ${(bytes / 1048576).toFixed(1)} MB hashed`);
    }
    if (!result && candidate.required) throw new Error(`required file missing: ${candidate.path}`);
    return result ? { path: candidate.path, core: candidate.core, size: result.size, sha256: result.sha256 } : null;
  });

  const files = hashed.filter(Boolean).sort((a, b) => a.path.localeCompare(b.path));
  const coresWithFiles = [...new Set(files.filter((file) => file.core && file.path.endsWith('-wasm.data')).map((file) => file.core))];
  const missingCores = cores.filter((core) => !coresWithFiles.includes(core));
  if (missingCores.length) console.log(`  no core files on the CDN for: ${missingCores.join(', ')}`);

  const manifest = {
    format: 1,
    tool: 'tools/build-emulatorjs-manifest.js',
    version,
    source: base,
    generated: new Date().toISOString(),
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    cores: coresWithFiles.sort(),
    systems: parseCoreTable(emulatorSource),
    files: files.map(({ path: filePath, core, size, sha256 }) => (core ? { path: filePath, core, size, sha256 } : { path: filePath, size, sha256 })),
  };
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, `${version}.json`);
  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`wrote ${path.relative(process.cwd(), outputPath)}: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(1)} MB`);
}

async function refreshSystems(version) {
  const outputPath = path.join(OUTPUT_DIR, `${version}.json`);
  const manifest = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
  const systems = parseCoreTable(await fetchText(`${runtime.cdnDataUrl(version)}src/emulator.js`));
  const { files, ...head } = manifest;
  fs.writeFileSync(outputPath, `${JSON.stringify({ ...head, systems, files }, null, 1)}\n`);
  console.log(`updated systems table in ${path.relative(process.cwd(), outputPath)}`);
}

(async () => {
  const args = process.argv.slice(2);
  const systemsOnly = args[0] === '--systems-only';
  const versions = systemsOnly ? args.slice(1) : args;
  if (versions.length === 0) {
    console.error('usage: node tools/build-emulatorjs-manifest.js <version> [<version> ...]');
    process.exit(2);
  }
  for (const version of versions) await (systemsOnly ? refreshSystems(version) : buildManifest(version));
})().catch((error) => {
  console.error(`manifest build failed: ${error.message}`);
  process.exit(1);
});
