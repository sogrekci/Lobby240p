// The touch buttons of the player page (1.3a): EmulatorJS's own on-screen
// gamepad with Lobby240p's layouts (EJS_VirtualGamepadSettings) and look
// (css/touchPad.css). EmulatorJS handles the presses. Its own layouts lack
// L1-R2 on the PlayStation and the fifth and sixth button of arcade games,
// and it shows them only when its own start button was touched; here the
// `touch` class of the page's body does, which also hides its ≡ button.
//
// On: a touch, or a page whose main pointer is a finger (a phone, a tablet)
// without a gamepad. Off: a key or a gamepad button.
(function exposeTouchPad(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyTouchPad = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createTouchPadApi() {
  'use strict';

  // EmulatorJS's input numbers: RetroArch's pad, then the two sticks.
  const INPUT = Object.freeze({
    B: 0, Y: 1, SELECT: 2, START: 3, A: 8, X: 9, L: 10, R: 11, L2: 12, R2: 13,
  });
  const DPAD = [4, 5, 6, 7]; // up, down, left, right
  const LEFT_STICK = [16, 17, 18, 19]; // right, left, down, up
  const RIGHT_STICK_AS_DPAD = [23, 22, 21, 20]; // up, down, left, right

  const ROUND = 58;
  const C_BUTTON = 44;
  const BAR = 34;
  const CROSS = 140;
  const SMALL_CROSS = 96;

  // Lengths count in --u (css/touchPad.css), which is larger on a tablet and
  // smaller on a small phone. Places are measured from the bottom corner.
  const u = (value) => `calc(${value} * var(--u))`;
  const place = (side, x, y, height) => ({ location: side, [side]: u(x), top: u(-(y + height)) });
  const labelSize = (text) => (text.length === 1 ? 14 : text.length === 2 ? 11 : 9);

  const button = (text, id, input, fontSize, placed) => ({ type: 'button', text, id, bold: false, fontSize, input_value: input, ...placed });
  const round = (text, input, x, y) => button(text, `round_${input}`, input, labelSize(text), place('right', x, y, ROUND));
  // The PlayStation's shapes are not in the pixel font.
  const shape = (text, input, x, y) => button(text, `round_shape_${input}`, input, 28, place('right', x, y, ROUND));
  const cButton = (text, name, input, x, y) => ({ ...button(text, `c_${name}`, input, 10, place('right', x, y, C_BUTTON)), joystickInput: true });
  const bar = (side, text, input, x, y = 196) => button(text, `bar_${input}`, input, 10, place(side, x, y, BAR));
  // SELECT, START and the like: placed by the stylesheet, which knows how the
  // device is held.
  const small = (...list) => list.map(([text, input], index) => button(text, `small_${index + 1}of${list.length}`, input, 8, { location: 'center' }));

  const cross = (side = 'left', x = 16, y = 24, inputValues = DPAD) => ({ type: 'dpad', id: 'cross', joystickInput: inputValues === RIGHT_STICK_AS_DPAD, inputValues, ...place(side, x, y, CROSS) });
  const stickAndCross = () => [
    { type: 'zone', id: 'stick', location: 'left', left: '50%', top: '50%', color: '#e879f9', joystickInput: true, inputValues: LEFT_STICK },
    { type: 'dpad', id: 'small_cross', joystickInput: false, inputValues: DPAD, ...place('left', 30, 136, SMALL_CROSS) },
  ];

  const shoulders = (y) => [bar('left', 'L', INPUT.L, 14, y), bar('right', 'R', INPUT.R, 14, y)];
  const diamond = (make, [bottom, right, left, top]) => [
    make(bottom, INPUT.B, 74, 16), make(right, INPUT.A, 12, 70), make(left, INPUT.Y, 136, 70), make(top, INPUT.X, 74, 124),
  ];
  const two = (right, left) => [round(right, INPUT.A, 12, 54), round(left, INPUT.B, 82, 24)];
  const three = (right, middle, left) => [right, middle, left].map(([text, input], index) => round(text, input, 12 + index * 66, 24));
  const six = (bottom, top) => [
    ...three(...bottom), ...top.map(([text, input], index) => round(text, input, 12 + index * 66, 92)),
  ];
  const selectStart = () => small(['SELECT', INPUT.SELECT], ['START', INPUT.START]);

  const twoButtons = () => [cross(), ...two('A', 'B'), ...selectStart()];
  const superNintendo = () => [cross(), ...diamond(round, ['B', 'A', 'Y', 'X']), ...shoulders(), ...selectStart()];
  const megaDrive = () => [
    cross(),
    ...six([['C', INPUT.A], ['B', INPUT.B], ['A', INPUT.Y]], [['Z', INPUT.R], ['Y', INPUT.X], ['X', INPUT.L]]),
    ...small(['MODE', INPUT.SELECT], ['START', INPUT.START]),
  ];
  // A panel of six: the top row is Y X L and the bottom row B A R, as on a
  // fighting game's. The numbers are FBNeo's for other games.
  const arcade = () => [
    cross(),
    ...six([['5', INPUT.R], ['2', INPUT.A], ['1', INPUT.B]], [['6', INPUT.L], ['4', INPUT.X], ['3', INPUT.Y]]),
    ...small(['COIN', INPUT.SELECT], ['START', INPUT.START]),
  ];

  const LAYOUTS = {
    nes: twoButtons,
    gb: twoButtons,
    gba: () => [...twoButtons(), ...shoulders()],
    snes: superNintendo,
    nds: superNintendo,
    n64: () => [
      ...stickAndCross(),
      round('A', INPUT.B, 88, 10), round('B', INPUT.Y, 150, 46),
      cButton('▲', 'up', 23, 54, 190), cButton('▼', 'down', 22, 54, 98), cButton('◀', 'left', 21, 96, 144), cButton('▶', 'right', 20, 12, 144),
      ...shoulders(246), bar('left', 'Z', INPUT.L2, 84, 246),
      ...small(['START', INPUT.START]),
    ],
    vb: () => [
      cross(), cross('right', 16, 84, RIGHT_STICK_AS_DPAD),
      round('A', INPUT.A, 24, 14), round('B', INPUT.B, 94, 14),
      ...shoulders(232), ...selectStart(),
    ],
    segaMD: megaDrive,
    segaCD: megaDrive,
    sega32x: megaDrive,
    segaMS: () => [cross(), ...two('2', '1')],
    segaGG: () => [cross(), ...two('2', '1'), ...small(['START', INPUT.START])],
    segaSaturn: () => [
      cross(),
      ...six([['C', INPUT.A], ['B', INPUT.B], ['A', INPUT.Y]], [['Z', INPUT.R], ['Y', INPUT.L], ['X', INPUT.X]]),
      bar('left', 'L', INPUT.L2, 14), bar('right', 'R', INPUT.R2, 14),
      ...small(['START', INPUT.START]),
    ],
    atari2600: () => [cross(), round('FIRE', INPUT.B, 30, 50), ...small(['SELECT', INPUT.SELECT], ['RESET', INPUT.START])],
    atari7800: () => [cross(), ...two('2', '1'), ...small(['SELECT', INPUT.SELECT], ['RESET', INPUT.X], ['PAUSE', INPUT.START])],
    lynx: () => [cross(), ...two('A', 'B'), ...small(['OPT 1', INPUT.L], ['OPT 2', INPUT.R], ['START', INPUT.START])],
    jaguar: () => [cross(), ...three(['C', INPUT.Y], ['B', INPUT.B], ['A', INPUT.A]), ...small(['PAUSE', INPUT.SELECT], ['OPTION', INPUT.START])],
    coleco: () => [cross(), round('R', INPUT.B, 12, 54), round('L', INPUT.A, 82, 24)],
    pce: () => [cross(), ...two('I', 'II'), ...small(['SELECT', INPUT.SELECT], ['RUN', INPUT.START])],
    pcfx: () => [
      cross(),
      ...six([['I', INPUT.A], ['II', INPUT.B], ['III', INPUT.X]], [['IV', INPUT.Y], ['V', INPUT.L], ['VI', INPUT.R]]),
      ...small(['SELECT', INPUT.SELECT], ['RUN', INPUT.START]),
    ],
    ngp: () => [cross(), ...two('B', 'A'), ...small(['OPTION', INPUT.START])],
    ws: () => [
      cross(), cross('right', 16, 84, [13, 12, 10, 11]),
      round('A', INPUT.A, 24, 14), round('B', INPUT.B, 94, 14),
      ...small(['START', INPUT.START]),
    ],
    psx: () => [
      cross(), ...diamond(shape, ['✕', '○', '□', '△']),
      bar('left', 'L1', INPUT.L, 14), bar('left', 'L2', INPUT.L2, 84), bar('right', 'R1', INPUT.R, 14), bar('right', 'R2', INPUT.R2, 84),
      ...selectStart(),
    ],
    '3do': () => [cross(), ...three(['C', INPUT.A], ['B', INPUT.B], ['A', INPUT.Y]), ...shoulders(), ...small(['X', INPUT.SELECT], ['P', INPUT.START])],
    psp: () => [...stickAndCross(), ...diamond(shape, ['✕', '○', '□', '△']), ...shoulders(246), ...selectStart()],
    arcade,
    mame2003: arcade,
    mame: arcade,
  };

  // A core chosen in the settings (emulatorjs.core) → its system's layout.
  // The rest (home computers, Atari 5200) get the Super Nintendo's: every
  // button a core may ask for.
  const CORES = {
    fceumm: 'nes', nestopia: 'nes', gambatte: 'gb', mgba: 'gba', snes9x: 'snes',
    melonds: 'nds', desmume: 'nds', desmume2015: 'nds', mupen64plus_next: 'n64', parallel_n64: 'n64', beetle_vb: 'vb',
    genesis_plus_gx: 'segaMD', picodrive: 'segaMD', smsplus: 'segaMS', yabause: 'segaSaturn',
    stella2014: 'atari2600', prosystem: 'atari7800', handy: 'lynx', virtualjaguar: 'jaguar', gearcoleco: 'coleco',
    mednafen_pce: 'pce', mednafen_pcfx: 'pcfx', mednafen_ngp: 'ngp', mednafen_wswan: 'ws',
    pcsx_rearmed: 'psx', mednafen_psx_hw: 'psx', opera: '3do', ppsspp: 'psp',
    fbneo: 'arcade', fbalpha2012_cps1: 'arcade', fbalpha2012_cps2: 'arcade', mame2003_plus: 'arcade',
  };

  const own = (object, key) => (Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined);

  // The name of a core's layout, which a phone as a controller is told (1.3b).
  function nameFor(core) {
    return [core, own(CORES, core)].find((name) => name !== undefined && own(LAYOUTS, name)) || 'snes';
  }

  const layoutFor = (core) => LAYOUTS[nameFor(core)]();

  // How far up the buttons reach, in --u: held upright, the game stands above.
  function heightOf(layout) {
    return Math.max(...layout.map((entry) => -Number(/^calc\((-\d+)/.exec(entry.top)?.[1] || 0)));
  }

  // layout: the game's buttons, or null (a demo game has none, but a pause
  // button all the same). onChange(on) hears each change.
  function install({ win, doc, layout = null, onChange = () => {} }) {
    const body = doc.body;
    let on = false;
    if (layout) body.style.setProperty('--pad-height', String(heightOf(layout)));

    const gamepads = () => {
      try {
        return [...(win.navigator?.getGamepads?.() || [])].filter(Boolean);
      } catch (error) {
        return [];
      }
    };

    function set(next) {
      if (on === next) return;
      on = next;
      body.classList.toggle('touch', on);
      onChange(on);
      // The picture's room changes: the core reads it on a resize.
      win.dispatchEvent?.(new win.Event('resize'));
      if (on) watchGamepads();
    }

    function watchGamepads() {
      if (!on) return;
      if (gamepads().some((pad) => pad.buttons.some((entry) => entry.pressed))) {
        set(false);
        return;
      }
      win.requestAnimationFrame?.(watchGamepads);
    }

    win.addEventListener('touchstart', () => set(true), { capture: true, passive: true });
    win.addEventListener('keydown', () => set(false), true);
    if (win.matchMedia?.('(pointer: coarse)').matches && gamepads().length === 0) set(true);

    return Object.freeze({
      isOn: () => on,
      // Before the game runs there is nothing to press.
      gameStarted: () => body.classList.toggle('playing', true),
    });
  }

  return Object.freeze({ layoutFor, nameFor, heightOf, install, SYSTEMS: Object.freeze(Object.keys(LAYOUTS)) });
}));
