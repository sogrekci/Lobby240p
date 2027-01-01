'use strict';

// The certificate of the listener on the home network (system/certificate.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const { certificateFor, makeCertificate, CERTIFICATES_FILE, VALID_DAYS, RENEW_DAYS, MAX_CERTIFICATES } = require('../system/certificate');
const { createDataStore } = require('../system/dataStore');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 2, 12);
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-certificate-')));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

test('it names the address, is signed by its own key and ends before Apple\'s limit', () => {
  for (const address of ['192.168.1.20', '10.0.0.255', '172.16.200.1']) {
    const { key, cert } = makeCertificate(address, { now: NOW });
    const parsed = new crypto.X509Certificate(cert);
    assert.equal(parsed.subjectAltName, `IP Address:${address}`);
    assert.equal(parsed.checkIP(address), address);
    assert.equal(parsed.checkIP('192.168.1.82'), undefined);
    assert.equal(parsed.subject, `CN=Lobby240p at ${address}`);
    assert.equal(parsed.issuer, parsed.subject);
    assert.ok(parsed.verify(parsed.publicKey));
    assert.ok(parsed.checkPrivateKey(crypto.createPrivateKey(key)));
    assert.equal(parsed.ca, false);
    assert.deepEqual([...parsed.keyUsage], ['1.3.6.1.5.5.7.3.1'], 'a web server only');
    assert.equal(Date.parse(parsed.validFrom), NOW - DAY);
    assert.equal(Date.parse(parsed.validTo), NOW + VALID_DAYS * DAY);
  }
  assert.ok(VALID_DAYS + 1 <= 825);
  const late = Date.UTC(2049, 11, 1); // the year is written in another form from 2050 on
  assert.equal(Date.parse(new crypto.X509Certificate(makeCertificate('10.0.0.1', { now: late }).cert).validTo), late + VALID_DAYS * DAY);
  for (const wrong of ['localhost', '::1', '300.1.1.1', '', undefined]) assert.throws(() => makeCertificate(wrong));
});

test('a client that trusts exactly this certificate takes it for its address', async () => {
  const { key, cert } = makeCertificate('127.0.0.1');
  const server = https.createServer({ key, cert }, (req, res) => res.end('hello'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const status = await new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port: server.address().port, ca: cert, agent: false }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(status, 200);
  await new Promise((resolve) => server.close(resolve));
});

test('the same one is used until it is nearly over; one for each address', () => {
  const dataStore = createDataStore(ROOT);
  const ask = (address, now = NOW) => certificateFor(address, { dataStore, now });
  const home = ask('192.168.1.20');
  assert.deepEqual(ask('192.168.1.20'), home);
  const office = ask('10.0.0.5');
  assert.notEqual(office.cert, home.cert);
  assert.deepEqual(ask('192.168.1.20'), home, 'back at home');
  assert.deepEqual(ask('192.168.1.20', NOW + (VALID_DAYS - RENEW_DAYS - 1) * DAY), home);
  assert.notEqual(ask('192.168.1.20', NOW + (VALID_DAYS - RENEW_DAYS + 1) * DAY).cert, home.cert);
  assert.deepEqual(ask('10.0.0.5'), office);

  const file = path.join(ROOT, 'settings', CERTIFICATES_FILE);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'the key is nobody else\'s to read');
  for (let last = 1; last <= MAX_CERTIFICATES + 3; last++) ask(`10.0.1.${last}`);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).certificates.length, MAX_CERTIFICATES);
});

test('a damaged file is replaced, and one that cannot be written stops nothing', () => {
  const dataStore = createDataStore(ROOT);
  const file = path.join(ROOT, 'settings', CERTIFICATES_FILE);
  const quiet = [console.warn, console.error];
  console.warn = console.error = () => {};
  try {
    for (const text of ['{', 'null', '{"version":1,"certificates":[null,{"address":"10.0.0.5","key":"x","cert":"y"}]}', '{"version":9,"certificates":[]}']) {
      fs.writeFileSync(file, text);
      const made = certificateFor('10.0.0.5', { dataStore });
      assert.match(made.cert, /^-----BEGIN CERTIFICATE-----/);
      assert.deepEqual(certificateFor('10.0.0.5', { dataStore }), made, text);
    }
    const readOnly = { readFile: () => null, writeFile() { throw new Error('read-only'); } };
    assert.match(certificateFor('10.0.0.5', { dataStore: readOnly }).key, /PRIVATE KEY/);
  } finally {
    [console.warn, console.error] = quiet;
  }
});
