'use strict';

// The signature of a Lobby240p release (1.1, one-click updates). A release's
// ZIP comes with Lobby240p-X.Y.Z.zip.sig, made by tools/sign-release.js with
// the maintainer's private key, which is in no repository. Only a package
// signed with it is installed: whoever could change the files on GitHub
// could still not make one.
//
// The signature (Ed25519, base64) is over the version and the ZIP's SHA-256,
// not the ZIP alone, so an older signed package cannot pass as a newer one.
// Versions already installed check with this code: what is signed, and the
// file's form, must stay as they are. The file may hold several signatures,
// one on a line: after a change of keys a release is signed with the old one
// too, for copies that know only that.

const crypto = require('crypto');

// Base64 of the public keys (SPKI, DER). For a new one see
// docs/maintenance.md.
const PUBLIC_KEYS = Object.freeze([
  'MCowBQYDK2VwAyEAcEpYkBF71wrFmfgtsYnuxxtarcmuf2OO+7dLzM5BCH4=',
]);

const SIGNATURE_PATTERN = /^[A-Za-z0-9+/]{86}==$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function signedMessage(version, sha256) {
  if (!VERSION_PATTERN.test(version) || !SHA256_PATTERN.test(sha256)) {
    throw new TypeError('A release is signed by its version and SHA-256');
  }
  return Buffer.from(`Lobby240p release\n${version}\n${sha256}\n`, 'utf8');
}

function signRelease(privateKey, version, sha256) {
  return crypto.sign(null, signedMessage(version, sha256), privateKey).toString('base64');
}

// True only when one of the lines is a signature of exactly this version and
// ZIP by one of the keys. Lines of another form are passed over.
function verifyRelease({ version, sha256, signature }, publicKeys = PUBLIC_KEYS) {
  const message = signedMessage(version, sha256);
  const signatures = String(signature ?? '').split(/\r?\n/).map((line) => line.trim())
    .filter((line) => SIGNATURE_PATTERN.test(line));
  return signatures.some((text) => publicKeys.some((key) => crypto.verify(
    null,
    message,
    { key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' },
    Buffer.from(text, 'base64'),
  )));
}

module.exports = { PUBLIC_KEYS, signRelease, verifyRelease };
