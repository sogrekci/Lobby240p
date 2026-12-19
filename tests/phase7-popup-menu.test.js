'use strict';

// The popup player's pause menu (popupMenu.js, Phase 7.9c).
const test = require('node:test');
const assert = require('node:assert/strict');
const PopupMenu = require('../system/js/popupMenu');

function fakeElement() {
  const classes = new Set();
  const listeners = {};
  return {
    hidden: false,
    textContent: '',
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    click() { for (const listener of listeners.click || []) listener({}); },
  };
}

// saves: { state: true|false, fail: true|false } or null (no adapter).
// fullscreenApi: the page can go fullscreen; allowFullscreen() says whether
// the browser grants a request now (a click or key came first).
function harness({ autosave = false, saves = { state: true }, fullscreen = false, fullscreenApi = false, allowFullscreen = () => true } = {}) {
  const elements = new Map(['popup-menu', 'popup-menu-text', 'popup-menu-resume', 'popup-menu-save', 'popup-menu-exit',
    'popup-menu-fullscreen', 'popup-menu-resume-help', 'popup-hint', 'popup-menu-button']
    .map((id) => [id, fakeElement()]));
  elements.get('popup-menu-fullscreen').hidden = true;
  const listeners = {};
  const timers = [];
  const calls = [];
  const win = {
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    setTimeout(callback, ms) { timers.push({ callback, ms }); return timers.length; },
    clearTimeout(id) { if (timers[id - 1]) timers[id - 1].cleared = true; },
  };
  const adapter = {
    capabilities: () => ({ state: !!saves?.state, pause: true }),
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    isGameClosed: () => saves?.closes === true && calls.includes('store'),
    ...(saves?.taken ? { holdRedraws: () => calls.push('hold'), allowRedraws: () => calls.push('draw') } : {}),
  };
  const api = saves ? {
    adapter,
    saveState: async (kind, state, onTaken) => {
      calls.push(`save:${kind}`);
      if (saves.taken) {
        onTaken();
        calls.push('to disk');
      }
      if (saves.fail) throw new Error('disk full');
    },
    isOverlayOpen: () => saves.listOpen === true,
    leaveGame: () => (saves.stores ? (calls.push('store'), Promise.resolve(saves.stores === 'ok')) : null),
  } : null;
  const docListeners = {};
  const clock = { now: 1000 };
  const doc = {
    getElementById: (id) => elements.get(id) || null,
    addEventListener(type, listener) { (docListeners[type] ||= []).push(listener); },
    fullscreenElement: null,
  };
  const fullscreenRequests = [];
  const changeFullscreen = (element) => {
    doc.fullscreenElement = element;
    for (const listener of docListeners.fullscreenchange || []) listener({});
  };
  if (fullscreenApi) {
    doc.fullscreenEnabled = true;
    doc.documentElement = {
      requestFullscreen() {
        fullscreenRequests.push(clock.now);
        if (!allowFullscreen()) return Promise.reject(new Error('needs a click or key'));
        changeFullscreen(doc.documentElement);
        return Promise.resolve();
      },
    };
    doc.exitFullscreen = () => {
      calls.push('exit-fullscreen');
      changeFullscreen(null);
      return Promise.resolve();
    };
  }
  const menu = PopupMenu.install({
    win,
    doc,
    autosave,
    fullscreen,
    now: () => clock.now,
    saves: () => api,
    demo: () => null,
    closeWindow: () => calls.push('close'),
    poll: false,
  });
  const key = (type, keyName, extra = {}) => {
    const event = { key: keyName, repeat: false, prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
    for (const listener of listeners[type] || []) {
      listener(event);
      if (event.stopped) break;
    }
    return event;
  };
  const selected = () => ['resume', 'save', 'exit', 'fullscreen'].find((name) => elements.get(`popup-menu-${name}`).classList.contains('selected'));
  const fire = (type, event = {}) => { for (const listener of listeners[type] || []) listener(event); };
  return { menu, elements, timers, calls, key, selected, doc, clock, fire, fullscreenRequests, changeFullscreen };
}

const pad = (pressed = [], axes = [0, 0, 0, 0]) => ({
  mapping: 'standard',
  axes,
  buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index), value: 0 })),
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a held Escape opens the popup\'s pause menu after 0.8 s; the game pauses and RESUME resumes it', () => {
  const h = harness();
  assert.equal(h.key('keydown', 'Escape').prevented, false, 'the key still reaches the game');
  const hold = h.timers.find((timer) => timer.ms === 800);
  assert.ok(hold);
  h.key('keyup', 'Escape');
  assert.equal(hold.cleared, true, 'let go early: nothing');

  h.key('keydown', 'Escape');
  h.timers.at(-1).callback();
  assert.equal(h.menu.isOpen(), true);
  assert.ok(h.elements.get('popup-menu').classList.contains('open'));
  assert.deepEqual(h.calls, ['pause']);
  assert.equal(h.selected(), 'resume');
  assert.equal(h.key('keydown', 'Escape', { repeat: true }).prevented, true);
  assert.equal(h.menu.isOpen(), true, 'the held Escape repeating does not close it');
  h.key('keydown', 'Enter');
  assert.equal(h.menu.isOpen(), false);
  assert.deepEqual(h.calls, ['pause', 'resume']);
});

test('the popup menu\'s EXIT closes the window; SAVE & EXIT saves a state first', async () => {
  const h = harness();
  h.menu.open();
  h.key('keydown', 'ArrowDown');
  assert.equal(h.selected(), 'save');
  h.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(h.calls, ['pause', 'resume', 'save:manual', 'pause', 'close']);

  const plain = harness();
  plain.menu.open();
  plain.key('keydown', 'ArrowUp'); // wraps to EXIT
  assert.equal(plain.selected(), 'exit');
  plain.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(plain.calls, ['pause', 'close']);
  assert.match(plain.elements.get('popup-menu-text').textContent, /CLOSE THIS WINDOW/, 'in case the browser keeps it open');
});

test('the popup stores the game\'s own saves before its window closes (1.0.1)', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const stores of ['ok', 'failed']) {
    const h = harness({ autosave: stores === 'failed', saves: { state: true, stores } });
    h.menu.open();
    h.elements.get('popup-menu-exit').click();
    assert.equal(h.elements.get('popup-menu-text').textContent, 'SAVING…');
    h.elements.get('popup-menu-exit').click(); // busy: nothing
    await flush();
    if (stores === 'ok') {
      assert.deepEqual(h.calls, ['pause', 'store', 'close']);
      continue;
    }
    // Said before the window goes; EXIT again closes it, saving nothing twice.
    assert.match(h.elements.get('popup-menu-text').textContent, /MAY NOT BE STORED/);
    assert.equal(h.selected(), 'exit');
    assert.equal(h.calls.includes('close'), false);
    assert.match(h.calls.at(-3), /^save:/);
    assert.deepEqual(h.calls.slice(-2), ['pause', 'store'], 'it ran for the state alone');
    h.elements.get('popup-menu-exit').click();
    await flush();
    assert.equal(h.calls.at(-1), 'close');
    assert.equal(h.calls.filter((call) => call.startsWith('save:')).length, 1);
  }
  const h = harness({ saves: { state: true, stores: 'ok' } });
  h.menu.open();
  h.elements.get('popup-menu-save').click();
  await flush();
  assert.deepEqual(h.calls, ['pause', 'resume', 'save:manual', 'pause', 'store', 'close']);
});

test('an arcade game closed for its scores is not resumed when they could not be stored (1.1)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = harness({ saves: { state: true, stores: 'failed', closes: true } });
  h.menu.open();
  assert.equal(h.elements.get('popup-menu-resume').hidden, false);
  h.elements.get('popup-menu-exit').click();
  await flush();
  assert.equal(h.elements.get('popup-menu-resume').hidden, true);
  assert.equal(h.elements.get('popup-menu-resume-help').hidden, true);
  assert.equal(h.selected(), 'exit');
  h.key('keydown', 'Escape');
  h.key('keydown', 'ArrowUp');
  assert.deepEqual([h.menu.isOpen(), h.selected(), h.calls], [true, 'exit', ['pause', 'store']]);
  h.key('keydown', 'Enter');
  await flush();
  assert.equal(h.calls.at(-1), 'close');
});

test('with autosave on exit the popup menu has no SAVE & EXIT and EXIT saves the autosave slot', async () => {
  const h = harness({ autosave: true });
  h.menu.open();
  assert.equal(h.elements.get('popup-menu-save').hidden, true);
  h.key('keydown', 'ArrowDown');
  assert.equal(h.selected(), 'exit');
  h.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(h.calls, ['pause', 'resume', 'save:autosave', 'pause', 'close']);

  const noSaves = harness({ saves: null });
  noSaves.menu.open();
  assert.equal(noSaves.elements.get('popup-menu-save').hidden, true, 'no adapter: no SAVE & EXIT');
});

test('the popup stops the game once the state is taken, before it goes to the disk (review, part 7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const fail of [false, true]) {
    const h = harness({ saves: { state: true, taken: true, fail } });
    h.menu.open();
    h.elements.get('popup-menu-save').click();
    await flush();
    assert.deepEqual(h.calls, ['pause', 'resume', 'save:manual', 'pause', 'hold', 'to disk', fail ? 'draw' : 'close']);
  }
});

test('a failed save in the popup offers EXIT without saving or RESUME', async () => {
  const h = harness({ saves: { state: true, fail: true } });
  h.menu.open();
  h.elements.get('popup-menu-save').click();
  await flush();
  assert.equal(h.menu.isOpen(), true);
  assert.match(h.elements.get('popup-menu-text').textContent, /SAVE FAILED/);
  assert.equal(h.elements.get('popup-menu-save').hidden, true);
  h.elements.get('popup-menu-exit').click();
  await flush();
  assert.equal(h.calls.at(-1), 'close', 'EXIT now leaves without saving');
  assert.equal(h.calls.filter((call) => call.startsWith('save:')).length, 1);
});

test('Select+Start opens the popup menu, the pad drives it, and a held pair does not reopen it', () => {
  const h = harness();
  h.menu.pollPad([pad([8])]);
  assert.equal(h.menu.isOpen(), false, 'Select alone does nothing');
  h.menu.pollPad([null, pad([8, 9])]);
  assert.equal(h.menu.isOpen(), true, 'any standard pad');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([13])]);
  assert.equal(h.selected(), 'save', 'the D-pad walks the menu');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([], [0, -0.9, 0, 0])]);
  assert.equal(h.selected(), 'resume', 'so does the left stick');
  h.menu.pollPad([pad([8, 9])]);
  h.menu.pollPad([pad([8, 9, 1])]);
  assert.equal(h.menu.isOpen(), false, 'B resumes');
  h.menu.pollPad([pad([8, 9])]);
  assert.equal(h.menu.isOpen(), false, 'still held: no reopening');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([8, 9])]);
  assert.equal(h.menu.isOpen(), true, 'a fresh press opens it');
});

test('the popup says how to reach its menu when the game starts; the mouse shows it again with a ✕ that opens the menu', () => {
  const h = harness();
  const hint = h.elements.get('popup-hint');
  const button = h.elements.get('popup-menu-button');
  h.fire('mousemove');
  assert.equal(button.classList.contains('visible'), false, 'nothing before the game runs');
  h.menu.gameStarted();
  assert.equal(hint.classList.contains('visible'), true);
  h.timers.find((timer) => timer.ms === 4000).callback();
  assert.equal(hint.classList.contains('visible'), false, 'it fades after a few seconds');
  h.fire('mousemove');
  assert.equal(hint.classList.contains('visible'), true);
  assert.equal(button.classList.contains('visible'), true);
  button.click();
  assert.equal(h.menu.isOpen(), true, 'a mouse alone reaches the menu');
  assert.equal(button.classList.contains('visible'), false);
  assert.equal(hint.classList.contains('visible'), false);
});

test('fullscreen=1: the popup asks for fullscreen when the game starts, or at the first click or key if refused', async () => {
  let granted = false;
  const h = harness({ fullscreen: true, fullscreenApi: true, allowFullscreen: () => granted });
  h.menu.gameStarted();
  await flush();
  assert.equal(h.fullscreenRequests.length, 1);
  assert.equal(h.doc.fullscreenElement, null, 'no click or key in the window yet');
  h.key('keydown', 'Escape');
  await flush();
  assert.equal(h.fullscreenRequests.length, 1, 'Escape does not ask for fullscreen');
  h.key('keyup', 'Escape');
  granted = true;
  h.fire('pointerdown', {});
  await flush();
  assert.equal(h.doc.fullscreenElement, h.doc.documentElement, 'the whole page, so the menu and hint show in it');
  h.key('keydown', 'x');
  await flush();
  assert.equal(h.fullscreenRequests.length, 2, 'asked for once more only');

  const off = harness({ fullscreenApi: true });
  off.menu.gameStarted();
  await flush();
  assert.equal(off.fullscreenRequests.length, 0, 'without fullscreen=1 the popup stays a window');
});

test('leaving fullscreen while the popup game plays opens the pause menu; the Escape that left it does not close it', async () => {
  const h = harness({ fullscreen: true, fullscreenApi: true });
  h.changeFullscreen(null);
  assert.equal(h.menu.isOpen(), false, 'before the game starts: nothing');
  h.menu.gameStarted();
  await flush();
  assert.ok(h.doc.fullscreenElement);

  h.changeFullscreen(null); // the browser took the Escape
  assert.equal(h.menu.isOpen(), true);
  assert.deepEqual(h.calls, ['pause']);
  assert.equal(h.key('keydown', 'Escape').prevented, true);
  assert.equal(h.menu.isOpen(), true, 'the same Escape, passed on to the page, is ignored');
  h.key('keyup', 'Escape');
  h.clock.now += 600;
  h.key('keydown', 'Escape');
  assert.equal(h.menu.isOpen(), false, 'a later Escape resumes');
});

test('the popup menu\'s FULLSCREEN switches fullscreen; leaving it from the menu does not reopen the menu', async () => {
  const h = harness({ fullscreenApi: true });
  h.menu.gameStarted();
  h.menu.open();
  const item = h.elements.get('popup-menu-fullscreen');
  assert.equal(item.hidden, false);
  assert.equal(item.textContent, 'FULLSCREEN');
  h.key('keydown', 'ArrowUp'); // wraps to FULLSCREEN
  assert.equal(h.selected(), 'fullscreen');
  h.key('keydown', 'Enter');
  await flush();
  assert.equal(h.menu.isOpen(), false);
  assert.equal(h.doc.fullscreenElement, h.doc.documentElement);

  h.menu.open();
  assert.equal(item.textContent, 'LEAVE FULLSCREEN');
  item.click();
  await flush();
  assert.equal(h.doc.fullscreenElement, null);
  assert.equal(h.menu.isOpen(), false, 'left on purpose: the game goes on');

  const none = harness();
  none.menu.open();
  assert.equal(none.elements.get('popup-menu-fullscreen').hidden, true, 'no fullscreen in this browser: no item');
});

// ---------- code review part 3 ----------

test('the popup menu opened while the game loads pauses it as it starts', () => {
  const h = harness();
  h.menu.open();
  h.calls.length = 0;
  h.menu.gameStarted();
  assert.deepEqual(h.calls, ['pause']);
  assert.equal(h.elements.get('popup-hint').classList.contains('visible'), false, 'the menu says its own keys');
  h.menu.close();
  assert.deepEqual(h.calls, ['pause', 'resume']);
});

test('the popup menu over the LOAD STATE list keeps its keys and leaves the game paused', () => {
  const saves = { state: true, listOpen: true };
  const h = harness({ saves });
  h.menu.open();
  assert.equal(h.key('keydown', 'Enter').stopped, true, 'RESUME: the list on the same window does not see the key');
  assert.equal(h.menu.isOpen(), false);
  assert.deepEqual(h.calls, ['pause'], 'the list is still open');
  saves.listOpen = false;
  h.menu.open();
  assert.equal(h.key('keydown', 'q').stopped, true);
  h.menu.close();
  assert.equal(h.calls.at(-1), 'resume');
});
