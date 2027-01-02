'use strict';

// The touch buttons of the player page (js/touchPad.js, css/touchPad.css).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const TouchPad = require('../system/js/touchPad');
const Definitions = require('../system/js/systemDefinitions');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'system', 'css', 'touchPad.css'), 'utf8');

// The sizes of css/touchPad.css, in --u.
function boxOf(entry) {
  if (entry.type === 'zone') return { side: 'left', x: 18, y: 4, width: 120, height: 120 };
  const size = entry.id === 'cross' ? [140, 140]
    : entry.id === 'small_cross' ? [96, 96]
      : entry.id.startsWith('round_') ? [58, 58]
        : entry.id.startsWith('c_') ? [44, 44]
          : entry.id.startsWith('bar_') ? [62, 34] : null;
  if (!size) return null;
  const number = (value) => Number(/^calc\((-?\d+) \* var\(--u\)\)$/.exec(value)[1]);
  return { side: entry.location, x: number(entry[entry.location]), y: -number(entry.top) - size[1], width: size[0], height: size[1], round: size[0] === size[1] && size[0] < 90 };
}

function overlap(a, b) {
  if (a.round && b.round) {
    return Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2;
  }
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test('every core has touch buttons EmulatorJS accepts, each input once', () => {
  for (const core of [...Definitions.EMULATORJS_CORE_IDS, 'snes9x', 'mupen64plus_next', 'something-new']) {
    const layout = TouchPad.layoutFor(core);
    const inputs = [];
    for (const entry of layout) {
      // What EmulatorJS 4.2.3 asks of each entry; else it takes its own layout.
      assert.ok(entry.location && entry.type && entry.id, `${core}: ${JSON.stringify(entry)}`);
      if (entry.type === 'button') {
        assert.equal(typeof entry.input_value, 'number', `${core}: ${entry.text}`);
        assert.ok(entry.text, `${core}: a button without a name`);
        inputs.push(entry.input_value);
      } else {
        assert.equal(entry.inputValues.length, 4);
        inputs.push(...entry.inputValues);
      }
      assert.doesNotMatch(entry.id, /\s/, 'the id becomes a class');
    }
    assert.equal(new Set(inputs).size, inputs.length, `${core}: an input twice`);
    for (const direction of [4, 5, 6, 7]) assert.ok(inputs.includes(direction), `${core}: no D-pad`);
  }
});

test('no two touch buttons overlap, and the two sides fit a narrow phone', () => {
  for (const core of TouchPad.SYSTEMS) {
    const layout = TouchPad.layoutFor(core);
    const boxes = layout.map((entry) => ({ name: entry.text || entry.id, ...boxOf(entry) })).filter((box) => box.side);
    boxes.forEach((a, index) => boxes.slice(index + 1).forEach((b) => {
      if (a.side === b.side) assert.ok(!overlap(a, b), `${core}: ${a.name} on ${b.name}`);
    }));
    const reach = (side) => Math.max(...boxes.filter((box) => box.side === side).map((box) => box.x + box.width));
    assert.ok(reach('left') + reach('right') <= 376, `${core}: ${reach('left')} + ${reach('right')}`);
    assert.ok(TouchPad.heightOf(layout) <= 280, `${core} is ${TouchPad.heightOf(layout)} high`);
  }
});

test('the PlayStation and arcade games have the buttons EmulatorJS\'s own layout lacks', () => {
  const texts = (core) => TouchPad.layoutFor(core).filter((entry) => entry.type === 'button').map((entry) => [entry.text, entry.input_value]);
  const psx = Object.fromEntries(texts('psx'));
  assert.deepEqual(psx, { '✕': 0, '○': 8, '□': 1, '△': 9, L1: 10, R1: 11, L2: 12, R2: 13, SELECT: 2, START: 3 });
  const arcade = Object.fromEntries(texts('arcade'));
  assert.deepEqual(arcade, { 1: 0, 2: 8, 3: 1, 4: 9, 5: 11, 6: 10, COIN: 2, START: 3 });
  assert.deepEqual(TouchPad.layoutFor('fbneo'), TouchPad.layoutFor('arcade'), 'a core chosen by name');
  assert.deepEqual(TouchPad.layoutFor('constructor'), TouchPad.layoutFor('snes'), 'anything else gets every button');
  assert.deepEqual(['fbneo', 'nes', 'mupen64plus_next', 'constructor'].map(TouchPad.nameFor), ['arcade', 'nes', 'n64', 'snes']);
});

test('the small buttons the layouts name have their places in the stylesheet, held both ways', () => {
  for (const core of TouchPad.SYSTEMS) {
    for (const { id } of TouchPad.layoutFor(core).filter((entry) => entry.id.startsWith('small_') && entry.type === 'button')) {
      assert.equal(CSS.split(`#game .b_${id}`).length - 1, 2, id);
    }
  }
});

function createPage({ coarse = false, pads = [], layout = null } = {}) {
  const listeners = {};
  const classes = new Set();
  const styles = {};
  const frames = [];
  const sent = [];
  const win = {
    navigator: { getGamepads: () => pads },
    matchMedia: () => ({ matches: coarse }),
    addEventListener: (type, listener) => { listeners[type] = listener; },
    dispatchEvent: (event) => sent.push(event.type),
    requestAnimationFrame: (callback) => frames.push(callback),
    Event,
  };
  const doc = { body: {
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    style: { setProperty: (name, value) => { styles[name] = value; } },
  } };
  const changes = [];
  const pad = TouchPad.install({ win, doc, layout, onChange: (on) => changes.push(on) });
  return { pad, pads, listeners, classes, styles, frames, sent, changes };
}

test('a touch shows the buttons, a key or a gamepad button hides them', () => {
  const page = createPage({ layout: TouchPad.layoutFor('nes') });
  assert.equal(page.pad.isOn(), false, 'a mouse and a keyboard');
  assert.equal(page.styles['--pad-height'], '164');
  page.listeners.touchstart();
  page.listeners.touchstart();
  assert.deepEqual([page.changes, [...page.classes], page.sent], [[true], ['touch'], ['resize']], 'once');
  page.pad.gameStarted();
  assert.deepEqual([...page.classes], ['touch', 'playing']);
  page.listeners.keydown();
  assert.deepEqual([page.changes, [...page.classes]], [[true, false], ['playing']]);

  page.listeners.touchstart();
  page.pads.push(null, { buttons: [{ pressed: false }] });
  page.frames.pop()();
  assert.equal(page.pad.isOn(), true, 'a pad that lies there');
  page.pads[1].buttons[0].pressed = true;
  page.frames.pop()();
  assert.equal(page.pad.isOn(), false);
});

test('a phone or tablet has the buttons from the start, unless a gamepad is there', () => {
  assert.deepEqual(createPage({ coarse: true }).changes, [true]);
  assert.deepEqual(createPage({ coarse: true, pads: [{ buttons: [] }] }).changes, []);
});
