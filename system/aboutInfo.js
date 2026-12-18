// Lobby240p's own version (1.1), for SETTINGS → ABOUT and LIBRARY HEALTH.
// CHANGELOG.md beside system/ is the only place a version is written: its
// first "## [1.1.0] - 2027-01-20" heading is the version, the list under it
// what is new. Entries under "## Unreleased" (a git clone between releases)
// are named as such. Entries are given as plain text, without Markdown.

const fs = require('fs');
const path = require('path');

const MAX_CHANGELOG_BYTES = 2 * 1024 * 1024;
const MAX_TITLE_LENGTH = 70;
const RELEASE_HEADING = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})\s*$/;
const PLATFORMS = Object.freeze({ darwin: 'macOS', win32: 'Windows', linux: 'Linux' });

function plainText(markdown) {
  return markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortened(text) {
  if (text.length <= MAX_TITLE_LENGTH) return text;
  return `${text.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, '').replace(/[\s,;:.(–—-]+$/, '')}…`;
}

// "**Title:** text" has a title of its own; any other entry is titled by
// its bold start or its first words, and its text is the whole entry.
function changelogEntry(kind, markdown) {
  const titled = /^\*\*([^*]+):\*\*\s*(.+)$/.exec(markdown);
  if (titled) {
    const text = plainText(titled[2]);
    return { kind, title: shortened(plainText(titled[1])), text: `${text.charAt(0).toUpperCase()}${text.slice(1)}` };
  }
  const bold = /^\*\*([^*]+)\*\*/.exec(markdown);
  const text = plainText(markdown);
  return { kind, title: shortened(bold ? plainText(bold[1]) : text), text };
}

// [{ version, date, entries: [{ kind, title, text }] }], newest first;
// version and date are null for Unreleased.
function parseChangelog(source) {
  const releases = [];
  let release = null;
  let kind = null;
  let entry = null;
  const closeEntry = () => {
    if (release && kind && entry) release.entries.push(changelogEntry(kind, entry.join(' ')));
    entry = null;
  };
  for (const line of String(source).split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      closeEntry();
      kind = null;
      const heading = RELEASE_HEADING.exec(line);
      release = null;
      if (heading) release = { version: heading[1], date: heading[2], entries: [] };
      else if (/^## \[?Unreleased\]?\s*$/i.test(line)) release = { version: null, date: null, entries: [] };
      if (release) releases.push(release);
    } else if (line.startsWith('### ')) {
      closeEntry();
      kind = line.slice(4).trim();
    } else if (line.startsWith('- ')) {
      closeEntry();
      entry = [line.slice(2).trim()];
    } else if (entry && /^\s+\S/.test(line)) {
      entry.push(line.trim());
    } else {
      closeEntry();
    }
  }
  closeEntry();
  return releases;
}

// appDir holds the running version's CHANGELOG.md and system/.
function createAboutInfo({ appDir, rootDir = appDir, platform = process.platform, nodeVersion = process.versions.node }) {
  function readReleases() {
    try {
      const file = path.join(appDir, 'CHANGELOG.md');
      if (fs.statSync(file).size > MAX_CHANGELOG_BYTES) return [];
      return parseChangelog(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      return [];
    }
  }

  function read() {
    const releases = readReleases();
    const released = releases.find((release) => release.version) || null;
    // Above the first release: changes that are in no release yet.
    const unreleased = releases[0] && !releases[0].version && releases[0].entries.length ? releases[0] : null;
    return {
      version: released?.version || null,
      date: released?.date || null,
      git: fs.existsSync(path.join(appDir, '.git')),
      unreleased: !!unreleased,
      news: (unreleased || released)?.entries || [],
      node: nodeVersion,
      platform: PLATFORMS[platform] || platform,
      startedFrom: `${path.relative(rootDir, path.join(appDir, 'system')).split(path.sep).join('/')}/`,
    };
  }

  return { read };
}

module.exports = { createAboutInfo, parseChangelog };
