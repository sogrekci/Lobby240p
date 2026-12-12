'use strict';

// The README, the user guide (guide/) and the technical documentation
// (docs/) link to each other, to headings and to screenshots. These tests
// keep those links working: every relative link points at a file that
// exists, every #anchor at a heading of its page (GitHub's heading IDs),
// and every guide page is listed in the guide's index.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function markdownFiles() {
  const files = ['README.md', 'CHANGELOG.md'];
  for (const folder of ['guide', 'docs', path.join('docs', 'legal')]) {
    for (const name of fs.readdirSync(path.join(ROOT, folder))) {
      if (name.endsWith('.md')) files.push(path.join(folder, name));
    }
  }
  return files;
}

// Code blocks and inline code hold examples, not links.
function withoutCode(text) {
  return text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
}

// GitHub's heading IDs: lower case, punctuation removed, spaces to hyphens,
// repeated headings numbered.
function headingAnchors(text) {
  const anchors = new Set();
  const seen = new Map();
  for (const line of withoutCode(text).split('\n')) {
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const plain = match[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '');
    const slug = plain.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
    const count = seen.get(slug) || 0;
    seen.set(slug, count + 1);
    anchors.add(count ? `${slug}-${count}` : slug);
  }
  return anchors;
}

function links(text) {
  const found = [];
  const body = withoutCode(text);
  for (const match of body.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) found.push(match[1]);
  for (const match of body.matchAll(/<img\s[^>]*src="([^"]+)"/g)) found.push(match[1]);
  return found;
}

// A page of this repository on GitHub, as the pages of the user package link
// to files the package leaves out.
const GITHUB_FILE = 'https://github.com/sogrekci/Lobby240p/blob/main/';

// The local file and heading a link of `file` names; null for other sites.
function linkTarget(file, target) {
  const onGithub = target.startsWith(GITHUB_FILE);
  if (!onGithub && /^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  const [targetPath, anchor] = (onGithub ? target.slice(GITHUB_FILE.length) : target).split('#');
  const base = onGithub ? ROOT : path.dirname(file);
  return { onGithub, anchor, resolved: targetPath ? path.resolve(base, decodeURIComponent(targetPath)) : file };
}

test('every link and anchor to a file of the repository in the README, guide/ and docs/ resolves', () => {
  const problems = [];
  const anchorsOf = new Map();
  const anchors = (file) => {
    if (!anchorsOf.has(file)) anchorsOf.set(file, headingAnchors(fs.readFileSync(file, 'utf8')));
    return anchorsOf.get(file);
  };
  for (const relative of markdownFiles()) {
    const file = path.join(ROOT, relative);
    for (const target of links(fs.readFileSync(file, 'utf8'))) {
      const local = linkTarget(file, target);
      if (!local) continue;
      const { resolved, anchor } = local;
      if (!fs.existsSync(resolved)) {
        problems.push(`${relative}: ${target} (no such file)`);
        continue;
      }
      if (anchor && resolved.endsWith('.md') && !anchors(resolved).has(anchor)) {
        problems.push(`${relative}: ${target} (no such heading)`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('the pages of the user package link only to files in it (docs/maintenance.md)', () => {
  const command = /^git archive .*$/m.exec(fs.readFileSync(path.join(ROOT, 'docs', 'maintenance.md'), 'utf8'))[0];
  const packed = command.split(' vX.Y.Z ')[1].split(' ');
  const inPackage = (file) => packed.some((entry) => file === entry || file.startsWith(`${entry}/`));
  for (const entry of packed) assert.ok(fs.existsSync(path.join(ROOT, entry)), entry);
  const pages = markdownFiles().map((file) => file.split(path.sep).join('/')).filter(inPackage);
  assert.ok(pages.includes('README.md') && pages.includes('guide/getting-started.md'));
  const problems = [];
  for (const page of pages) {
    const file = path.join(ROOT, page);
    for (const target of links(fs.readFileSync(file, 'utf8'))) {
      const local = linkTarget(file, target);
      if (!local || local.onGithub) continue;
      const resolved = path.relative(ROOT, local.resolved).split(path.sep).join('/');
      if (!inPackage(resolved)) problems.push(`${page}: ${target}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('the guide index lists every guide page, and every page links back to it', () => {
  const index = fs.readFileSync(path.join(ROOT, 'guide', 'README.md'), 'utf8');
  const pages = fs.readdirSync(path.join(ROOT, 'guide')).filter((name) => name.endsWith('.md') && name !== 'README.md');
  assert.ok(pages.length >= 10, 'the guide has its pages');
  for (const page of pages) {
    assert.ok(index.includes(`](${page})`), `guide/README.md lists ${page}`);
    const text = fs.readFileSync(path.join(ROOT, 'guide', page), 'utf8');
    assert.ok(text.includes('[User guide](README.md)'), `${page} links back to the index`);
  }
});

test('the README links the user guide and the technical documentation', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('](guide/README.md)'));
  assert.ok(readme.includes(`](${GITHUB_FILE}docs/README.md)`));
});

test('heading anchors follow GitHub', () => {
  const anchors = headingAnchors('# One row per game (1G1R)\n## Levels: all systems, one game\n## Saves\n## Saves\n```\n# not a heading\n```\n');
  assert.deepEqual([...anchors], ['one-row-per-game-1g1r', 'levels-all-systems-one-game', 'saves', 'saves-1']);
});
