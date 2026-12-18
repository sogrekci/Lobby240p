'use strict';

// BIOS verification (Phase 6): compares games/bios/ with system/data/bios.json
// and explains what is missing, incomplete or unexpected. Read-only: it lists
// directories, reads files and ZIP members and hashes them; it never writes.
//
// Per BIOS file:   present (exact name) / case mismatch / missing /
//                  unreadable (not a ZIP, damaged, unsupported)
// Per member:      ok (known MD5) / unknown-version (MD5 matches none) /
//                  unchecked (no MD5 documented) / missing / unreadable
// Per system:      present / partial (a "one of" group is incomplete) /
//                  incomplete (needed member missing) / unknown-version /
//                  unreadable / missing
// Hints point at common mistakes (loose files, wrong folder, double or wrong
// extension, case, members under another name).
//
// Assembly (Phase 7.4a): EmulatorJS takes one BIOS file per game, so a
// system needing several files needs its ZIP. What is missing from it (or
// the whole ZIP) is looked for loose in games/bios/, one folder below
// (games/bios/psx/), as a ZIP member with other capitals, and as any file
// whose MD5 is a known member's. A BIOS completed that way is "assembled":
// pack(file) builds it in memory (zipWriter.js) for /api/bios/pack/<file>;
// nothing is ever written. A one-file BIOS found in a folder or under
// another name is served the same way under its expected name.
//
// More BIOS folders (1.1): extraFolders() names folders read after
// games/bios/, such as a library folder's bios/. A file name in an earlier
// folder hides the same name (any capitals) in a later one.

const fs = require('fs');
const path = require('path');
const { listZip, readZipMember, hashZipMember, hashFile, ZipError } = require('./zipReader');
const { createStoredZip } = require('./zipWriter');
const { isPathSymlinkFree } = require('./pathSafety');

const MAX_HASH_BYTES = 64 * 1024 * 1024;
const MAX_PACK_BYTES = 256 * 1024 * 1024;
const OTHER_ARCHIVES = ['.7z', '.rar', '.tar', '.gz'];

const MAX_HISCORE_BYTES = 4 * 1024 * 1024;

function loadBiosManifest(manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest?.version !== 1 || !Array.isArray(manifest.files)) throw new Error('Unsupported BIOS manifest');
  return manifest;
}

function listPlainEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.') && !entry.isSymbolicLink());
  } catch (error) {
    return [];
  }
}

function memberNames(member) {
  return [member.name, ...(member.aliases || [])];
}

function createBiosChecker({ gamesDir, manifest, trustRoot = path.dirname(gamesDir), extraFolders = () => [] }) {
  const biosDir = path.join(gamesDir, 'bios');
  const romsDir = path.join(gamesDir, 'roms');
  // A folder is listed only when no link leads to it from its anchor (the
  // archive root for games/: games/bios/ itself may not be a link either).
  const plainEntries = (dir, anchor = trustRoot) => (isPathSymlinkFree(anchor, dir) ? listPlainEntries(dir) : []);
  // The BIOS folders in order: { dir, anchor, label }.
  const folders = () => [{ dir: biosDir, anchor: trustRoot, label: 'games/bios/' }, ...extraFolders()];
  // The entries of every BIOS folder, the first folder's first: each with
  // its folder (folder) and its path (filePath).
  function biosListing() {
    const seen = new Set();
    const listing = [];
    for (const folder of folders()) {
      for (const dirent of plainEntries(folder.dir, folder.anchor)) {
        const lower = dirent.name.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        listing.push(Object.assign(dirent, { folder, filePath: path.join(folder.dir, dirent.name) }));
      }
    }
    return listing;
  }
  const cache = new Map(); // key → { stamp, value }
  const plans = new Map(); // BIOS file → how to build it, for assembled ones
  const packs = new Map(); // BIOS file → { stamp, data } of the last pack

  // Results are cached per file until its size or mtime changes.
  function cached(filePath, key, compute) {
    let stamp;
    try {
      const stats = fs.statSync(filePath);
      stamp = `${stats.size}:${stats.mtimeMs}`;
    } catch (error) {
      return compute();
    }
    const cacheKey = `${filePath}\0${key}`;
    const hit = cache.get(cacheKey);
    if (hit && hit.stamp === stamp) return hit.value;
    const value = compute();
    cache.set(cacheKey, { stamp, value });
    return value;
  }

  function safeHash(compute) {
    try {
      return { md5: compute() };
    } catch (error) {
      return { error: error instanceof ZipError ? error.code : 'unreadable', reason: error.message };
    }
  }

  function memberStatus(member, md5Result) {
    if (md5Result.error === 'too-large') return 'unchecked';
    if (md5Result.error) return 'unreadable';
    if (member.md5.length === 0) return 'unchecked';
    return member.md5.includes(md5Result.md5) ? 'ok' : 'unknown-version';
  }

  function fileMd5(filePath) {
    return cached(filePath, 'md5', () => safeHash(() => {
      if (fs.statSync(filePath).size > MAX_HASH_BYTES) throw new ZipError('too-large', 'File too large to check');
      return hashFile(filePath);
    }));
  }

  function checkSingleFile(entry, filePath) {
    const member = entry.members[0];
    const md5Result = fileMd5(filePath);
    return { members: [{ name: member.name, note: member.note, status: memberStatus(member, md5Result), foundAs: null }], hints: [] };
  }

  function checkZip(entry, filePath, displayName) {
    let listing;
    try {
      listing = cached(filePath, 'list', () => listZip(filePath));
    } catch (error) {
      const reason = error instanceof ZipError ? error.message : 'The file could not be read';
      return { unreadable: reason, members: entry.members.map((m) => ({ name: m.name, note: m.note, status: 'missing', foundAs: null })), hints: [] };
    }
    const files = listing.filter((member) => !member.directory);
    const byName = new Map(files.map((member) => [member.baseName, member]));
    const found = new Map(); // member name → its ZIP member
    const hashOf = (zipMember) => cached(filePath, `md5:${zipMember.name}`,
      () => safeHash(() => hashZipMember(filePath, zipMember, { maxBytes: MAX_HASH_BYTES })));

    const used = new Set();
    const members = entry.members.map((member) => {
      const names = memberNames(member);
      const exact = names.map((name) => byName.get(name)).find(Boolean);
      if (exact) {
        used.add(exact);
        found.set(member.name, exact);
        return { name: member.name, note: member.note, status: memberStatus(member, hashOf(exact)), foundAs: exact.baseName === member.name ? null : exact.baseName };
      }
      const lower = names.map((name) => name.toLowerCase());
      const caseVariant = files.find((file) => lower.includes(file.baseName.toLowerCase()));
      if (caseVariant) used.add(caseVariant);
      return { name: member.name, note: member.note, status: 'missing', foundAs: null, caseVariant: caseVariant?.baseName || null };
    });

    // The members found are the ZIP's; what is missing is looked for by
    // assembleZip (other capitals, other names, loose files).
    return { members, hints: [], zip: { filePath, displayName, files, used, found, hashOf } };
  }

  // Files a BIOS may come from besides its own name: loose in games/bios/
  // and one folder below. In games/bios/ itself a manifest file name (a ZIP,
  // a one-file BIOS) is that BIOS, not a source of another one.
  function biosPool(biosEntries) {
    const manifestNames = new Set(manifest.files.map((entry) => entry.file.toLowerCase()));
    const pool = [];
    for (const dirent of biosEntries) {
      if (dirent.isFile()) {
        if (!manifestNames.has(dirent.name.toLowerCase())) {
          pool.push({ name: dirent.name, filePath: dirent.filePath, where: dirent.folder.label, top: true });
        }
      } else if (dirent.isDirectory()) {
        for (const inner of plainEntries(dirent.filePath, dirent.folder.anchor)) {
          if (inner.isFile()) pool.push({ name: inner.name, filePath: path.join(dirent.filePath, inner.name), where: `${dirent.folder.label}${dirent.name}/`, top: false });
        }
      }
    }
    return pool;
  }

  // A source of a pack entry: a ZIP member or a file, read when the pack is
  // built.
  function zipSource(zip, zipMember) {
    return { path: zip.filePath, read: () => readZipMember(zip.filePath, zipMember, { maxBytes: MAX_HASH_BYTES }) };
  }

  // A pack's sources are read only up to the size Lobby240p checks at all
  // (MAX_HASH_BYTES); BIOS files are far smaller.
  function fileSource(filePath) {
    return {
      path: filePath,
      read: () => {
        if (fs.statSync(filePath).size > MAX_HASH_BYTES) throw new ZipError('too-large', 'BIOS file too large');
        return fs.readFileSync(filePath);
      },
    };
  }

  // Completes a ZIP BIOS (inspected: checkZip's result, or every member
  // missing when there is no ZIP) from the pool. Returns its hints and, when
  // anything came from outside the ZIP under its own name, the pack's plan.
  function assembleZip(entry, inspected, pool) {
    const zip = inspected.zip || null;
    const hints = [];
    const sources = new Map();
    for (const [name, zipMember] of zip?.found || []) sources.set(name, zipSource(zip, zipMember));
    const usedFiles = new Set();
    let assembled = !zip;
    const take = (member, result, source, hint, foundAs) => {
      Object.assign(result, { status: memberStatus(member, source.md5), foundAs, caseVariant: null });
      sources.set(member.name, source);
      hints.push(hint);
      assembled = true;
    };
    const missing = () => inspected.members.filter((result) => result.status === 'missing');
    const manifestMember = (name) => entry.members.find((candidate) => candidate.name === name);

    for (const result of missing()) {
      const member = manifestMember(result.name);
      const lower = memberNames(member).map((name) => name.toLowerCase());
      // Other capitals inside the ZIP.
      const variant = zip?.files.find((file) => file.baseName === result.caseVariant);
      if (variant) {
        take(member, result, { ...zipSource(zip, variant), md5: zip.hashOf(variant) },
          `${zip.displayName} contains "${variant.baseName}"; the emulator looks for "${member.name}" (capitals matter) — Lobby240p renames it when a game starts.`,
          variant.baseName);
        continue;
      }
      // A loose file or one in a folder, by name.
      const loose = pool.find((file) => !usedFiles.has(file) && lower.includes(file.name.toLowerCase()));
      if (loose) {
        usedFiles.add(loose);
        take(member, result, { ...fileSource(loose.filePath), md5: fileMd5(loose.filePath) },
          `${loose.name} is ${loose.top ? `loose in ${loose.where}` : `in ${loose.where}`} — Lobby240p adds it to ${entry.file} when a game starts.`,
          loose.top ? null : `${loose.where}${loose.name}`);
      }
    }
    // Right BIOS, wrong name: an unused ZIP member or a file with a known MD5.
    for (const result of missing()) {
      const member = manifestMember(result.name);
      if (member.md5.length === 0) continue;
      const zipMatch = zip?.files.find((file) => !zip.used.has(file) && member.md5.includes(zip.hashOf(file).md5));
      if (zipMatch) {
        zip.used.add(zipMatch);
        take(member, result, { ...zipSource(zip, zipMatch), md5: zip.hashOf(zipMatch) },
          `${zip.displayName} contains "${zipMatch.baseName}", which is ${member.name} under another name — Lobby240p uses it as ${member.name}.`,
          zipMatch.baseName);
        continue;
      }
      const fileMatch = pool.find((file) => !usedFiles.has(file) && member.md5.includes(fileMd5(file.filePath).md5));
      if (fileMatch) {
        usedFiles.add(fileMatch);
        take(member, result, { ...fileSource(fileMatch.filePath), md5: fileMd5(fileMatch.filePath) },
          `${fileMatch.where}${fileMatch.name} is ${member.name} under another name — Lobby240p adds it to ${entry.file} as ${member.name}.`,
          `${fileMatch.where}${fileMatch.name}`);
      }
    }
    const anyFound = inspected.members.some((result) => result.status !== 'missing');
    if (!assembled || !anyFound) return { hints, plan: null };
    // The pack: every member found, under its expected name, and the ZIP's
    // other files as they are.
    const entries = [...sources].map(([name, source]) => ({ name, path: source.path, read: source.read }));
    // (checkZip's `used` holds the members found under their names or other
    // capitals; the MD5 matches were added above.)
    for (const file of zip?.files || []) {
      if (!zip.used.has(file)) entries.push({ name: file.baseName, ...zipSource(zip, file) });
    }
    return { hints, plan: { kind: 'zip', entries } };
  }

  // A one-file BIOS that is not in a BIOS folder under its name: one folder
  // below, or under another name with its MD5.
  function assembleFile(entry, pool) {
    const member = entry.members[0];
    const lower = memberNames(member).map((name) => name.toLowerCase());
    const byName = pool.find((file) => !file.top && lower.includes(file.name.toLowerCase()));
    const byMd5 = byName || member.md5.length === 0 ? null
      : pool.find((file) => member.md5.includes(fileMd5(file.filePath).md5));
    const file = byName || byMd5;
    if (!file) return null;
    return {
      members: [{ name: member.name, note: member.note, status: memberStatus(member, fileMd5(file.filePath)), foundAs: `${file.where}${file.name}` }],
      hint: byName
        ? `${file.name} is in ${file.where} — Lobby240p uses it from there.`
        : `${file.where}${file.name} is ${member.name} under another name — Lobby240p uses it as ${member.name}.`,
      plan: { kind: 'file', entries: [{ name: entry.file, ...fileSource(file.filePath) }] },
    };
  }

  function systemStatus(entry, fileResult, needs) {
    if (!fileResult.present) return { status: 'missing', notes: [] };
    if (fileResult.unreadable) return { status: 'unreadable', notes: [fileResult.unreadable] };
    const present = new Set(fileResult.members
      .filter((member) => ['ok', 'unknown-version', 'unchecked'].includes(member.status))
      .map((member) => member.name));
    const notes = [];
    let incomplete = false;
    let partial = false;
    for (const need of needs) {
      if (typeof need === 'string') {
        if (!present.has(need)) {
          incomplete = true;
          notes.push(`${need} missing`);
        }
        continue;
      }
      const found = need.oneOf.filter((name) => present.has(name));
      if (found.length === 0) {
        incomplete = true;
        notes.push(`no ${need.label} (needs one of ${need.oneOf.join(', ')})`);
      } else if (need.reportMissing && found.length < need.oneOf.length) {
        // Groups where each file matters (regions); for others (Amiga
        // Kickstarts, 3DO models) one file is enough.
        partial = true;
        const missing = need.oneOf.filter((name) => !present.has(name));
        const notesByName = new Map(entry.members.map((member) => [member.name, member.missingNote]));
        const details = missing.map((name) => notesByName.get(name)).filter(Boolean);
        notes.push(`${found.length} of ${need.oneOf.length} ${need.label}${details.length ? ` (${details.join('; ')})` : ''}`);
      }
    }
    // An unknown version of a file the system needs is a warning; of an
    // extra file (e.g. a fallback PS1 BIOS next to all region files) a note.
    const needed = new Set(needs.flatMap((need) => (typeof need === 'string' ? [need] : need.oneOf)));
    const unknown = fileResult.members.filter((member) => member.status === 'unknown-version').map((member) => member.name);
    const unknownNeeded = needs.length === 0 ? unknown : unknown.filter((name) => needed.has(name));
    if (unknown.length) {
      notes.push(`unknown version: ${unknown.map((name) => (needs.length && !needed.has(name) ? `${name} (not needed)` : name)).join(', ')}`);
    }
    const unreadableMembers = fileResult.members.filter((member) => member.status === 'unreadable').map((member) => member.name);
    if (unreadableMembers.length) notes.push(`could not be checked: ${unreadableMembers.join(', ')}`);
    const status = incomplete ? 'incomplete'
      : partial ? 'partial'
        : unknownNeeded.length ? 'unknown-version'
          : 'present';
    return { status, notes };
  }

  // Loose files, wrong folders, wrong extensions and case mismatches.
  function directoryHints(biosEntries, results) {
    const hints = [];
    const manifestNames = new Map(manifest.files.map((entry) => [entry.file.toLowerCase(), entry]));
    const memberOwner = new Map();
    for (const entry of manifest.files) {
      if (entry.kind !== 'zip') continue;
      for (const member of entry.members) {
        for (const name of memberNames(member)) memberOwner.set(name.toLowerCase(), { entry, member });
      }
    }

    for (const dirent of biosEntries) {
      const lower = dirent.name.toLowerCase();
      if (dirent.isFile()) {
        if (manifestNames.has(lower)) continue;
        // A loose member is used by the assembly, which says so.
        if (memberOwner.has(lower)) continue;
        const withoutLast = lower.replace(/\.[^.]+$/, '');
        const extension = lower.slice(withoutLast.length);
        if (manifestNames.has(withoutLast)) {
          const entry = manifestNames.get(withoutLast);
          hints.push({ file: entry.file, message: `${dirent.name} has a double extension — rename it to ${entry.file}.` });
          continue;
        }
        if (OTHER_ARCHIVES.includes(extension) && manifestNames.has(`${withoutLast}.zip`)) {
          const entry = manifestNames.get(`${withoutLast}.zip`);
          hints.push({ file: entry.file, message: `${dirent.name} is not a ZIP — EmulatorJS needs ${entry.file}; repack it as a ZIP.` });
        }
      }
      // Files in a folder of games/bios/ are used by the assembly.
    }

    for (const system of plainEntries(romsDir).filter((dirent) => dirent.isDirectory())) {
      for (const inner of plainEntries(path.join(romsDir, system.name))) {
        const entry = manifestNames.get(inner.name.toLowerCase());
        if (inner.isFile() && entry && !results.get(entry.file)?.present) {
          hints.push({ file: entry.file, message: `${inner.name} is in games/roms/${system.name}/ — BIOS files belong in games/bios/.` });
        }
      }
    }
    return hints;
  }

  function check() {
    const biosEntries = biosListing();
    const pool = biosPool(biosEntries);
    const results = new Map();
    const hints = [];
    plans.clear();
    const files = manifest.files.map((entry) => {
      const exact = biosEntries.find((dirent) => dirent.isFile() && dirent.name === entry.file);
      const variant = exact ? null : biosEntries.find((dirent) => dirent.isFile() && dirent.name.toLowerCase() === entry.file.toLowerCase());
      const found = exact || variant;
      const result = { file: entry.file, kind: entry.kind, source: entry.source, present: !!found, caseVariant: variant?.name || null };
      if (found) {
        const filePath = found.filePath;
        const inspected = entry.kind === 'zip' ? checkZip(entry, filePath, found.name) : checkSingleFile(entry, filePath);
        if (entry.kind === 'zip' && !inspected.unreadable) {
          const assembly = assembleZip(entry, inspected, pool);
          for (const message of assembly.hints) hints.push({ file: entry.file, message });
          if (assembly.plan) plans.set(entry.file, assembly.plan);
        }
        Object.assign(result, inspected);
        for (const message of inspected.hints) hints.push({ file: entry.file, message });
        delete result.hints;
        delete result.zip;
        if (variant) {
          hints.push({ file: entry.file, message: `Found "${variant.name}"; EmulatorJS asks for "${entry.file}" — rename it (capitals matter on most systems).` });
        }
      } else if (entry.kind === 'zip') {
        const inspected = { members: entry.members.map((member) => ({ name: member.name, note: member.note, status: 'missing', foundAs: null })) };
        const assembly = assembleZip(entry, inspected, pool);
        result.members = inspected.members;
        for (const message of assembly.hints) hints.push({ file: entry.file, message });
        if (assembly.plan) {
          plans.set(entry.file, assembly.plan);
          result.present = true;
        }
      } else {
        const assembly = assembleFile(entry, pool);
        if (assembly) {
          result.members = assembly.members;
          result.present = true;
          hints.push({ file: entry.file, message: assembly.hint });
          plans.set(entry.file, assembly.plan);
        } else {
          result.members = entry.members.map((member) => ({ name: member.name, note: member.note, status: 'missing', foundAs: null }));
        }
      }
      // An assembled BIOS is served from /api/bios/pack/<file>.
      result.assembled = plans.has(entry.file);
      result.packUrl = result.assembled ? `/api/bios/pack/${encodeURIComponent(entry.file)}` : null;
      result.systems = Object.fromEntries(Object.entries(entry.systems).map(([systemId, rule]) => {
        const status = systemStatus(entry, result, rule.needs || []);
        if (result.assembled) status.notes.unshift('assembled by Lobby240p from the BIOS files');
        return [systemId, { required: rule.required, ...status }];
      }));
      results.set(entry.file, result);
      return result;
    });
    hints.push(...directoryHints(biosEntries, results));

    const systems = {};
    for (const result of files) {
      for (const [systemId, systemResult] of Object.entries(result.systems)) {
        systems[systemId] = { file: result.file, ...systemResult };
      }
    }
    return { verified: manifest.verified, files, systems, hints };
  }

  // The bytes of an assembled BIOS (a ZIP built in memory, or the file found
  // in a folder or under another name), or null when the file needs no
  // assembly. A pack is kept until one of its sources changes.
  function pack(fileName) {
    check();
    const plan = plans.get(fileName);
    if (!plan) return null;
    const stamp = plan.entries.map((source) => {
      const stats = fs.statSync(source.path);
      return `${source.name}:${source.path}:${stats.size}:${stats.mtimeMs}`;
    }).join('\n');
    const kept = packs.get(fileName);
    if (kept?.stamp === stamp) return kept.data;
    let data;
    if (plan.kind === 'file') {
      data = plan.entries[0].read();
    } else {
      let total = 0;
      const entries = plan.entries.map((source) => {
        const content = source.read();
        total += content.length;
        if (total > MAX_PACK_BYTES) throw new ZipError('too-large', 'BIOS pack too large');
        return { name: source.name, data: content };
      });
      data = createStoredZip(entries);
    }
    // The kept packs stay within one pack's limit in all.
    let cachedBytes = data.length;
    for (const [name, entry] of packs) {
      if (name !== fileName) cachedBytes += entry.data.length;
    }
    if (cachedBytes > MAX_PACK_BYTES) packs.clear();
    packs.set(fileName, { stamp, data });
    return data;
  }

  // The user's own hiscore.dat (where arcade games keep their scores): loose
  // in a BIOS folder or in its fbneo folder, as RetroArch has it. The one in
  // a mame2003 folder has another format. Null when there is none.
  function hiscoreDat() {
    for (const { dir, anchor } of folders().flatMap((folder) => [folder, { dir: path.join(folder.dir, 'fbneo'), anchor: folder.anchor }])) {
      const entry = plainEntries(dir, anchor).find((dirent) => dirent.isFile() && dirent.name.toLowerCase() === 'hiscore.dat');
      if (!entry) continue;
      const filePath = path.join(dir, entry.name);
      if (fs.statSync(filePath).size <= MAX_HISCORE_BYTES) return fs.readFileSync(filePath);
    }
    return null;
  }

  // Where /games/bios/<name> is: the first BIOS folder with a plain file of
  // exactly that name, as { dir, anchor }, or null.
  function fileFolder(name) {
    for (const folder of folders()) {
      if (plainEntries(folder.dir, folder.anchor).some((dirent) => dirent.isFile() && dirent.name === name)) return folder;
    }
    return null;
  }

  return Object.freeze({ check, pack, hiscoreDat, fileFolder });
}

module.exports = { MAX_HASH_BYTES, loadBiosManifest, createBiosChecker };
