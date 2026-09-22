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

const fs = require('fs');
const path = require('path');
const { listZip, hashZipMember, hashFile, ZipError } = require('./zipReader');

const MAX_HASH_BYTES = 64 * 1024 * 1024;
const OTHER_ARCHIVES = ['.7z', '.rar', '.tar', '.gz'];

function loadBiosManifest(manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest?.version !== 1 || !Array.isArray(manifest.files)) throw new Error('Unsupported BIOS manifest');
  return manifest;
}

function plainEntries(dir) {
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

function createBiosChecker({ gamesDir, manifest }) {
  const biosDir = path.join(gamesDir, 'bios');
  const romsDir = path.join(gamesDir, 'roms');
  const cache = new Map(); // key → { stamp, value }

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

  function checkSingleFile(entry, filePath) {
    const member = entry.members[0];
    const md5Result = cached(filePath, 'md5', () => safeHash(() => {
      if (fs.statSync(filePath).size > MAX_HASH_BYTES) throw new ZipError('too-large', 'File too large to check');
      return hashFile(filePath);
    }));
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
    const hashOf = (zipMember) => cached(filePath, `md5:${zipMember.name}`,
      () => safeHash(() => hashZipMember(filePath, zipMember, { maxBytes: MAX_HASH_BYTES })));

    const used = new Set();
    const members = entry.members.map((member) => {
      const names = memberNames(member);
      const exact = names.map((name) => byName.get(name)).find(Boolean);
      if (exact) {
        used.add(exact);
        return { name: member.name, note: member.note, status: memberStatus(member, hashOf(exact)), foundAs: exact.baseName === member.name ? null : exact.baseName };
      }
      const lower = names.map((name) => name.toLowerCase());
      const caseVariant = files.find((file) => lower.includes(file.baseName.toLowerCase()));
      if (caseVariant) used.add(caseVariant);
      return { name: member.name, note: member.note, status: 'missing', foundAs: null, caseVariant: caseVariant?.baseName || null };
    });

    const hints = [];
    for (const member of members) {
      if (member.caseVariant) {
        hints.push(`${displayName} contains "${member.caseVariant}"; the emulator looks for "${member.name}" (capitals matter) — rename it inside the archive.`);
      }
    }
    // Unexpected members whose MD5 matches a known file that is otherwise
    // missing: right BIOS, wrong name. (A second copy of a file that is
    // already present under its expected name needs no hint.)
    const missingNames = new Set(members.filter((member) => member.status === 'missing').map((member) => member.name));
    for (const zipMember of files) {
      if (used.has(zipMember)) continue;
      const result = hashOf(zipMember);
      if (!result.md5) continue;
      const match = entry.members.find((member) => missingNames.has(member.name) && member.md5.includes(result.md5));
      if (match) {
        hints.push(`${displayName} contains "${zipMember.baseName}", which is ${match.name} under another name — rename it to "${match.name}".`);
      }
    }
    return { members, hints };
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
        const owner = memberOwner.get(lower);
        if (owner) {
          hints.push({ file: owner.entry.file, message: `${dirent.name} is loose in games/bios/ — put it inside ${owner.entry.file}.` });
          continue;
        }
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
      } else if (dirent.isDirectory()) {
        for (const inner of plainEntries(path.join(biosDir, dirent.name))) {
          const entry = manifestNames.get(inner.name.toLowerCase());
          if (inner.isFile() && entry && !results.get(entry.file)?.present) {
            hints.push({ file: entry.file, message: `${inner.name} is in games/bios/${dirent.name}/ — move it to games/bios/.` });
          }
        }
      }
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
    const biosEntries = plainEntries(biosDir);
    const results = new Map();
    const hints = [];
    const files = manifest.files.map((entry) => {
      const exact = biosEntries.find((dirent) => dirent.isFile() && dirent.name === entry.file);
      const variant = exact ? null : biosEntries.find((dirent) => dirent.isFile() && dirent.name.toLowerCase() === entry.file.toLowerCase());
      const found = exact || variant;
      const result = { file: entry.file, kind: entry.kind, source: entry.source, present: !!found, caseVariant: variant?.name || null };
      if (found) {
        const filePath = path.join(biosDir, found.name);
        const inspected = entry.kind === 'zip' ? checkZip(entry, filePath, found.name) : checkSingleFile(entry, filePath);
        Object.assign(result, inspected);
        for (const message of inspected.hints) hints.push({ file: entry.file, message });
        delete result.hints;
        if (variant) {
          hints.push({ file: entry.file, message: `Found "${variant.name}"; EmulatorJS asks for "${entry.file}" — rename it (capitals matter on most systems).` });
        }
      } else {
        result.members = entry.members.map((member) => ({ name: member.name, note: member.note, status: 'missing', foundAs: null }));
      }
      result.systems = Object.fromEntries(Object.entries(entry.systems).map(([systemId, rule]) => [
        systemId, { required: rule.required, ...systemStatus(entry, result, rule.needs || []) },
      ]));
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

  return Object.freeze({ check });
}

module.exports = { MAX_HASH_BYTES, loadBiosManifest, createBiosChecker };
