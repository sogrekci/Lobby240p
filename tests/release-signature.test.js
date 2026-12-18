'use strict';

// Signed releases (1.1): what the application accepts, and the maintainer's
// signing tool. Every key here is made by the test.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { PUBLIC_KEYS, signRelease, verifyRelease } = require('../system/releaseSignature');
const { createStoredZip } = require('../system/zipWriter');
const { makeKey, signPackage } = require('../tools/sign-release');

const ROOT = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-sign-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

function keyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return { privateKey, publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
}

test('a signature holds for its version, its ZIP and its key only', () => {
  const { privateKey, publicKey } = keyPair();
  const hash = sha256('the package');
  const signature = signRelease(privateKey, '1.2.0', hash);
  const verify = (changes = {}, keys = [publicKey]) => verifyRelease({ version: '1.2.0', sha256: hash, signature, ...changes }, keys);

  assert.equal(verify(), true);
  assert.equal(verify({ signature: `${signature}\n` }), true, 'the file ends with a line break');
  assert.equal(verify({ version: '1.3.0' }), false, 'an older package named as a newer one');
  assert.equal(verify({ sha256: sha256('another package') }), false);
  assert.equal(verify({}, [keyPair().publicKey]), false, 'another key');
  assert.equal(verify({}, [keyPair().publicKey, publicKey]), true, 'any of the keys');
  assert.equal(verify({}, []), false, 'no key accepts nothing');
  const changed = Buffer.from(signature, 'base64');
  changed[0] ^= 1;
  for (const bad of [undefined, null, '', 'x', signature.slice(4), `${signature}${signature}`, changed.toString('base64')]) {
    assert.equal(verify({ signature: bad }), false, String(bad));
  }
  assert.throws(() => verify({ version: '1.2.0\n1.3.0' }), TypeError);
  assert.throws(() => verify({ sha256: 'x' }), TypeError);
});

test('the public keys in the code are Ed25519 keys', () => {
  assert.ok(PUBLIC_KEYS.length >= 1);
  for (const key of PUBLIC_KEYS) {
    const parsed = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
    assert.equal(parsed.asymmetricKeyType, 'ed25519');
  }
});

test('no private key is in the repository\'s code', () => {
  for (const folder of ['system', 'tools', 'tests', 'docs']) {
    for (const name of fs.readdirSync(path.join(ROOT, folder), { recursive: true })) {
      if (!/\.(js|json|md|pem|txt)$/.test(name)) continue;
      assert.notEqual(path.extname(name), '.pem', name);
      const text = fs.readFileSync(path.join(ROOT, folder, name), 'utf8');
      assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/]{20}/, name);
    }
  }
});

test('the tool makes a key its owner alone can read, once', () => {
  const keyFile = path.join(dir, 'config', 'release-key.pem');
  const publicKey = makeKey(keyFile);
  const pem = fs.readFileSync(keyFile, 'utf8');
  assert.match(publicKey, /^[A-Za-z0-9+/]+=*$/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
  assert.throws(() => makeKey(keyFile), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(keyFile, 'utf8'), pem, 'the first key stays');
});

test('the tool signs the user package of the version, and nothing else', () => {
  const keyFile = path.join(dir, 'sign', 'release-key.pem');
  const publicKeys = [makeKey(keyFile)];
  const options = { keyFile, publicKeys };
  const changelog = '# Changelog\n\n## [Unreleased]\n\n## [1.2.0] - 2027-02-01\n\n### Added\n\n- **New:** x.\n';
  const names = { 'CHANGELOG.md': changelog, 'system/start.js': '', 'system/server.js': '', 'system/index.html': '', 'start.command': '', 'start.sh': '', 'start.bat': '' };
  const pack = (name, files, prefix = 'Lobby240p-1.2.0/') => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, createStoredZip(Object.entries(files).map(([entry, text]) => ({ name: prefix + entry, data: Buffer.from(text) }))));
    return file;
  };

  const zip = pack('Lobby240p-1.2.0.zip', names);
  const signatureFile = signPackage('1.2.0', zip, options);
  assert.equal(signatureFile, `${zip}.sig`);
  const signature = fs.readFileSync(signatureFile, 'utf8');
  assert.equal(verifyRelease({ version: '1.2.0', sha256: sha256(fs.readFileSync(zip)), signature }, publicKeys), true);
  fs.rmSync(signatureFile);

  assert.throws(() => signPackage('1.2.0', zip, { keyFile, publicKeys: [keyPair().publicKey] }), /release-key\.pem is not a key that Lobby240p accepts/);
  assert.throws(() => signPackage('1.3.0', zip, options), /must be named Lobby240p-1\.3\.0\.zip/);
  assert.throws(() => signPackage('v1.2.0', zip, options), /Not a version/);
  const refused = (files, reason, prefix) => assert.throws(
    () => signPackage('1.2.0', pack('Lobby240p-1.2.0.zip', files, prefix), options), reason);
  refused({ ...names, 'CHANGELOG.md': changelog.replace('1.2.0', '1.1.0') }, /names version 1\.1\.0/);
  refused({ 'CHANGELOG.md': changelog }, /system\/start\.js is missing/);
  for (const script of ['start.command', 'start.sh', 'start.bat']) {
    const { [script]: left, ...others } = names;
    refused(others, new RegExp(`${script.replace('.', '\\.')} is missing`));
  }
  refused(names, /is not in Lobby240p-1\.2\.0\//, 'Lobby240p-1.1.0/');

  // After a change of keys both sign: a copy that knows only the old one, or
  // only the new one, accepts the release.
  const oldFile = path.join(dir, 'sign', 'release-key-old.pem');
  fs.renameSync(keyFile, oldFile);
  const both = [makeKey(keyFile), ...publicKeys];
  pack('Lobby240p-1.2.0.zip', names);
  assert.throws(() => signPackage('1.2.0', zip, { keyFile, publicKeys: [both[0]] }), /release-key-old\.pem is not a key/);
  const twice = fs.readFileSync(signPackage('1.2.0', zip, { keyFile, publicKeys: both }), 'utf8');
  assert.equal(twice.trim().split('\n').length, 2);
  for (const key of both) {
    assert.equal(verifyRelease({ version: '1.2.0', sha256: sha256(fs.readFileSync(zip)), signature: twice }, [key]), true);
    assert.equal(verifyRelease({ version: '1.3.0', sha256: sha256(fs.readFileSync(zip)), signature: twice }, [key]), false);
  }
  fs.rmSync(`${zip}.sig`);

  if (process.platform !== 'win32') {
    fs.chmodSync(keyFile, 0o644);
    pack('Lobby240p-1.2.0.zip', names);
    assert.throws(() => signPackage('1.2.0', zip, options), /Other users can read/);
  }
  assert.equal(fs.existsSync(signatureFile), false, 'nothing refused leaves a signature');
});
