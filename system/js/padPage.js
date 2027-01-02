// The page of a phone that is a controller (pad.html, 1.3b): it joins the
// session on the computer with its code, shows the running system's buttons,
// and sends what is pressed. The messages are described in
// controllerSession.js; the buttons are those of touchPad.js, larger.
(function exposePadPage(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root.document) api.install({ win: root, doc: root.document, TouchPad: root.LobbyTouchPad });
}(typeof globalThis !== 'undefined' ? globalThis : this, function createPadPageApi() {
  'use strict';

  const KEY_NAME = 'lobby240p.controller';
  const DIRECTIONS_NAME = 'lobby240p.controller.directions';
  const BEAT_MS = 50; // while a game runs: a radio that rests answers late
  const IDLE_BEAT_MS = 900;
  const SILENT_MS = 4000; // the server answers at least every second
  const RETRY_MS = 1000;
  const STICK_MAX = 32767;
  const STICK_STEPS = 16;

  // ---------- where the buttons go ----------

  const SIZES = { round: [58, 58], c: [44, 44], bar: [62, 34], small: [68, 30], cross: [140, 140], small_cross: [96, 96], stick: [120, 120] };
  const numberIn = (value) => Number(/^calc\((-?[\d.]+)/.exec(value)?.[1] || 0);

  function partOf(entry) {
    const kind = Object.keys(SIZES).filter((name) => entry.id === name || entry.id.startsWith(`${name}_`)).sort((a, b) => b.length - a.length)[0];
    const [w, h] = SIZES[kind];
    const full = entry.joystickInput === true ? STICK_MAX : 1;
    const part = { kind, text: entry.text || '', shape: entry.id.startsWith('round_shape'), inputs: entry.inputValues || [entry.input_value], full, side: entry.location, w, h };
    if (kind === 'stick') return { ...part, x: 18, y: 4 };
    return { ...part, x: numberIn(entry[entry.location]), y: -numberIn(entry.top) - h };
  }

  function boundsOf(parts) {
    if (!parts.length) return { x: 0, y: 0, w: 0, h: 0 };
    const x = Math.min(...parts.map((part) => part.x));
    const y = Math.min(...parts.map((part) => part.y));
    return { x, y, w: Math.max(...parts.map((part) => part.x + part.w)) - x, h: Math.max(...parts.map((part) => part.y + part.h)) - y };
  }

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const EDGE = 16;
  const TOP_MIDDLE = 224; // the player's name and the pause button

  // The layout of touchPad.js as large as the screen allows, in pixels from
  // the top left corner. Held sideways the shoulder buttons fill the upper
  // corners; upright they are above the other buttons.
  function arrange(layout, width, height) {
    const parts = layout.map(partOf);
    const sides = ['left', 'right'].map((side) => {
      const own = parts.filter((part) => part.side === side);
      const main = own.filter((part) => part.kind !== 'bar');
      return { side, main, box: boundsOf(main), bars: own.filter((part) => part.kind === 'bar').sort((a, b) => a.x - b.x) };
    });
    const smalls = parts.filter((part) => part.kind === 'small');
    const sideways = width > height;
    const most = 1.5 * clamp(Math.min(width, height) / 390, 1, 1.7);
    const barCount = Math.max(...sides.map(({ bars }) => bars.length));
    const smallGap = 14;
    const smallWidth = Math.min(92, (width - 2 * EDGE) / Math.max(1, smalls.length) - smallGap);
    const smallRow = smalls.length ? smalls.length * (smallWidth + smallGap) - smallGap : 0;
    const widths = sides[0].box.w + sides[1].box.w;
    const heights = Math.max(sides[0].box.h, sides[1].box.h);
    const barRoom = sideways ? (width - TOP_MIDDLE - 2 * EDGE) / 2 : (width - 2 * EDGE - 20) / 2;
    const barWidth = barCount ? Math.min(106, barRoom / barCount - 10) : 0;
    const barHeight = !barCount ? 0 : sideways ? clamp(height * 0.15, 40, 58) : 46;
    const controls = [];
    const put = (part, x, y, w, h) => controls.push({ kind: part.kind, text: part.text, shape: part.shape, inputs: part.inputs, full: part.full, x, y, w, h });

    let u;
    let bottomOf; // of a side's buttons
    let barTop = 12;
    let smallBottom = 12;
    if (sideways) {
      const room = height - 24 - (barCount ? barHeight + 10 : 0);
      u = Math.min(most, room / heights, (width / 2 - EDGE - Math.max(smallRow + 28, TOP_MIDDLE) / 2) / Math.max(sides[0].box.w, sides[1].box.w));
      bottomOf = (box) => height - 12 - (room - box.h * u) / 2;
    } else {
      const fixed = 76 + 12 + 40 + 28 + (barCount ? barHeight + 26 : 0);
      u = Math.min(most, (width - 2 * EDGE - 14) / widths, (height - fixed) / heights);
      const spare = height - fixed - heights * u;
      smallBottom = 12 + spare * 0.3;
      const base = height - smallBottom - 40 - 28;
      bottomOf = (box) => base - (heights - box.h) * u / 2;
      barTop = base - heights * u - 26 - barHeight;
    }
    for (const { side, main, box, bars } of sides) {
      const fromSide = (x, w) => (side === 'left' ? x : width - x - w);
      for (const part of main) put(part, fromSide(EDGE + (part.x - box.x) * u, part.w * u), bottomOf(box) - (part.y - box.y + part.h) * u, part.w * u, part.h * u);
      bars.forEach((part, index) => put(part, fromSide(EDGE + index * (barWidth + 10), barWidth), barTop, barWidth, barHeight));
    }
    smalls.forEach((part, index) => put(part, (width - smallRow) / 2 + index * (smallWidth + smallGap), height - smallBottom - 40, smallWidth, 40));
    return { controls, sideways, unit: u };
  }

  // The cross can be a stick instead: the same eight directions, drawn round.
  // Not where the system has a stick of its own beside the cross.
  const SWITCH = { w: 102, h: 44 };
  const canSwitch = (controls) => controls.some((control) => control.kind === 'cross') && !controls.some((control) => control.kind === 'stick');
  const firstCross = (controls) => controls.filter((control) => control.kind === 'cross').sort((a, b) => a.x - b.x)[0];
  const switchPlace = (width, sideways) => ({ x: sideways ? (width - SWITCH.w) / 2 : width - 178, y: sideways ? 76 : 16, ...SWITCH });

  // ---------- what a finger presses ----------

  const SLOP = 8;
  const isHeld = (control) => control.kind === 'stick' || control.kind.endsWith('cross');

  function isOn(control, x, y, slop = SLOP) {
    if (control.kind === 'round' || control.kind === 'c') return Math.hypot(x - control.x - control.w / 2, y - control.y - control.h / 2) <= control.w / 2 + slop;
    return x >= control.x - slop && x <= control.x + control.w + slop && y >= control.y - slop && y <= control.y + control.h + slop;
  }

  // [[input, value]…] of a finger at x, y on a cross or a stick it began on.
  function directions(control, x, y) {
    const dx = (x - control.x - control.w / 2) / (control.w / 2);
    const dy = (y - control.y - control.h / 2) / (control.h / 2);
    const far = Math.hypot(dx, dy);
    if (control.kind === 'stick') {
      const [right, left, down, up] = control.inputs;
      const scale = (far > 1 ? 1 / far : 1);
      const value = (part) => Math.round(Math.abs(part) * scale * STICK_STEPS) / STICK_STEPS * STICK_MAX | 0;
      return [[dx > 0 ? right : left, value(dx)], [dy > 0 ? down : up, value(dy)]].filter(([, amount]) => amount > 0);
    }
    if (far < 0.2) return [];
    const [up, down, left, right] = control.inputs;
    const pressed = [];
    // Eight directions of the same width.
    if (Math.abs(dy) > Math.abs(dx) * 0.414) pressed.push([dy < 0 ? up : down, control.full]);
    if (Math.abs(dx) > Math.abs(dy) * 0.414) pressed.push([dx < 0 ? left : right, control.full]);
    return pressed;
  }

  // fingers: [{ x, y, held }], held: the cross or stick it began on, or null.
  // A finger slides from button to button. Returns input → value.
  function pressedBy(controls, fingers) {
    const pressed = new Map();
    for (const { x, y, held } of fingers) {
      const list = held ? directions(held, x, y)
        : controls.filter((control) => !isHeld(control) && isOn(control, x, y)).flatMap((control) => control.inputs.map((input) => [input, control.full]));
      for (const [input, value] of list) pressed.set(input, Math.max(value, pressed.get(input) || 0));
    }
    return pressed;
  }

  // ---------- the connection ----------

  // state: 'joining', 'joined', 'lost', 'code' (one is needed; `reason`),
  // 'closed', 'left', 'elsewhere' (another tab of this phone).
  function createConnection({ url, WebSocketImpl, storage, code = null, onChange, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
    const view = { state: 'joining', reason: null, player: null, taken: [], computer: [], game: { layout: null, paused: false, trying: false }, joinedOnce: false };
    let socket = null;
    let given = code;
    let heardAt = 0;
    let sentAt = 0;
    let retry = null;
    const held = new Map();

    const readKey = () => { try { return storage?.getItem(KEY_NAME) || null; } catch (error) { return null; } };
    const keepKey = (key) => { try { if (key) storage?.setItem(KEY_NAME, key); else storage?.removeItem(KEY_NAME); } catch (error) { /* asked again after a reload */ } };
    let key = readKey();

    const change = (next) => { Object.assign(view, next); onChange(view); };

    function send(message) {
      if (socket?.readyState !== 1) return false;
      socket.send(JSON.stringify(message));
      sentAt = now();
      return true;
    }

    function drop() {
      clearTimer(retry);
      const old = socket;
      socket = null;
      held.clear();
      old?.close();
    }

    function connect() {
      drop();
      if (!key && !given) return change({ state: 'code', reason: null });
      const line = new WebSocketImpl(url);
      socket = line;
      heardAt = now();
      line.onopen = () => { if (socket === line) send(key ? { type: 'join', key } : { type: 'join', code: given }); };
      line.onmessage = (event) => { if (socket === line) hear(JSON.parse(event.data)); };
      line.onclose = () => { if (socket === line) lost(); };
      return undefined;
    }

    function lost() {
      drop();
      retry = setTimer(connect, RETRY_MS);
      if (view.state !== 'lost') change({ state: 'lost' });
    }

    function refused(reason) {
      drop();
      if (reason === 'no-seat') {
        key = null;
        keepKey(null);
        connect();
      } else if (reason === 'closed') change({ state: 'closed' });
      else {
        given = null;
        change({ state: 'code', reason });
      }
    }

    function hear(message) {
      heardAt = now();
      if (message.type === 'you') {
        key = message.key;
        keepKey(key);
        if (message.player !== view.player) held.clear(); // the server let them go
        change({ state: 'joined', joinedOnce: true, player: message.player, taken: message.taken, computer: message.computer || [] });
      } else if (message.type === 'game') {
        if (!message.layout || message.paused) held.clear();
        change({ game: { layout: message.layout, paused: message.paused === true, trying: message.trying === true } });
      } else if (message.type === 'refused') refused(message.code);
      else if (message.type === 'closed') { drop(); change({ state: 'closed' }); }
      else if (message.type === 'replaced') { drop(); change({ state: 'elsewhere' }); }
    }

    // pressed: input → value. Sends what changed.
    function press(pressed) {
      for (const input of [...held.keys()]) if (!pressed.get(input)) { held.delete(input); send([input, 0]); }
      for (const [input, value] of pressed) if (held.get(input) !== value) { held.set(input, value); send([input, value]); }
    }

    // Every BEAT_MS. A phone that slept finds here that nobody is there.
    function beat() {
      if (!socket) return;
      if (now() - heardAt > SILENT_MS) { lost(); return; }
      if (view.state !== 'joined') return;
      const playing = view.game.layout && !view.game.paused;
      if (now() - sentAt >= (playing ? BEAT_MS - 5 : IDLE_BEAT_MS)) send([]);
    }

    return Object.freeze({
      view, connect, press, beat,
      ask: (type) => send({ type }),
      choose: (player) => send({ type: 'player', player }),
      useCode(next) { given = next; key = null; keepKey(null); change({ state: 'joining', reason: null }); connect(); },
      pause: drop,
      typeCode() { drop(); given = null; change({ state: 'code', reason: null }); },
      leave() { send({ type: 'leave' }); key = null; keepKey(null); drop(); change({ state: 'left' }); },
    });
  }

  // ---------- the page ----------

  const REASONS = {
    'wrong-code': 'That is not the code. Look at the computer\'s screen again.',
    'too-many': 'Too many tries. Wait a minute, then type the code again.',
    full: 'There are enough phones already. Another one has to leave first.',
  };

  function install({ win, doc, TouchPad }) {
    const stage = doc.getElementById('stage');
    const page = doc.getElementById('page');
    const fingers = new Map(); // pointer → { x, y, held }
    let controls = [];
    let choosing = false;
    let typed = '';
    let shown = '';
    let storage = null;
    try { storage = win.localStorage; } catch (error) { /* private browsing */ }
    let asStick = true;
    try { asStick = storage.getItem(DIRECTIONS_NAME) !== 'cross'; } catch (error) { /* the first choice */ }

    const node = (tag, className = '', text = '') => {
      const made = doc.createElement(tag);
      if (className) made.className = className;
      if (text) made.textContent = text;
      return made;
    };
    const button = (className, text, run) => {
      const made = node('button', className, text);
      made.type = 'button';
      made.addEventListener('click', run);
      return made;
    };

    const code = /^#(\d{6})$/.exec(win.location.hash)?.[1] || null;
    const connection = createConnection({ url: `ws://${win.location.host}/pad/socket`, WebSocketImpl: win.WebSocket, storage, code, onChange: () => render() });
    const { view } = connection;

    // ---------- pages of text ----------

    function text(title, help, { className = '', name = false } = {}) {
      const box = node('div', 'text');
      if (name) box.append(node('div', 'name', 'LOBBY240P'));
      const line = node('p', 'help', help);
      line.setAttribute('role', 'status');
      box.append(node('h1', className, title), line);
      return box;
    }

    function choices(...buttons) {
      const box = node('div', 'choices');
      box.append(...buttons);
      return box;
    }

    function type(value) {
      if (value === 'CLEAR') typed = '';
      else if (value === 'DEL') typed = typed.slice(0, -1);
      else if (typed.length < 6) typed += value;
      if (typed.length === 6) {
        const given = typed;
        typed = '';
        connection.useCode(given);
      } else render(true);
    }

    function codePage() {
      const box = text('JOIN AS A CONTROLLER', REASONS[view.reason] || 'Type the numbers from the computer\'s screen.', { name: true });
      if (view.reason) box.querySelector('.help').classList.add('is-warn');
      const right = node('div', 'text');
      const boxes = node('div', 'boxes');
      for (let index = 0; index < 6; index++) boxes.append(node('i', index === typed.length ? 'next' : '', typed[index] || ''));
      const keys = node('div', 'pad');
      for (const value of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'DEL']) keys.append(button(value.length > 1 ? 'small' : '', value, () => type(value)));
      right.append(boxes, keys);
      return [box, right];
    }

    function pickPage() {
      const waiting = !view.player;
      const box = text(waiting ? 'ALL PLAYERS ARE TAKEN' : 'WHICH PLAYER ARE YOU?', waiting ? 'You play as soon as one is free.' : 'Free ones can be chosen. You can change it later.', { name: true });
      const pick = node('div', 'pick');
      for (const player of [1, 2, 3, 4]) {
        const own = player === view.player;
        const taken = view.taken.includes(player);
        const choice = button(`p${player}${own ? ' own' : ''}`, `P${player}`, () => {
          choosing = false;
          if (!own) connection.choose(player);
          render();
        });
        choice.disabled = taken;
        choice.append(node('small', '', own ? 'YOU' : view.computer.includes(player) ? 'COMPUTER' : taken ? 'TAKEN' : 'FREE'));
        pick.append(choice);
      }
      if (waiting) return [box, pick];
      // Nobody has to choose: back to where it was opened.
      const right = node('div', 'text');
      right.append(pick, choices(button('big', 'BACK', () => { choosing = false; render(); })));
      return [box, right];
    }

    function pausedPage() {
      return [text('PAUSED', 'Saving and leaving the game are done on the computer.', { className: 'warn' }), choices(
        button('big go', 'RESUME', () => connection.ask('resume')),
        button('big', 'CHANGE PLAYER', () => { choosing = true; render(); }),
        button('big', 'LEAVE', () => connection.leave()),
      )];
    }

    // Which page belongs to the state.
    function pageName() {
      if (view.state !== 'joined') return view.state;
      if (choosing || !view.player) return 'pick';
      if (!view.game.layout) return 'wait';
      return view.game.paused && !view.game.trying ? 'paused' : 'pad';
    }

    const typeButton = () => choices(button('big', 'TYPE A CODE', () => connection.typeCode()));
    const PAGES = {
      joining: () => [text('JOINING…', '', { name: true })],
      code: codePage,
      pick: pickPage,
      paused: pausedPage,
      wait: () => [text(`YOU ARE PLAYER ${view.player}`, 'Choose a game on the computer. The buttons come by themselves.', { className: `player p${view.player}` }),
        choices(button('big', 'CHANGE PLAYER', () => { choosing = true; render(); }))],
      lost: () => [text('CONNECTION LOST', 'Trying again… Your place is kept for a minute. Is the phone still in the home network?', { className: 'warn' })],
      closed: () => [view.joinedOnce ? text('THANKS FOR PLAYING', 'The controllers were closed on the computer. Scan the next code to play again.')
        : text('NOT OPEN NOW', 'On the computer, open CONTROLLERS in a game\'s pause menu and scan the code there.'), typeButton()],
      left: () => [text('THANKS FOR PLAYING', 'You left the game. Scan the code again to come back.'), typeButton()],
      elsewhere: () => [text('OPEN IN ANOTHER TAB', 'This phone is the controller in its newest tab.')],
    };

    // ---------- the controller ----------

    function drawing(box, path) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', box);
      const line = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('d', path);
      line.setAttribute('fill-rule', 'evenodd');
      svg.append(line);
      return svg;
    }

    function switchButton(sideways, width) {
      const made = button('switch', '', () => {
        letGo();
        asStick = !asStick;
        try { storage.setItem(DIRECTIONS_NAME, asStick ? 'stick' : 'cross'); } catch (error) { /* for this visit */ }
        drawStage();
      });
      made.setAttribute('aria-label', `Directions: ${asStick ? 'stick' : 'D-pad'}. Change`);
      const sides = [['M7 1h6v6h6v6h-6v6H7v-6H1V7h6z', !asStick], ['M10 1a9 9 0 100 18 9 9 0 000-18zm0 2a7 7 0 110 14 7 7 0 010-14zm0 3a4 4 0 100 8 4 4 0 000-8z', asStick]];
      for (const [path, on] of sides) {
        const side = node('i', on ? 'on' : '');
        side.append(drawing('0 0 20 20', path));
        made.append(side);
      }
      const at = switchPlace(width, sideways);
      Object.assign(made.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px` });
      return made;
    }

    function drawStage() {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const arranged = arrange(TouchPad.layoutFor(view.game.layout), width, height);
      const switched = canSwitch(arranged.controls);
      const round = switched && asStick ? firstCross(arranged.controls) : null;
      controls = arranged.controls.map((control) => {
        const held = isHeld(control);
        const made = node('div', held ? (control.kind === 'stick' ? 'stick' : control === round ? 'round-cross' : 'cross') : `key ${control.kind}${control.shape ? ' shape' : ''}`);
        if (control.kind === 'stick') made.append(node('i'));
        else if (control === round) made.append(...['up', 'down', 'left', 'right'].map((name) => node('i', name)), node('b'));
        else if (held) for (const name of ['up', 'down', 'left', 'right']) made.append(node('i', name));
        else {
          made.textContent = control.text;
          const size = control.shape ? control.h * 0.46 : control.kind === 'small' ? 9 : control.kind === 'bar' ? 13 : control.h * (control.text.length > 2 ? 0.15 : 0.24);
          made.style.fontSize = `${Math.round(size)}px`;
        }
        Object.assign(made.style, { left: `${control.x}px`, top: `${control.y}px`, width: `${control.w}px`, height: `${control.h}px` });
        return { ...control, knob: control.kind === 'stick' || control === round ? made.lastChild : null, node: made };
      });
      const who = button(`who p${view.player}`, `PLAYER ${view.player}`, () => { letGo(); choosing = true; render(); });
      who.append(node('small', '', 'CHANGE'));
      const pause = button('pause', '', () => { letGo(); connection.ask('pause'); });
      pause.setAttribute('aria-label', 'Pause');
      pause.append(node('i'), node('i'));
      who.style.left = arranged.sideways ? `${width / 2 - 108}px` : '8px';
      pause.style.left = arranged.sideways ? `${width / 2 + 50}px` : `${width - 64}px`;
      who.style.top = pause.style.top = '12px';
      if (!arranged.sideways) who.style.width = '124px';
      stage.replaceChildren(...controls.map((control) => control.node), who, pause, ...(switched ? [switchButton(arranged.sideways, width)] : []));
    }

    function showPressed(pressed) {
      for (const control of controls) {
        if (control.knob) {
          const finger = [...fingers.values()].find((entry) => entry.held === control);
          const dx = finger ? finger.x - control.x - control.w / 2 : 0;
          const dy = finger ? finger.y - control.y - control.h / 2 : 0;
          const near = Math.min(1, control.w * 0.3 / (Math.hypot(dx, dy) || 1));
          control.knob.style.transform = `translate(${dx * near}px, ${dy * near}px)`;
        }
        if (control.kind === 'stick') continue;
        if (isHeld(control)) control.inputs.forEach((input, index) => control.node.children[index].classList.toggle('on', pressed.has(input)));
        else control.node.classList.toggle('down', pressed.has(control.inputs[0]));
      }
    }

    function update() {
      const pressed = pressedBy(controls, [...fingers.values()]);
      connection.press(pressed);
      showPressed(pressed);
    }

    function letGo() {
      fingers.clear();
      update();
    }

    function place(event) {
      const box = stage.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    }

    stage.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      event.preventDefault();
      try { stage.setPointerCapture(event.pointerId); } catch (error) { /* gone already */ }
      const at = place(event);
      fingers.set(event.pointerId, { ...at, held: controls.find((control) => isHeld(control) && isOn(control, at.x, at.y)) || null });
      update();
    });
    stage.addEventListener('pointermove', (event) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      Object.assign(finger, place(event));
      update();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      stage.addEventListener(type, (event) => { if (fingers.delete(event.pointerId)) update(); });
    }
    // Safari: no magnifier, no zoom by two quick taps, no selection.
    stage.addEventListener('touchstart', (event) => { if (!event.target.closest('button')) event.preventDefault(); }, { passive: false });
    doc.addEventListener('gesturestart', (event) => event.preventDefault());
    doc.addEventListener('contextmenu', (event) => event.preventDefault());

    // ---------- all of it ----------

    // Drawn again only when what it shows has changed: a finger may be down.
    function render(always = false) {
      const name = pageName();
      const key = JSON.stringify(name === 'pad' ? [name, view.player, view.game.layout] : [name, view.player, view.taken, view.computer, view.reason, view.joinedOnce]);
      if (!always && key === shown) return;
      const onStage = name === 'pad';
      if (shown && fingers.size) letGo();
      shown = key;
      stage.hidden = !onStage;
      page.hidden = onStage;
      if (onStage) drawStage();
      else page.replaceChildren(...PAGES[name]());
    }

    win.addEventListener('resize', () => { if (!stage.hidden) { letGo(); drawStage(); } });
    win.addEventListener('blur', letGo);
    // Left for another page: the computer hears it at once. Back: joined again.
    win.addEventListener('pagehide', () => connection.pause());
    win.addEventListener('pageshow', (event) => { if (event.persisted) connection.connect(); });
    // The same page with another code: scanned again.
    win.addEventListener('hashchange', () => win.location.reload());
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) letGo(); else connection.beat(); });
    doc.addEventListener('keydown', (event) => {
      if (pageName() !== 'code') return;
      if (/^\d$/.test(event.key)) type(event.key);
      else if (event.key === 'Backspace') type('DEL');
    });
    win.setInterval(connection.beat, BEAT_MS);
    render();
    connection.connect();
    return connection;
  }

  return Object.freeze({ arrange, canSwitch, switchPlace, directions, pressedBy, createConnection, install, BEAT_MS, SILENT_MS, STICK_MAX });
}));
