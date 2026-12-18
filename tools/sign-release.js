#!/usr/bin/env node
'use strict';

// Maintainer tool: signs a release's user package, so that Lobby240p's
// one-click update accepts it (system/releaseSignature.js,
// docs/maintenance.md).
//
//   node tools/sign-release.js 1.2.0 ../Lobby240p-1.2.0.zip
//       writes ../Lobby240p-1.2.0.zip.sig
//   node tools/sign-release.js --new-key
//       makes the key pair once and prints the public key
//
// The private key is ~/.config/lobby240p/release-key.pem, readable by its
// owner only. It is never printed and never belongs in a repository. An
// existing key is never overwritten. After a change of keys the one before is
// release-key-old.pem beside it, and signs too. Zero dependencies, no network.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PUBLIC_KEYS, signRelease, verifyRelease } = require('../system/releaseSignature');
const { isVersion } = require('../system/versions');
const { START_SCRIPTS, packageName, packageFiles } = require('../system/releasePackage');

const KEY_FILE = path.join(os.homedir(), '.config', 'lobby240p', 'release-key.pem');

function publicKeyText(privateKey) {
  return crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
}

// Makes a key pair, writes the private key and returns the public one.
function makeKey(keyFile = KEY_FILE) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  // 'wx': fails when there is a key already.
  fs.writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 });
  return publicKeyText(privateKey);
}

const oldKeyFile = (keyFile) => path.join(path.dirname(keyFile), 'release-key-old.pem');

function readKey(keyFile) {
  if (process.platform !== 'win32' && (fs.statSync(keyFile).mode & 0o077) !== 0) {
    throw new Error(`Other users can read the private key: chmod 600 ${keyFile}`);
  }
  return crypto.createPrivateKey(fs.readFileSync(keyFile));
}

// Signs the package with the key, and with the one before it if there is
// one, checks each signature as the application will, and writes them beside
// the ZIP. Returns the .sig file's path.
function signPackage(version, zipFile, { keyFile = KEY_FILE, publicKeys = PUBLIC_KEYS } = {}) {
  if (!isVersion(version)) throw new Error(`Not a version: ${version}`);
  if (path.basename(zipFile) !== packageName(version)) throw new Error(`The file must be named ${packageName(version)}`);
  try {
    const files = packageFiles(version, zipFile);
    const missing = START_SCRIPTS.find((name) => !files.some((file) => file.path === name));
    if (missing) throw new Error(`${missing} is missing`);
  } catch (error) {
    throw new Error(`Not the package of ${version}: ${error.message}`);
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zipFile)).digest('hex');
  const signatures = [keyFile, oldKeyFile(keyFile)].filter((file) => file === keyFile || fs.existsSync(file)).map((file) => {
    const signature = signRelease(readKey(file), version, sha256);
    if (!verifyRelease({ version, sha256, signature }, publicKeys)) {
      throw new Error(`${path.basename(file)} is not a key that Lobby240p accepts (PUBLIC_KEYS in system/releaseSignature.js)`);
    }
    return signature;
  });
  const signatureFile = `${zipFile}.sig`;
  fs.writeFileSync(signatureFile, `${signatures.join('\n')}\n`);
  return signatureFile;
}

function main(args) {
  if (args.length === 1 && args[0] === '--new-key') {
    const publicKey = makeKey();
    console.log(`Private key written to ${KEY_FILE}`);
    console.log('Keep a copy of that file in a password manager.');
    console.log(`Public key, for PUBLIC_KEYS in system/releaseSignature.js:\n${publicKey}`);
  } else if (args.length === 2) {
    console.log(`Signed: ${signPackage(args[0], args[1])}`);
  } else {
    console.error('Usage: node tools/sign-release.js X.Y.Z <Lobby240p-X.Y.Z.zip>\n       node tools/sign-release.js --new-key');
    process.exitCode = 1;
  }
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.code === 'EEXIST' ? `There is a key already: ${KEY_FILE}` : error.message);
    process.exitCode = 1;
  }
}

module.exports = { makeKey, signPackage };
