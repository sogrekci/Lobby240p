#!/usr/bin/env node
'use strict';

// Dev-time tool: does an EmulatorJS version still have every name Lobby240p
// relies on? Step 2 of "Adopting a new EmulatorJS version"
// (docs/emulatorjs.md).
//
//   node tools/check-emulatorjs.js 4.2.3 [4.3.0-pre ...]
//
// The names are listed in system/data/emulatorjs-contract.json, by the file
// of a runtime's data/ folder they appear in (loader.js, emulator.min.js).
// The files come from an installed runtime (runtime/emulatorjs/<version>/)
// or, when it is not installed, from the versioned CDN, read in memory:
// nothing is written. Prints what is missing; exits 1 when anything is.
// A name of kind "name" must appear as a whole identifier, one of kind
// "text" anywhere. Zero dependencies; Node 18+ (global fetch).

const fs = require('fs');
const path = require('path');
const runtime = require('../system/js/emulatorjsRuntime');

const ROOT = path.resolve(__dirname, '..');
const CONTRACT_FILE = path.join(ROOT, 'system', 'data', 'emulatorjs-contract.json');

function loadContract(file = CONTRACT_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function contains(source, name, kind) {
  if (kind === 'text') return source.includes(name);
  return new RegExp(`(^|[^\\w$])${escapeRegExp(name)}([^\\w$]|$)`).test(source);
}

// Checks the sources ({ 'loader.js': text|null, ... }) against the
// contract. Returns [{ file, about, missing: [names], absent: bool }].
function checkSources(contract, sources) {
  return contract.groups.map((group) => {
    const source = sources[group.file];
    if (typeof source !== 'string') return { file: group.file, about: group.about, missing: [...group.names], absent: true };
    return {
      file: group.file,
      about: group.about,
      missing: group.names.filter((name) => !contains(source, name, group.kind)),
      absent: false,
    };
  });
}

function contractFiles(contract) {
  return [...new Set(contract.groups.map((group) => group.file))];
}

// Reads a version's files: installed first, else the CDN. Returns
// { from, sources } where a file that cannot be had is null.
async function readSources(version, files, { root = ROOT, fetchText = defaultFetchText } = {}) {
  const local = path.join(root, 'runtime', 'emulatorjs', version);
  if (files.every((file) => fs.existsSync(path.join(local, file)))) {
    const sources = {};
    for (const file of files) sources[file] = fs.readFileSync(path.join(local, file), 'utf8');
    return { from: path.relative(root, local), sources };
  }
  const base = runtime.cdnDataUrl(version);
  const sources = {};
  for (const file of files) sources[file] = await fetchText(`${base}${file}`);
  return { from: base, sources };
}

async function defaultFetchText(url) {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

function report(version, from, results) {
  const lines = [`EmulatorJS ${version} (${from})`];
  let missing = 0;
  for (const result of results) {
    if (result.absent) {
      lines.push(`  ${result.file}: FILE NOT FOUND (${result.about})`);
      missing += result.missing.length;
    } else if (result.missing.length) {
      lines.push(`  ${result.file}: MISSING ${result.missing.join(', ')} (${result.about})`);
      missing += result.missing.length;
    }
  }
  if (!missing) lines.push('  everything Lobby240p relies on is there');
  return { text: lines.join('\n'), missing };
}

async function main(argv) {
  const versions = argv.filter((arg) => !arg.startsWith('-'));
  if (!versions.length) {
    console.error('usage: node tools/check-emulatorjs.js <version> [<version> ...]');
    return 2;
  }
  const contract = loadContract();
  const files = contractFiles(contract);
  let failed = false;
  for (const version of versions) {
    if (!runtime.isValidVersion(version)) {
      console.error(`Invalid EmulatorJS version: ${version}`);
      failed = true;
      continue;
    }
    const { from, sources } = await readSources(version, files);
    const { text, missing } = report(version, from, checkSources(contract, sources));
    console.log(text);
    if (missing) failed = true;
  }
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}

module.exports = { loadContract, checkSources, contractFiles, readSources, contains, report };
