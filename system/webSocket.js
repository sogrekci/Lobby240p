'use strict';

// The server's side of a WebSocket (RFC 6455) with Node alone (1.3b): short
// text messages between a page and this server. What it does not need it
// refuses: messages in parts, binary ones, compression, anything over
// `maxBytes`. Who may connect is decided before (server.js).

const crypto = require('node:crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const KEY_PATTERN = /^[A-Za-z0-9+/]{22}==$/;
const MAX_BYTES = 1024;
// What may wait for a page that does not read; then it is cut off.
const MAX_WAITING_BYTES = 256 * 1024;
const CLOSE_WAIT_MS = 1000;
const TEXT = 1, CLOSE = 8, PING = 9, PONG = 10;

const acceptFor = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');

function isWebSocketRequest(req) {
  return req.method === 'GET' && String(req.headers.upgrade || '').toLowerCase() === 'websocket' &&
    req.headers['sec-websocket-version'] === '13' && KEY_PATTERN.test(String(req.headers['sec-websocket-key'] || ''));
}

// A whole message from us: never masked, never in parts.
function frame(opcode, data) {
  const head = data.length < 126 ? Buffer.from([0x80 | opcode, data.length]) : Buffer.from([0x80 | opcode, 126, data.length >> 8, data.length & 0xff]);
  if (data.length > 0xffff) throw new RangeError('message too long');
  return Buffer.concat([head, data]);
}

// Answers an upgrade request. onMessage(text) and onClose() (once) may come
// as soon as this has returned. Returns { send, close }, or null when it is no
// such request (the socket is closed then).
function acceptWebSocket(req, socket, head, { onMessage, onClose, maxBytes = MAX_BYTES }) {
  if (!isWebSocketRequest(req)) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return null;
  }
  let waiting = Buffer.alloc(0);
  let open = true;

  const write = (opcode, data) => {
    if (!open) return false;
    if (socket.writableLength > MAX_WAITING_BYTES) { socket.destroy(); return false; }
    return socket.write(frame(opcode, data));
  };

  // 1000: done, 1002: not as the protocol says, 1003: not for us, 1009: too long.
  function close(code = 1000) {
    if (!open) return;
    write(CLOSE, Buffer.from([code >> 8, code & 0xff]));
    open = false;
    socket.end();
    setTimeout(() => socket.destroy(), CLOSE_WAIT_MS).unref();
  }

  function read(chunk) {
    if (!open) return;
    waiting = waiting.length ? Buffer.concat([waiting, chunk]) : chunk;
    while (open && waiting.length >= 2) {
      const opcode = waiting[0] & 0x0f;
      const whole = (waiting[0] & 0xf0) === 0x80; // the last part, no extension
      const masked = (waiting[1] & 0x80) !== 0;
      let length = waiting[1] & 0x7f;
      let start = 2;
      if (!masked) return close(1002);
      if (!whole || ![TEXT, CLOSE, PING, PONG].includes(opcode)) return close(1003);
      if (length > 125 && opcode !== TEXT) return close(1002);
      if (length === 127) return close(1009);
      if (length === 126) {
        if (waiting.length < 4) return undefined;
        length = waiting.readUInt16BE(2);
        start = 4;
      }
      if (length > maxBytes) return close(1009);
      if (waiting.length < start + 4 + length) return undefined;
      const mask = waiting.subarray(start, start + 4);
      const data = Buffer.from(waiting.subarray(start + 4, start + 4 + length));
      for (let index = 0; index < length; index++) data[index] ^= mask[index & 3];
      waiting = waiting.subarray(start + 4 + length);
      if (opcode === TEXT) onMessage(data.toString('utf8'));
      else if (opcode === PING) write(PONG, data);
      else if (opcode === CLOSE) return close(1000);
    }
    return undefined;
  }

  socket.setNoDelay?.(true);
  socket.setTimeout?.(0);
  socket.setKeepAlive?.(true, 30000);
  socket.on('error', () => socket.destroy());
  socket.once('close', () => { open = false; onClose(); });
  socket.on('end', () => { open = false; socket.end(); });
  socket.on('data', read);
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptFor(req.headers['sec-websocket-key'])}\r\n\r\n`);
  if (head?.length) setImmediate(() => read(head));
  return Object.freeze({
    send: (text) => write(TEXT, Buffer.from(text, 'utf8')),
    close,
  });
}

module.exports = { acceptWebSocket, isWebSocketRequest, MAX_BYTES, MAX_WAITING_BYTES };
