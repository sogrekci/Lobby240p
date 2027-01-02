'use strict';

// LAN access (1.3, setting server.lan; docs/security.md): a second listener
// beside the one on 127.0.0.1, on this computer's address in the home network
// and on no other (never 0.0.0.0, which would include a VPN). It follows the
// address when the router gives another one, and is gone at once when it is
// switched off. What a request from there may do is not decided here.
//
// It speaks HTTPS, with a certificate of our own (certificate.js): a browser
// runs games at full speed only on a secure page (docs/security.md). The same
// port also answers plain HTTP, for the page that says which warning comes.

const dgram = require('node:dgram');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');

const CHECK_MS = 10000;
const MAX_CONNECTIONS = 256;
// A browser opens about six at once to one server; so one device alone cannot
// take them all.
const MAX_CONNECTIONS_EACH = 48;
const HEADERS_TIMEOUT_MS = 10000;
const TLS_HANDSHAKE = 0x16; // the first byte of every HTTPS connection
// VPNs, virtual machines and containers: networks, but not the home's.
const VIRTUAL_INTERFACE = /^(?:utun|tun|tap|ppp|ipsec|wg|docker|br-|bridge|veth|virbr|vmnet|vboxnet|awdl|llw|zt|tailscale)|virtual|vmware|vethernet|hyper-v|wsl|vpn|tailscale|zerotier|wireguard/i;

// 0 for an address that is no private one, else how likely a home network's.
function homeRank(address) {
  const [a, b] = String(address).split('.').map(Number);
  if (a === 192 && b === 168) return 3;
  if (a === 10) return 2;
  if (a === 172 && b >= 16 && b <= 31) return 1;
  return 0;
}

// This computer's private IPv4 addresses, the likeliest first.
function homeAddresses(interfaces) {
  return Object.entries(interfaces || {})
    .filter(([name]) => !VIRTUAL_INTERFACE.test(name))
    .flatMap(([, entries]) => entries || [])
    .filter((entry) => (entry.family === 'IPv4' || entry.family === 4) && !entry.internal && homeRank(entry.address) > 0)
    .map((entry) => entry.address)
    .sort((a, b) => homeRank(b) - homeRank(a));
}

// The address the system would reach other networks from, or null. Connecting
// a UDP socket only looks up the route: nothing is sent (192.0.2.1 is an
// address for examples, nobody's).
function routeAddress() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const done = (address) => {
      try { socket.close(); } catch (error) { /* closed already */ }
      resolve(address);
    };
    socket.once('error', () => done(null));
    try {
      socket.connect(9, '192.0.2.1', () => {
        try { done(socket.address().address); } catch (error) { done(null); }
      });
    } catch (error) {
      done(null);
    }
  });
}

async function findHomeAddress({ networkInterfaces = os.networkInterfaces, route = routeAddress } = {}) {
  const addresses = homeAddresses(networkInterfaces());
  if (addresses.length < 2) return addresses[0] || null;
  const used = await route();
  return addresses.includes(used) ? used : addresses[0];
}

// An HTTPS server that hands connections in plain HTTP to onPlain. What a
// connection is, its first byte tells; one that says nothing is closed.
// onPlainUpgrade(req, socket, head): a WebSocket in plain HTTP; true when it
// is taken, and the connection stays.
function createServerForBoth({ key, cert }, onSecure, onPlain, onPlainUpgrade) {
  const secure = https.createServer({ key, cert, headersTimeout: HEADERS_TIMEOUT_MS, handshakeTimeout: HEADERS_TIMEOUT_MS }, onSecure);
  const plain = http.createServer((req, res) => {
    res.setHeader('Connection', 'close');
    onPlain(req, res);
  });
  const silences = new WeakMap(); // connection → the timer that ends it
  plain.on('upgrade', (req, socket, head) => {
    if (onPlainUpgrade(req, socket, head) === true) clearTimeout(silences.get(socket));
    else socket.destroySoon();
  });
  const sockets = new Set();
  const counts = new Map(); // address → its connections
  const [startTls] = secure.listeners('connection');
  secure.removeListener('connection', startTls);
  secure.on('connection', (socket) => {
    const from = socket.remoteAddress;
    const count = (counts.get(from) || 0) + 1;
    if (count > MAX_CONNECTIONS_EACH) return socket.destroy();
    counts.set(from, count);
    sockets.add(socket);
    const silent = setTimeout(() => socket.destroy(), HEADERS_TIMEOUT_MS);
    silences.set(socket, silent);
    socket.once('close', () => {
      sockets.delete(socket);
      clearTimeout(silent);
      if (counts.get(from) > 1) counts.set(from, counts.get(from) - 1);
      else counts.delete(from);
    });
    socket.on('error', () => socket.destroy());
    return socket.once('data', (first) => {
      socket.pause();
      socket.unshift(first);
      if (first[0] === TLS_HANDSHAKE) {
        clearTimeout(silent); // from here on the HTTPS server has its own limits
        startTls.call(secure, socket); // reads on by itself
      } else {
        plain.emit('connection', socket); // one short answer, in the same time
        socket.resume();
      }
    });
  });
  secure.cutConnections = () => { for (const socket of sockets) socket.destroy(); };
  return secure;
}

// onRequest(req, res, isOwnHost): isOwnHost(req) says that the request names
// exactly the address and port it came to. onPlainRequest: the same for one
// in plain HTTP; onPlainUpgrade(req, socket, head, isOwnHost) for a WebSocket
// there. certificateFor(address) gives { key, cert }.
function createLanListener({ port, onRequest, onPlainRequest, onPlainUpgrade = () => false, certificateFor, findAddress = findHomeAddress, checkMs = CHECK_MS, log = console.log }) {
  let enabled = false;
  let server = null;
  let address = null; // of server
  let url = null; // once it listens
  let error = null; // 'no-network', 'port-in-use' or 'failed'
  let timer = null;
  let checking = null;

  // finish: requests under way may end (a save being written).
  function close({ finish = false } = {}) {
    const old = server;
    server = null;
    address = null;
    url = null;
    if (!old) return Promise.resolve();
    return new Promise((resolve) => {
      old.close(() => resolve());
      if (finish) old.closeIdleConnections?.();
      else old.cutConnections();
    });
  }

  function open(newAddress) {
    return new Promise((resolve) => {
      let ownPort = null;
      // (A browser leaves the protocol's usual port out of the Host.)
      const isOwnHost = (usualPort) => (request) => String(request.headers.host || '') === (ownPort === usualPort ? newAddress : `${newAddress}:${ownPort}`);
      const next = createServerForBoth(
        certificateFor(newAddress),
        (req, res) => onRequest(req, res, isOwnHost(443)),
        (req, res) => onPlainRequest(req, res, isOwnHost(80)),
        (req, socket, head) => onPlainUpgrade(req, socket, head, isOwnHost(80)),
      );
      next.maxConnections = MAX_CONNECTIONS;
      server = next;
      address = newAddress;
      next.on('error', (failure) => {
        if (server === next) {
          const code = failure.code === 'EADDRINUSE' ? 'port-in-use' : failure.code === 'EADDRNOTAVAIL' ? 'no-network' : 'failed';
          if (code !== error) console.error(`Lobby240p cannot be reached from the home network: ${failure.message}`);
          error = code;
          close();
        }
        resolve();
      });
      next.once('close', resolve); // closed before it listened
      next.listen(port, newAddress, () => {
        ownPort = next.address()?.port;
        if (server === next) {
          error = null;
          url = `https://${newAddress}:${ownPort}/`;
          log(`On the home network: ${url}`);
        }
        resolve();
      });
    });
  }

  async function look() {
    let found = null;
    try { found = await findAddress(); } catch (failure) { found = null; }
    if (!enabled || (server && found === address)) return;
    await close();
    if (!enabled) return;
    if (found) await open(found);
    else error = 'no-network';
    // Switched off while it was being opened.
    if (!enabled) await close();
  }

  // One at a time; resolves when the listener is as it should be.
  function check() {
    if (!checking) checking = look().finally(() => { checking = null; });
    return checking;
  }

  async function set(value, options) {
    if (value === true && !enabled) {
      enabled = true;
      error = null;
      timer = setInterval(check, checkMs);
      timer.unref?.();
      await checking; // one from before it was switched off
      return check();
    }
    if (value !== true && enabled) {
      enabled = false;
      error = null;
      clearInterval(timer);
      timer = null;
      return close(options);
    }
    return checking || undefined;
  }

  // Before the server ends: resolves when what was under way is done.
  const finish = () => set(false, { finish: true });

  const status = () => ({ enabled, url, error: enabled ? error : null });

  return Object.freeze({ set, finish, check, status });
}

module.exports = { createLanListener, findHomeAddress, homeAddresses, CHECK_MS, MAX_CONNECTIONS_EACH };
