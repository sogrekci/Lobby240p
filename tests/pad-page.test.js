'use strict';

// The page of a phone that is a controller (js/padPage.js): where the buttons
// go, what a finger presses, and the connection.

const test = require('node:test');
const assert = require('node:assert/strict');

const Pad = require('../system/js/padPage');
const TouchPad = require('../system/js/touchPad');

const isRound = (control) => ['round', 'c', 'stick'].includes(control.kind);
function overlap(a, b) {
  if (isRound(a) && isRound(b)) return Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) < (a.w + b.w) / 2;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test('every system\'s buttons fit phones and tablets held both ways, and none is on another', () => {
  for (const [width, height] of [[844, 390], [750, 330], [667, 320], [568, 270], [390, 660], [375, 550], [320, 450], [1024, 700], [768, 950]]) {
    for (const system of TouchPad.SYSTEMS) {
      const layout = TouchPad.layoutFor(system);
      const { controls, sideways } = Pad.arrange(layout, width, height);
      assert.equal(controls.length, layout.length);
      // The player's name and the pause button.
      const top = sideways ? { kind: 'top', x: width / 2 - 108, y: 12, w: 210, h: 52 } : { kind: 'top', x: 0, y: 0, w: width, h: 64 };
      const all = [...controls, top];
      if (sideways && Pad.canSwitch(controls)) all.push({ kind: 'switch', ...Pad.switchPlace(width, sideways) });
      all.forEach((a, index) => {
        const name = `${width}×${height} ${system} ${a.text || a.kind}`;
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width + 0.5 && a.y + a.h <= height + 0.5, `${name} is on the screen`);
        for (const b of all.slice(index + 1)) assert.equal(overlap(a, b), false, `${name} on ${b.text || b.kind}`);
      });
    }
  }
});

test('the cross can be a stick, except where the system has one', () => {
  const without = TouchPad.SYSTEMS.filter((system) => !Pad.canSwitch(Pad.arrange(TouchPad.layoutFor(system), 844, 390).controls));
  assert.deepEqual(without.sort(), ['n64', 'psp']);
});

const middle = (control) => ({ x: control.x + control.w / 2, y: control.y + control.h / 2 });
function controlsOf(system) {
  const { controls } = Pad.arrange(TouchPad.layoutFor(system), 844, 390);
  return { controls, find: (name) => controls.find((control) => control.text === name || control.kind === name) };
}
const pressed = (controls, ...fingers) => [...Pad.pressedBy(controls, fingers.map((finger) => ({ held: null, ...finger })))].sort((a, b) => a[0] - b[0]);

test('fingers press buttons, slide from one to the next, and hold the cross beyond its edge', () => {
  const { controls, find } = controlsOf('snes');
  const cross = find('cross');
  assert.deepEqual(pressed(controls, middle(find('A'))), [[8, 1]]);
  assert.deepEqual(pressed(controls, middle(find('A')), middle(find('L'))), [[8, 1], [10, 1]]);
  assert.deepEqual(pressed(controls, { x: 420, y: 200 }), []);
  const at = (dx, dy) => { const { x, y } = middle(cross); return pressed(controls, { x: x + dx, y: y + dy, held: cross }).map(([input]) => input); };
  assert.deepEqual([at(0, -50), at(0, 50), at(-50, 0), at(50, 0)], [[4], [5], [6], [7]]);
  assert.deepEqual([at(50, -50), at(-50, 45)], [[4, 7], [5, 6]]);
  assert.deepEqual(at(500, 20), [7], 'far outside');
  assert.deepEqual(at(3, 3), [], 'the middle');
  assert.deepEqual(pressed(controls, { ...middle(find('A')), held: cross }), [[7, 1]], 'it does not press a button it crosses');
});

test('a stick goes as far as the finger, C buttons are the right stick', () => {
  const { controls, find } = controlsOf('n64');
  const stick = find('stick');
  const { x, y } = middle(stick);
  assert.deepEqual(pressed(controls, { x: x + stick.w, y, held: stick }), [[16, Pad.STICK_MAX]]);
  const half = pressed(controls, { x: x - stick.w / 4, y: y - stick.h / 4, held: stick });
  assert.deepEqual(half.map(([input]) => input), [17, 19]);
  for (const [, value] of half) assert.ok(Math.abs(value - Pad.STICK_MAX / 2) < 2, String(value));
  assert.deepEqual(pressed(controls, middle(find('▲'))), [[23, Pad.STICK_MAX]]);
});

// ---------- the connection ----------

function connectionOf({ code = null, key = null } = {}) {
  const lines = [];
  const timers = [];
  const store = new Map(key ? [['lobby240p.controller', key]] : []);
  const clock = { time: 1000 };
  class Line {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; lines.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; }
    open() { this.readyState = 1; this.onopen(); }
    hear(message) { this.onmessage({ data: JSON.stringify(message) }); }
  }
  const connection = Pad.createConnection({
    url: 'ws://192.168.1.20:8080/pad/socket', WebSocketImpl: Line, code, now: () => clock.time, onChange() {},
    storage: { getItem: (name) => store.get(name) ?? null, setItem: (name, value) => store.set(name, value), removeItem: (name) => store.delete(name) },
    setTimer: (run) => { timers.push(run); return run; }, clearTimer: (run) => { const at = timers.indexOf(run); if (at >= 0) timers.splice(at, 1); },
  });
  connection.connect();
  return { connection, view: connection.view, lines, timers, store, clock };
}
const YOU = { type: 'you', key: 'k1', player: 2, taken: [1], computer: [1] };

test('a scanned code joins, and a lost connection comes back to its place by itself', () => {
  const { connection, view, lines, timers, store, clock } = connectionOf({ code: '482915' });
  lines[0].open();
  assert.deepEqual(lines[0].sent, [{ type: 'join', code: '482915' }]);
  lines[0].hear(YOU);
  lines[0].hear({ type: 'game', layout: 'snes', paused: false });
  assert.deepEqual([view.state, view.player, view.game.layout], ['joined', 2, 'snes']);
  lines[0].sent = [];
  connection.press(new Map([[8, 1]]));
  connection.press(new Map([[8, 1], [0, 1]]));
  connection.press(new Map());
  assert.deepEqual(lines[0].sent, [[8, 1], [0, 1], [8, 0], [0, 0]], 'only what changed');
  lines[0].sent = [];
  for (let index = 0; index < 20; index++) { clock.time += Pad.BEAT_MS; connection.beat(); }
  assert.equal(lines[0].sent.length, 20, 'a radio in use answers soon');
  lines[0].hear({ type: 'game', layout: 'snes', paused: true });
  lines[0].sent = [];
  for (let index = 0; index < 20; index++) { clock.time += Pad.BEAT_MS; connection.beat(); }
  assert.equal(lines[0].sent.length, 1, 'less while nothing runs');

  // Nobody answers: the phone slept, or is out of reach.
  clock.time += Pad.SILENT_MS + 1;
  connection.beat();
  assert.equal(view.state, 'lost');
  timers.pop()();
  lines[1].onclose();
  assert.equal(view.state, 'lost');
  timers.pop()();
  lines[2].open();
  assert.deepEqual(lines[2].sent, [{ type: 'join', key: 'k1' }]);
  lines[2].hear(YOU);
  assert.equal(view.state, 'joined');
  assert.equal(store.get('lobby240p.controller'), 'k1', 'for a reload');
  assert.equal(timers.length, 0);
});

test('a refusal says what to do, and is not tried again by itself', () => {
  // The place is gone: the code, if there is one.
  const old = connectionOf({ code: '482915', key: 'gone' });
  old.lines[0].open();
  old.lines[0].hear({ type: 'refused', code: 'no-seat' });
  old.lines[1].open();
  assert.deepEqual(old.lines[1].sent, [{ type: 'join', code: '482915' }]);
  old.lines[1].hear({ type: 'refused', code: 'wrong-code' });
  assert.deepEqual([old.view.state, old.view.reason], ['code', 'wrong-code']);
  old.connection.useCode('111111');
  old.lines[2].open();
  assert.deepEqual(old.lines[2].sent, [{ type: 'join', code: '111111' }]);
  old.lines[2].hear(YOU);
  for (const [message, state] of [[{ type: 'closed' }, 'closed'], [{ type: 'replaced' }, 'elsewhere']]) {
    old.lines.at(-1).hear(message);
    assert.equal(old.view.state, state);
    assert.equal(old.timers.length, 0);
    old.connection.connect();
  }
  old.lines.at(-1).open();
  old.lines.at(-1).hear(YOU);
  old.connection.leave();
  assert.deepEqual(old.lines.at(-1).sent.at(-1), { type: 'leave' });
  assert.equal(old.view.state, 'left');
  assert.equal(old.store.size, 0);

  const none = connectionOf();
  assert.equal(none.view.state, 'code', 'typed by hand');
  assert.equal(none.lines.length, 0);
});
