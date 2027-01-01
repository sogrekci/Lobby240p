'use strict';

// The certificate of the listener on the home network (1.3, lanListener.js;
// docs/security.md). Nobody vouches for an address in a home network, so
// Lobby240p signs one itself and each device's browser warns once. Node makes
// keys and signatures but no certificates: the few lines of DER (the binary
// form of X.509) are written here.

const crypto = require('node:crypto');
const net = require('node:net');

const CERTIFICATES_FILE = 'certificates.json';
const CERTIFICATES_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
// Apple's browsers take no certificate that is good for more than 825 days.
const VALID_DAYS = 800;
const RENEW_DAYS = 30;
// One for each address: a laptop that is back at home is not a stranger there.
const MAX_CERTIFICATES = 10;

// ---------- DER ----------

function der(tag, ...parts) {
  const content = Buffer.concat(parts);
  if (content.length < 0x80) return Buffer.concat([Buffer.from([tag, content.length]), content]);
  const length = [];
  for (let rest = content.length; rest > 0; rest >>>= 8) length.unshift(rest & 0xff);
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length, ...length]), content]);
}

const sequence = (...parts) => der(0x30, ...parts);
const octets = (content) => der(0x04, content);
const TRUE = Buffer.from([0x01, 0x01, 0xff]);

function oid(text) {
  const [first, second, ...rest] = text.split('.').map(Number);
  const bytes = [first * 40 + second];
  for (const number of rest) {
    const groups = [number & 0x7f];
    for (let left = number >>> 7; left > 0; left >>>= 7) groups.unshift(0x80 | (left & 0x7f));
    bytes.push(...groups);
  }
  return der(0x06, Buffer.from(bytes));
}

// Two digits for the year until 2049, four from then on.
function time(ms) {
  const digits = `${new Date(ms).toISOString().slice(0, 19).replace(/[-:T]/g, '')}Z`;
  return Number(digits.slice(0, 4)) < 2050 ? der(0x17, Buffer.from(digits.slice(2))) : der(0x18, Buffer.from(digits));
}

const name = (text) => sequence(der(0x31, sequence(oid('2.5.4.3'), der(0x0c, Buffer.from(text)))));
const extension = (id, critical, content) => sequence(oid(id), ...(critical ? [TRUE] : []), octets(content));

// { key, cert } in PEM for an IPv4 address, good from a day ago (a device's
// clock may be behind).
function makeCertificate(address, { now = Date.now() } = {}) {
  if (net.isIPv4(address) !== true) throw new Error(`no IPv4 address: ${address}`);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signedWith = sequence(oid('1.2.840.10045.4.3.2')); // ECDSA with SHA-256
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, and no leading zeros
  const who = name(`Lobby240p at ${address}`);
  const content = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial),
    signedWith,
    who,
    sequence(time(now - DAY_MS), time(now + VALID_DAYS * DAY_MS)),
    who,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(
      extension('2.5.29.19', true, sequence()), // signs no other certificate
      extension('2.5.29.15', true, der(0x03, Buffer.from([7, 0x80]))), // signatures only
      extension('2.5.29.37', false, sequence(oid('1.3.6.1.5.5.7.3.1'))), // a web server
      extension('2.5.29.17', false, sequence(der(0x87, Buffer.from(address.split('.').map(Number))))),
    )),
  );
  const signature = crypto.sign('sha256', content, privateKey);
  const whole = sequence(content, signedWith, der(0x03, Buffer.from([0]), signature));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`,
  };
}

// ---------- settings/certificates.json ----------

// Whether a kept one still serves its address.
function isGood({ address, key, cert } = {}, now) {
  try {
    const parsed = new crypto.X509Certificate(cert);
    return parsed.checkIP(address) === address && parsed.checkPrivateKey(crypto.createPrivateKey(key))
      && Date.parse(parsed.validFrom) <= now && Date.parse(parsed.validTo) > now + RENEW_DAYS * DAY_MS;
  } catch (error) {
    return false;
  }
}

// The certificate for an address: the kept one (a new one means a new warning
// on every device), else a new one. A file that cannot be read is replaced, as
// nothing in it is the user's.
function certificateFor(address, { dataStore, now = Date.now() }) {
  let kept = [];
  try {
    const doc = JSON.parse(dataStore.readFile('settings', CERTIFICATES_FILE)?.toString('utf8') || '{}');
    if (doc?.version === CERTIFICATES_VERSION && Array.isArray(doc.certificates)) kept = doc.certificates.filter((entry) => entry && typeof entry === 'object');
  } catch (error) {
    console.warn('The kept certificates cannot be read; a new one is made:', error.message);
  }
  const found = kept.find((entry) => entry.address === address && isGood(entry, now));
  if (found) return { key: found.key, cert: found.cert };
  const made = makeCertificate(address, { now });
  const certificates = [{ address, ...made }, ...kept.filter((entry) => entry.address !== address)].slice(0, MAX_CERTIFICATES);
  try {
    dataStore.writeFile('settings', CERTIFICATES_FILE, `${JSON.stringify({ version: CERTIFICATES_VERSION, certificates }, null, 2)}\n`, { secret: true });
  } catch (error) {
    console.error('The certificate could not be kept; devices will warn again after a restart:', error.message);
  }
  return made;
}

module.exports = { certificateFor, makeCertificate, CERTIFICATES_FILE, VALID_DAYS, RENEW_DAYS, MAX_CERTIFICATES };
