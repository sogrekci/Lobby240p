'use strict';

// Phones as controllers (1.3b): one session, opened on the computer, whose
// code lets phones in. A phone presses buttons of one player and may pause;
// nothing else is open to it. Here is who plays which player and what goes to
// the page that runs the game (the host); the connections are webSocket.js's.
//
// Messages are JSON. From a phone:
//   {"type":"join","code":"482915"} or {"type":"join","key":…}  first
//   [input, value]       a button or stick: EmulatorJS's numbers
//   []                   nothing: it is still there (answered with [] once a second)
//   {"type":"player","player":3}, {"type":"pause"}, {"type":"resume"}, {"type":"leave"}
// To a phone: {"type":"you",…}, {"type":"game",…}, {"type":"refused",…}, {"type":"closed"},
// {"type":"replaced"} (by another tab of the same phone).
// From the host: {"type":"open"}, {"type":"close"}, {"type":"local","players":[1]}
// (players of the computer's own pads), {"type":"game","layout":"snes","paused":false}
// ("trying":true while paused: the phones keep their buttons, to find out whose is whose).
// To the host: {"type":"state",…}, {"type":"replaced"} (by another page), [player, input, value], {"type":"pause","player":2},
// {"type":"press","player":2} (a button while they try)…

const crypto = require('node:crypto');

const PLAYERS = [1, 2, 3, 4];
const MAX_PADS = 8; // more than play: some watch until a player is free
const MAX_LINKS = 24;
const MAX_LINKS_EACH = 4; // one address
const MAX_INPUT = 23;
const MAX_VALUE = 32767;
const JOIN_MS = 10000;
const SILENT_MS = 4000; // a phone says something at least every second
const SEAT_MS = 60000; // kept for a phone that dropped
const NO_HOST_MS = 10 * 60000;
const TRIES_EACH = 5; // wrong codes of one address in a minute
const TRIES_MS = 60000;
const TRIES_IN_ALL = 50; // then there is a new code
const BURST = 600;
const PER_SECOND = 400;
const TICK_MS = 1000;
const ANSWER_MS = 1000;
const NO_GAME = Object.freeze({ layout: null, paused: false, trying: false });
const LAYOUT_PATTERN = /^[A-Za-z0-9_]{1,24}$/;

const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

// isAllowed(): LAN access is on.
function createControllerSession({ isAllowed = () => true, now = Date.now, tickMs = TICK_MS, makeCode = newCode } = {}) {
  let code = null; // while it is open
  let wrong = 0; // tries of this code
  let host = null; // { send, close }
  let hostGoneAt = 0;
  let local = [];
  let game = NO_GAME;
  let padCount = 0;
  let pads = []; // { key, name, player, held, link, goneAt }
  const links = new Set(); // phones' connections, joined or not
  const tries = new Map(); // address → { count, until }
  let timer = null;

  const toHost = (message) => host?.send(JSON.stringify(message));
  const tell = (link, message) => link?.send(JSON.stringify(message));

  const taken = (except = null) => [...new Set([...local, ...pads.filter((pad) => pad !== except).map((pad) => pad.player)])].filter(Boolean).sort();

  // refused: "open" was asked for with LAN access off.
  function sendState(refused = false) {
    toHost({ type: 'state', open: code !== null, ...(refused && { refused }), code, pads: pads.map(({ id, name, player, link }) => ({ id, name, player, connected: link !== null })) });
  }

  const sendYou = (pad) => tell(pad.link, { type: 'you', key: pad.key, player: pad.player, taken: taken(pad), computer: local });
  const sendGame = (link) => tell(link, { type: 'game', ...game });

  function changed() {
    for (const pad of pads) sendYou(pad);
    sendState();
  }

  // No button stays down when its phone is gone, pauses or plays another player.
  function release(pad) {
    if (pad.player) for (const input of pad.held.keys()) toHost([pad.player, input, 0]);
    pad.held.clear();
  }

  // Player 1 is the computer's: taken only when a phone asks for it.
  const freePlayer = () => PLAYERS.slice(1).find((player) => !taken().includes(player)) || null;

  function seatWaiting() {
    for (const pad of pads) if (!pad.player && pad.link) pad.player = freePlayer();
  }

  function removePad(pad) {
    release(pad);
    pads = pads.filter((other) => other !== pad);
    seatWaiting();
    changed();
  }

  function open() {
    if (code === null && isAllowed()) {
      code = makeCode();
      wrong = 0;
      tries.clear();
      startTimer();
    }
    sendState(code === null);
  }

  function close() {
    for (const pad of pads) release(pad);
    pads = [];
    code = null;
    const closing = [...links];
    links.clear(); // nothing they still say counts
    for (const link of closing) {
      tell(link, { type: 'closed' });
      link.close();
    }
    sendState();
  }

  // ---------- the host ----------

  const isPlayers = (value) => Array.isArray(value) && value.every((player) => PLAYERS.includes(player));

  function hostMessage(message) {
    if (message?.type === 'open') open();
    else if (message?.type === 'close') close();
    else if (message?.type === 'local' && isPlayers(message.players)) {
      local = [...new Set(message.players)];
      seatWaiting();
      changed();
    } else if (message?.type === 'game' && (message.layout === null || (typeof message.layout === 'string' && LAYOUT_PATTERN.test(message.layout)))) {
      const next = { layout: message.layout, paused: message.paused === true, trying: message.trying === true };
      if (!next.layout || next.paused) for (const pad of pads) release(pad);
      game = next;
      for (const pad of pads) sendGame(pad.link);
    }
  }

  // The newest page is the host. Returns what its connection calls.
  function addHost(link) {
    const before = host;
    host = link;
    tell(before, { type: 'replaced' });
    before?.close();
    local = [];
    game = NO_GAME;
    for (const pad of pads) { pad.held.clear(); sendGame(pad.link); }
    changed();
    return {
      message(text) { if (host === link) hostMessage(parse(text)); },
      gone() {
        if (host !== link) return;
        host = null;
        hostGoneAt = now();
        local = [];
        game = NO_GAME;
        for (const pad of pads) { pad.held.clear(); sendGame(pad.link); }
        changed();
      },
    };
  }

  // ---------- the phones ----------

  function parse(text) {
    try { return JSON.parse(text); } catch (error) { return null; }
  }

  // Null when the code is right, else why it is refused.
  function checkCode(given, address) {
    if (code === null) return 'closed';
    const time = now();
    const own = tries.get(address);
    if (own && own.until <= time) tries.delete(address);
    else if (own && own.count >= TRIES_EACH) return 'too-many';
    if (given === code) return null;
    if (tries.size > 1000) tries.clear();
    tries.set(address, { count: (tries.get(address)?.count || 0) + 1, until: time + TRIES_MS });
    if (++wrong >= TRIES_IN_ALL) {
      code = makeCode();
      wrong = 0;
      sendState();
    }
    return 'wrong-code';
  }

  function join(link, message, { address, name }) {
    const known = typeof message.key === 'string' && code !== null ? pads.find((pad) => pad.key === message.key) : null;
    if (known) {
      const old = known.link;
      release(known);
      known.link = link;
      tell(old, { type: 'replaced' });
      old?.close();
      if (!known.player) known.player = freePlayer();
      changed();
      sendGame(link);
      return known;
    }
    if (typeof message.code !== 'string') {
      tell(link, { type: 'refused', code: code === null ? 'closed' : 'no-seat' });
      return null;
    }
    let refused = checkCode(message.code, address);
    if (!refused && pads.length >= MAX_PADS) {
      const gone = pads.filter((pad) => !pad.link).sort((a, b) => a.goneAt - b.goneAt)[0];
      if (gone) removePad(gone);
      else refused = 'full';
    }
    if (refused) {
      tell(link, { type: 'refused', code: refused });
      return null;
    }
    const pad = { id: ++padCount, key: crypto.randomBytes(16).toString('hex'), name, player: freePlayer(), held: new Map(), link, goneAt: 0 };
    pads.push(pad);
    changed();
    sendGame(link);
    return pad;
  }

  function press(pad, [input, value]) {
    if (!pad.player || !game.layout) return;
    if (game.paused) {
      if (game.trying && value) toHost({ type: 'press', player: pad.player });
      return;
    }
    if (value === 0) {
      if (!pad.held.delete(input)) return;
    } else pad.held.set(input, value);
    toHost([pad.player, input, value]);
  }

  function padMessage(pad, message) {
    if (message.type === 'player') {
      if (!PLAYERS.includes(message.player) || message.player === pad.player || taken(pad).includes(message.player)) return sendYou(pad);
      release(pad);
      pad.player = message.player;
      seatWaiting();
      return changed();
    }
    // One that waits for a place has no say in the game.
    if (message.type === 'pause' || message.type === 'resume') return pad.player ? toHost({ type: message.type, player: pad.player }) : undefined;
    if (message.type === 'leave') {
      const { link } = pad;
      pad.link = null;
      removePad(pad);
      return link.close();
    }
    return undefined;
  }

  const isInput = (message) => message.length === 2 && Number.isInteger(message[0]) && message[0] >= 0 && message[0] <= MAX_INPUT &&
    Number.isInteger(message[1]) && message[1] >= 0 && message[1] <= MAX_VALUE;

  // link: { send, close }. Returns what its connection calls, or null when
  // there are too many.
  function addPad(link, { address, name }) {
    if (links.size >= MAX_LINKS || [...links].filter((other) => other.address === address).length >= MAX_LINKS_EACH) return null;
    links.add(link);
    Object.assign(link, { address, since: now(), heardAt: now(), joined: false });
    startTimer();
    let pad = null;
    let answeredAt = 0;
    const bucket = { left: BURST, at: now() };
    return {
      message(text) {
        if (!links.has(link) || (pad && pad.link !== link)) return;
        const time = now();
        link.heardAt = time;
        bucket.left = Math.min(BURST, bucket.left + Math.max(0, time - bucket.at) / 1000 * PER_SECOND);
        bucket.at = time;
        const message = parse(text);
        if (--bucket.left < 0 || !message || typeof message !== 'object') return link.close();
        if (!pad) {
          if (message.type !== 'join') return Array.isArray(message) && !message.length ? undefined : link.close();
          pad = join(link, message, { address, name });
          link.joined = pad !== null;
          if (!pad) link.close(); // the next try is a new connection
        } else if (!Array.isArray(message)) padMessage(pad, message);
        else if (message.length) {
          if (!isInput(message)) return link.close();
          press(pad, message);
        } else if (time - answeredAt >= ANSWER_MS) {
          answeredAt = time;
          tell(link, []);
        }
        return undefined;
      },
      gone() {
        if (links.delete(link) && pad?.link === link) drop(pad);
      },
    };
  }

  function drop(pad) {
    release(pad);
    pad.link = null;
    pad.goneAt = now();
    changed();
  }

  // ---------- time ----------

  function tick() {
    const time = now();
    if (code !== null && (!isAllowed() || (!host && time - hostGoneAt > NO_HOST_MS))) close();
    for (const link of [...links]) {
      if (link.joined ? time - link.heardAt <= SILENT_MS : time - link.since <= JOIN_MS) continue;
      links.delete(link);
      link.close();
      const pad = pads.find((other) => other.link === link);
      if (pad) drop(pad);
    }
    for (const pad of pads.filter((other) => !other.link && time - other.goneAt > SEAT_MS)) removePad(pad);
    if (code === null && links.size === 0) stopTimer();
  }

  function startTimer() {
    if (timer || !tickMs) return;
    timer = setInterval(tick, tickMs);
    timer.unref?.();
  }

  function stopTimer() {
    clearInterval(timer);
    timer = null;
  }

  // Before the server ends.
  function end() {
    close();
    host?.close();
    stopTimer();
  }

  return Object.freeze({ addHost, addPad, tick, end });
}

module.exports = { createControllerSession, MAX_PADS, MAX_LINKS, MAX_LINKS_EACH, JOIN_MS, SILENT_MS, SEAT_MS, NO_HOST_MS, TRIES_EACH, TRIES_MS, TRIES_IN_ALL, BURST };
