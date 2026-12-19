'use strict';

// The starter (1.1): system/start.js starts the version chosen in
// runtime/lobby240p/, else the folder's own, and starts it again on request.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const versions = require('../system/versions');

const SYSTEM = path.resolve(__dirname, '..', 'system');
const roots = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const changelog = (version) => `# Changelog\n\n## [${version}] - 2027-01-20\n\n### Added\n\n- **New:** x.\n`;

// An unpacked folder with the real starter and a pretended server.
function folder({ own = '1.1.0', server = '' } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-start-')));
  roots.push(root);
  for (const name of ['start.js', 'versions.js', 'aboutInfo.js', 'pathSafety.js']) {
    write(path.join(root, 'system', name), fs.readFileSync(path.join(SYSTEM, name)));
  }
  write(path.join(root, 'system', 'server.js'), server);
  write(path.join(root, 'CHANGELOG.md'), changelog(own));
  return root;
}

function install(root, version, server = '') {
  const dir = versions.versionDir(root, version);
  write(path.join(dir, 'system', 'server.js'), server);
  write(path.join(dir, 'CHANGELOG.md'), changelog(version));
  write(path.join(dir, versions.INSTALLED_FILE), '{}');
  return dir;
}

function choose(root, version) {
  write(path.join(root, 'runtime', versions.VERSIONS_DIR, versions.CURRENT_FILE), `${version}\n`);
}

// What a pretended server does: say its name and whether it would open the
// browser, then listen (or not) and end with an exit code.
const pretended = (name, { listen = true, code = 0 } = {}) => `
console.log('${name} browser=' + process.env.LOBBY240P_OPEN_BROWSER + (process.env.LOBBY240P_FAILED_VERSION ? ' failed=' + process.env.LOBBY240P_FAILED_VERSION : ''));
const end = () => process.exit(${code});
${listen ? "process.send({ type: 'listening' }, end);" : 'end();'}
`;

async function run(root, env = {}) {
  const child = spawn(process.execPath, [path.join(root, 'system', 'start.js')], {
    env: { ...process.env, LOBBY240P_TEST_ARCHIVE_ROOT: '', LOBBY240P_OPEN_BROWSER: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const [code] = await once(child, 'close');
  return { code, output };
}

test('the chosen version is the installed one named in current.txt, if it is newer than the folder\'s own', () => {
  const root = folder();
  assert.equal(versions.chosenVersion(root), null, 'nothing chosen');
  choose(root, '1.2.0');
  assert.equal(versions.chosenVersion(root), null, 'chosen but not there');
  const dir = install(root, '1.2.0');
  assert.equal(versions.chosenVersion(root), '1.2.0');

  fs.rmSync(path.join(dir, versions.INSTALLED_FILE));
  assert.equal(versions.chosenVersion(root), null, 'not unpacked to its end');
  install(root, '1.2.0');

  for (const text of ['../../evil', '1.2', '1.2.0/..', 'v1.2.0', '', '1.2.0\n1.3.0']) {
    choose(root, text);
    assert.equal(versions.chosenVersion(root), null, JSON.stringify(text));
  }

  // A newer ZIP unpacked by hand goes before an older update.
  choose(root, '1.2.0');
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), changelog('1.10.0'));
  assert.equal(versions.chosenVersion(root), null);
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), changelog('1.1.0'));
  assert.equal(versions.chosenVersion(root), '1.2.0');

  // A git clone always starts its own code.
  fs.mkdirSync(path.join(root, '.git'));
  assert.equal(versions.chosenVersion(root), null);
});

test('a version that is a link to somewhere else is not started', (t) => {
  const root = folder();
  const elsewhere = folder();
  const real = install(elsewhere, '1.2.0');
  fs.mkdirSync(path.join(root, 'runtime', versions.VERSIONS_DIR), { recursive: true });
  try {
    fs.symlinkSync(real, versions.versionDir(root, '1.2.0'), 'junction');
  } catch (error) {
    t.skip('links cannot be made here');
    return;
  }
  choose(root, '1.2.0');
  assert.equal(versions.chosenVersion(root), null);
});

test('a version in runtime/lobby240p/ belongs to the folder around it', () => {
  const root = folder();
  assert.equal(versions.rootFor(root), root);
  assert.equal(versions.rootFor(install(root, '1.2.0')), root);
  const loose = path.join(root, 'elsewhere', 'runtime', 'lobby240p', '1.2.0');
  assert.equal(versions.rootFor(loose), loose, 'no Lobby240p folder around it');
});

test('start.js starts the folder\'s own version, or the chosen one, and gives its exit code', async () => {
  const root = folder({ server: pretended('own', { code: 3 }) });
  assert.deepEqual(await run(root), { code: 3, output: 'own browser=1\n' });
  assert.match((await run(root, { LOBBY240P_OPEN_BROWSER: '0' })).output, /browser=0/);
  install(root, '1.2.0', pretended('update'));
  choose(root, '1.2.0');
  assert.deepEqual(await run(root), { code: 0, output: 'update browser=1\n' });
});

test('a server that asks for it is started again, with the version chosen meanwhile and no new browser tab', async () => {
  const root = folder();
  install(root, '1.2.0', pretended('update'));
  const current = path.join(root, 'runtime', versions.VERSIONS_DIR, versions.CURRENT_FILE);
  fs.writeFileSync(path.join(root, 'system', 'server.js'), `
require('fs').writeFileSync(${JSON.stringify(current)}, '1.2.0');
${pretended('own', { code: versions.EXIT_RESTART })}`);
  const { code, output } = await run(root);
  assert.equal(code, 0);
  assert.equal(output, 'own browser=1\nLobby240p starts again…\nupdate browser=0\n');
});

test('an update that does not start is left for the folder\'s own version', async () => {
  const root = folder({ server: pretended('own') });
  choose(root, '1.2.0');
  install(root, '1.2.0', 'throw new Error("broken update");');
  const broken = await run(root);
  assert.equal(broken.code, 0);
  assert.match(broken.output, /broken update/);
  assert.match(broken.output, /Lobby240p 1\.2\.0 did not start; starting the version in this folder instead\.\nown browser=1 failed=1\.2\.0\n$/);

  // Asking for a restart before it ever answered is no start either.
  install(root, '1.2.0', pretended('update', { listen: false, code: versions.EXIT_RESTART }));
  assert.match((await run(root)).output, /did not start; .*\nown browser=1 failed=1\.2\.0\n$/);

  // A port in use is no fault of the version: said once.
  install(root, '1.2.0', pretended('update', { listen: false, code: versions.EXIT_PORT_IN_USE }));
  assert.deepEqual(await run(root), { code: versions.EXIT_PORT_IN_USE, output: 'update browser=1\n' });
});

test('a version that does not start is left for the one before it, not the oldest', async () => {
  const root = folder({ server: pretended('own') });
  install(root, '1.2.0', pretended('second'));
  install(root, '1.3.0', 'process.exit(1);');
  choose(root, '1.3.0');
  const once = await run(root);
  assert.match(once.output, /Lobby240p 1\.3\.0 did not start; starting 1\.2\.0 instead\.\nsecond browser=1 failed=1\.3\.0\n$/);

  // That one neither: the folder's own, and the version asked for is named.
  install(root, '1.2.0', 'process.exit(1);');
  install(root, '1.4.0', pretended('never asked for'));
  const twice = await run(root);
  assert.match(twice.output, /1\.2\.0 did not start; starting the version in this folder instead\.\nown browser=1 failed=1\.3\.0\n$/);
  assert.doesNotMatch(twice.output, /never asked for/);
});

test('a version that hangs before it answers is stopped and left', async () => {
  const root = folder({ server: pretended('own') });
  const starter = path.join(root, 'system', 'start.js');
  const code = fs.readFileSync(starter, 'utf8');
  fs.writeFileSync(starter, code.replace('START_TIMEOUT_MS = 60000', 'START_TIMEOUT_MS = 1000'));
  assert.notEqual(fs.readFileSync(starter, 'utf8'), code);
  install(root, '1.2.0', "process.on('SIGTERM', () => {}); for (;;);");
  choose(root, '1.2.0');
  const hanging = await run(root);
  assert.equal(hanging.code, 0);
  assert.match(hanging.output, /^Lobby240p 1\.2\.0 did not start \(no answer for 1 seconds\); .*\nown browser=1 failed=1\.2\.0\n$/);

  // Its answer may still arrive while it is being stopped: too late.
  const impatient = fs.readFileSync(starter, 'utf8');
  fs.writeFileSync(starter, impatient.replace("child.kill('SIGKILL')", "setTimeout(() => child.kill('SIGKILL'), 700)"));
  assert.notEqual(fs.readFileSync(starter, 'utf8'), impatient);
  install(root, '1.2.0', "setTimeout(() => process.send({ type: 'listening' }), 1100); setInterval(() => {}, 1000);");
  assert.match((await run(root)).output, /did not start \(no answer.*\nown browser=1 failed=1\.2\.0\n$/);
  fs.writeFileSync(starter, impatient);

  // One that answered may run as long as it likes.
  install(root, '1.2.0', "process.send({ type: 'listening' }); setTimeout(() => { console.log('still here'); process.exit(0); }, 1800);");
  assert.deepEqual(await run(root), { code: 0, output: 'still here\n' });
});

// ---------- the real server ----------

function copySystem(dir) {
  // Entry by entry: cpSync's filter gets other paths on Windows (Node 18).
  for (const name of fs.readdirSync(SYSTEM)) {
    if (['demo', 'themes', 'img', 'fonts', 'mockups'].includes(name)) continue;
    fs.cpSync(path.join(SYSTEM, name), path.join(dir, 'system', name), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'system', 'demo'));
  fs.writeFileSync(path.join(dir, 'system', 'demo', 'pool.txt'), '');
}

async function freePort() {
  const holder = http.createServer();
  holder.listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  holder.close();
  await once(holder, 'close');
  return port;
}

async function answers(url) {
  for (let tries = 0; tries < 100; tries += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch (error) { /* not listening yet */ }
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  throw new Error(`${url} did not answer`);
}

test('the real server runs from runtime/lobby240p/ with the folder\'s games and settings, and stops with start.js', { timeout: 60000 }, async () => {
  const root = folder();
  const dir = install(root, '9.9.9');
  copySystem(dir);
  write(path.join(root, 'games', 'roms', 'nes', 'Game.nes'), 'x');
  choose(root, '9.9.9');

  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'system', 'start.js')], {
    env: { ...process.env, LOBBY240P_TEST_ARCHIVE_ROOT: '', LOBBY240P_OPEN_BROWSER: '0', PORT: String(port) },
    stdio: 'ignore',
  });
  const closed = once(child, 'close');
  try {
    const base = `http://127.0.0.1:${port}`;
    const about = await answers(`${base}/api/about`);
    assert.equal(about.version, '9.9.9');
    assert.equal(about.startedFrom, 'runtime/lobby240p/9.9.9/system/');
    assert.deepEqual((await answers(`${base}/api/systems`)).map((system) => system.id), ['nes']);
    const saved = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [{ level: 'global', key: 'preview.crt', value: false }] }),
    });
    assert.equal(saved.status, 200);
    assert.ok(fs.existsSync(path.join(root, 'settings', 'lobby240p.conf')));
    assert.equal(fs.existsSync(path.join(dir, 'settings')), false);
    // The page comes from the update; its files are not served twice.
    assert.equal((await fetch(`${base}/system/index.html`)).status, 200);
    assert.equal((await fetch(`${base}/runtime/lobby240p/9.9.9/system/index.html`)).status, 404);

    // Killed without a chance to pass it on: the server stops all the same.
    child.kill('SIGKILL');
    await closed;
    let gone = false;
    for (let tries = 0; tries < 50 && !gone; tries += 1) {
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      gone = await fetch(`${base}/api/about`).then(() => false, () => true);
    }
    assert.ok(gone, 'no server stays behind');
  } finally {
    child.kill('SIGKILL');
  }
});

test('RESTART WITH and GO BACK TO: the server ends and the other version answers on the same address', { timeout: 60000 }, async () => {
  const root = folder();
  copySystem(root);
  copySystem(install(root, '1.2.0'));
  install(root, '1.0.5'); // older than the folder's own: not needed
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'system', 'start.js')], {
    env: { ...process.env, LOBBY240P_TEST_ARCHIVE_ROOT: '', LOBBY240P_OPEN_BROWSER: '0', PORT: String(port) },
    stdio: 'ignore',
  });
  const closed = once(child, 'close');
  const url = `http://127.0.0.1:${port}/api/update`;
  const another = async (processId) => {
    for (let tries = 0; tries < 100; tries += 1) {
      const status = await fetch(url).then((response) => response.json(), () => null);
      if (status && status.processId !== processId) return status;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    throw new Error('no other server answered');
  };
  const restart = (version) => fetch(`${url}/restart`, { method: 'POST', body: JSON.stringify({ version }) });
  try {
    let status = await another(null);
    assert.equal(status.version, '1.1.0');
    assert.equal(status.canRestart, true);
    assert.equal(status.ready, '1.2.0');
    assert.deepEqual(versions.installedVersions(root).map((entry) => entry.version), ['1.2.0']);
    assert.equal((await restart('1.0.5')).status, 409);

    assert.equal((await restart('1.2.0')).status, 202);
    status = await another(status.processId);
    assert.equal(status.version, '1.2.0');
    assert.equal(status.earlier, '1.1.0');

    assert.equal((await restart('1.1.0')).status, 202);
    status = await another(status.processId);
    assert.equal(status.version, '1.1.0');
    assert.equal(status.ready, '1.2.0', 'kept, to go forward again');

    // A version that cannot start: the folder's own comes back and says so.
    fs.writeFileSync(path.join(versions.versionDir(root, '1.2.0'), 'system', 'server.js'), 'throw new Error("broken");');
    assert.equal((await restart('1.2.0')).status, 202);
    status = await another(status.processId);
    assert.equal(status.version, '1.1.0');
    assert.equal(status.failed, '1.2.0');
    assert.deepEqual(versions.installedVersions(root), []);
  } finally {
    child.kill('SIGTERM');
    await closed;
  }
});

test('an occupied port ends start.js with one clear message', { timeout: 20000 }, async () => {
  const blocker = http.createServer((_req, res) => res.end('occupied'));
  blocker.listen(0, '127.0.0.1');
  await once(blocker, 'listening');
  const child = spawn(process.execPath, [path.join(SYSTEM, 'start.js')], {
    env: { ...process.env, PORT: String(blocker.address().port), LOBBY240P_OPEN_BROWSER: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const [code] = await once(child, 'close');
  await new Promise((resolve) => { blocker.close(resolve); });
  assert.equal(code, versions.EXIT_PORT_IN_USE);
  assert.equal(output.match(/already in use/g)?.length, 1, output);
});
