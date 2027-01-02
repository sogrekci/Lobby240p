// The only code that touches EmulatorJS internals (the controlled exception
// to "documented EmulatorJS options only": docs/decisions.md, Phase 5
// decision 6 and 5b decision 2). Everything here is feature-detected at call time: a missing
// function makes the matching capability false and the feature built on it
// is hidden or reports that it is unavailable. Written against the 4.2.3 source.
//
//   state      gameManager.getState() / loadState(bytes)   SAVE & EXIT, autosave, loading
//   screenshot takeScreenshot(source, format, upscale)      pictures in the save list
//              (4.2.3 hands EJS_onSaveState an undefined screenshot)
//   pause      pause() / play()                             game halted under menus
//   frames     gameManager.getFrameNum()                     CONTINUE waits for running frames
//   saveFile   getSaveFilePath(), FS, loadSaveFiles()       Import Save File from disk
//   storeSaves saveSaveFiles(), FS.syncfs()               the game's own saves written before
//                                                          the player closes (1.0.1)
//   gameSaves  FS.readFile(), stat(), …, startGame()      the game's own saves copied to disk and
//                                                          put back before it loads them (1.1)
//   arcade     Module.callMain(), FS.readdir()             arcade scores: the game is closed so the
//                                                          core writes them (1.1)
//   PSP        fileName, FS.open(), read(), readdir()      which save slots are the game's (1.1)
//   mount      on("exit"), FS.unmount()                   leaving the page keeps the stored saves (1.0.1)
//   core       getCore()                                   the core that runs, recorded with states
//   gamepads   gamepad.gamepads, gamepadSelection,         a pad connected before the game
//              updateGamepadLabels(), gamepad.listeners    starts gets a player (Phase 7.5a);
//                                                          events of a pad whose browser index
//                                                          is not its place in the list (7.5d)
//   players    gameManager.simulateInput(),                phones press buttons of players 1-4;
//              gamepadSelection                            no pad takes their places (1.3b)
//   disks      allSettings                                 a game of several discs starts (7.6a)
//   running    preGetSetting(), config, webgl2Enabled      what the performance readout shows (7.8a)
//   shader     changeSettingOption(), settings,            the shader changed while the game
//              saveSettings(), config.shaders              stands still (1.1)
//   cheats     updateCheatUI(), cheats, resetCheat(),      cheats of the pause menu, never in
//              setCheat(), loadState()                     EmulatorJS's own list (1.2)
//   arcadeCheats getCoreOptions(), setVariable(),          FBNeo's cheats, which are core options (1.2)
//              changeSettingOption(), settings
//   redraw     paused, gameManager.toggleMainLoop()        one frame, so a paused game is drawn (1.1)
(function exposeEmulatorAdapter(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyEmulatorAdapter = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createEmulatorAdapterApi() {
  'use strict';

  const isFunction = (value) => typeof value === 'function';
  const isObject = (value) => value !== null && typeof value === 'object';

  // The longest an exit waits for the browser to store the game's saves.
  const STORE_SAVES_MS = 3000;

  // The longest a paused game runs for the one frame that draws it again
  // (a first use of a shader also compiles it).
  const REDRAW_MS = 2000;

  // Where EmulatorJS keeps every game's own saves, in the emulator's file system.
  const SAVES_FOLDER = '/data/saves';

  // Arcade games closed (or not closed after all) so far, by their EmulatorJS
  // instance: the player page has two adapters, and its exits can meet.
  const closedArcadeGames = new WeakSet();
  const failedArcadeGames = new WeakSet();

  // What the page's two adapters share about one EmulatorJS instance: the
  // frames a paused game runs to be drawn, and the shader last shown.
  const sharedStates = new WeakMap();
  function sharedState(ejs) {
    if (!sharedStates.has(ejs)) {
      sharedStates.set(ejs, { redraw: null, nextRedraw: null, drawing: false, held: false, missed: false, shader: undefined, watched: false, cheats: [], cheatsWatched: false, cheated: false, arcadeCheats: new Map() });
    }
    return sharedStates.get(ejs);
  }

  // getEmulator returns the EmulatorJS instance (window.EJS_emulator) or null.
  function create(getEmulator) {
    function emulator() {
      try {
        return getEmulator() || null;
      } catch (error) {
        return null;
      }
    }

    function manager() {
      return emulator()?.gameManager || null;
    }

    function capabilities() {
      const ejs = emulator();
      const gm = ejs?.gameManager;
      return {
        state: isFunction(gm?.getState) && isFunction(gm?.loadState),
        screenshot: isFunction(ejs?.takeScreenshot),
        pause: isFunction(ejs?.pause) && isFunction(ejs?.play),
        frames: isFunction(gm?.getFrameNum),
        saveFile: isFunction(gm?.getSaveFilePath) && isFunction(gm?.loadSaveFiles) &&
          isFunction(gm?.FS?.writeFile) && isFunction(gm?.FS?.analyzePath) && isFunction(gm?.FS?.mkdir),
        storeSaves: isFunction(gm?.saveSaveFiles) && isFunction(gm?.FS?.syncfs),
        gameSaves: isFunction(gm?.saveSaveFiles) && isFunction(gm?.getSaveFilePath) &&
          ['syncfs', 'analyzePath', 'mkdir', 'writeFile', 'readFile', 'stat'].every((name) => isFunction(gm?.FS?.[name])),
        core: isFunction(ejs?.getCore),
        shader: isFunction(ejs?.changeSettingOption) && isFunction(ejs?.enableShader) && isFunction(ejs?.saveSettings) &&
          isObject(ejs?.settings) && isObject(ejs?.config?.shaders) && ejs?.started === true,
        cheats: isFunction(ejs?.updateCheatUI) && Array.isArray(ejs?.cheats) && isFunction(gm?.resetCheat) &&
          isFunction(gm?.setCheat) && isFunction(gm?.loadState) && ejs?.started === true,
        arcadeCheats: isFunction(gm?.getCoreOptions) && isFunction(gm?.setVariable) && ejs?.started === true,
        gamepads: Array.isArray(ejs?.gamepad?.gamepads) && Array.isArray(ejs?.gamepadSelection) &&
          !!ejs.gamepad.listeners && typeof ejs.gamepad.listeners === 'object',
        players: isFunction(gm?.simulateInput) && ejs?.started === true,
      };
    }

    function needs(capability) {
      if (!capabilities()[capability]) throw new Error(`EmulatorJS does not provide "${capability}"`);
    }

    function getState() {
      needs('state');
      return manager().getState();
    }

    function loadState(bytes) {
      needs('state');
      manager().loadState(bytes);
    }

    // Resolves { bytes: Uint8Array, format } using EmulatorJS's own capture
    // settings, or null when screenshots are unavailable or fail.
    async function screenshot() {
      const ejs = emulator();
      if (!capabilities().screenshot) return null;
      try {
        const photo = ejs.capture?.photo || {};
        const result = await ejs.takeScreenshot(photo.source, photo.format, photo.upscale);
        const blob = result?.blob || result?.screenshot;
        if (!blob || !isFunction(blob.arrayBuffer)) return null;
        return { bytes: new Uint8Array(await blob.arrayBuffer()), format: result.format || 'png' };
      } catch (error) {
        return null;
      }
    }

    // Nothing runs before the game has started: EmulatorJS 4.2.3 counts itself
    // paused then, and its play() fails while the game still downloads.
    const canPause = () => capabilities().pause && emulator().started !== false;

    function pause() {
      if (canPause()) emulator().pause();
    }

    function resume() {
      if (!canPause()) return;
      Object.assign(sharedState(emulator()), { held: false, missed: false }); // it draws itself
      emulator().play();
    }

    // The game stays paused after an exit that was not one, under a question
    // or the LOAD STATE list (see holdRedraws): it is drawn if that was asked
    // for meanwhile.
    function allowRedraws() {
      const ejs = emulator();
      if (!ejs) return;
      const shared = sharedState(ejs);
      const { missed } = shared;
      Object.assign(shared, { held: false, missed: false });
      if (missed) redrawPaused();
    }

    // Frames the core has run, or null when unknown.
    function frameCount() {
      if (!capabilities().frames) return null;
      try {
        const frames = Number(manager().getFrameNum());
        return Number.isFinite(frames) ? frames : null;
      } catch (error) {
        return null;
      }
    }

    // The name of the core that runs (e.g. snes9x), or null.
    function coreName() {
      if (!capabilities().core) return null;
      try {
        const name = String(emulator().getCore());
        return /^[a-z0-9_]{1,40}$/.test(name) ? name : null;
      } catch (error) {
        return null;
      }
    }

    // EmulatorJS 4.2.3 keeps its pads in a compact list (gamepad.gamepads)
    // but looks a pad up there by the browser's gamepad index in its
    // connected, buttondown, buttonup and axischanged listeners. A pad whose
    // index is not its place in the list (Chrome gave an arcade stick index
    // 1 with nothing at 0) then fails the lookup with an error and all its
    // input is lost. The listeners are wrapped once, so they get the pad's
    // place in the list; "disconnected" searches by index and stays as it is.
    //
    // stickAsDpad (Phase 7.5d): on a system without an analog stick the
    // sticks also press the D-pad, so an arcade stick moves in its LS and RS
    // positions too (EmulatorJS maps the left stick to the analog stick,
    // which those cores ignore). The analog events still go through.
    const aligned = new WeakSet();
    function alignGamepadEvents({ stickAsDpad = false } = {}) {
      if (!capabilities().gamepads) return false;
      const handler = emulator().gamepad;
      if (aligned.has(handler)) return true;
      const originals = {};
      for (const name of ['connected', 'buttondown', 'buttonup', 'axischanged']) {
        const original = handler.listeners[name];
        if (!isFunction(original)) continue;
        originals[name] = original;
        handler.listeners[name] = (event) => {
          const place = handler.gamepads.findIndex((pad) => pad && pad.index === event?.gamepadIndex);
          const translated = place >= 0 ? { ...event, gamepadIndex: place } : event;
          const result = original(translated);
          if (name === 'axischanged' && stickAsDpad) stickToDpad(translated, event.gamepadIndex, originals);
          return result;
        };
      }
      // The pad is still in EmulatorJS's list here: what its sticks hold is
      // let go, or the direction stays pressed in the game.
      const disconnected = handler.listeners.disconnected;
      if (stickAsDpad && isFunction(disconnected)) {
        handler.listeners.disconnected = (event) => {
          const place = handler.gamepads.findIndex((pad) => pad && pad.index === event?.gamepadIndex);
          if (place >= 0) holdDirections(place, event.gamepadIndex, {}, originals);
          sticks.delete(event?.gamepadIndex);
          return disconnected(event);
        };
      }
      aligned.add(handler);
      return true;
    }

    const STICK_AXES = Object.freeze({
      LEFT_STICK_X: ['left', 'right'], LEFT_STICK_Y: ['up', 'down'],
      RIGHT_STICK_X: ['left', 'right'], RIGHT_STICK_Y: ['up', 'down'],
    });
    const DPAD = Object.freeze({
      up: [12, 'DPAD_UP'], down: [13, 'DPAD_DOWN'], left: [14, 'DPAD_LEFT'], right: [15, 'DPAD_RIGHT'],
    });
    const STICK_THRESHOLD = 0.5;
    // What each pad's stick axes point at, { axis: direction }, by the
    // browser's index: a pad's place in EmulatorJS's list changes when
    // another one leaves.
    const sticks = new Map();

    function stickToDpad(event, padIndex, originals) {
      const directions = STICK_AXES[event?.axis];
      if (!directions) return;
      const value = Number(event.value) || 0;
      const next = value <= -STICK_THRESHOLD ? directions[0] : value >= STICK_THRESHOLD ? directions[1] : null;
      holdDirections(event.gamepadIndex, padIndex, { ...sticks.get(padIndex), [event.axis]: next }, originals);
    }

    // Sends the D-pad presses and releases between what the pad's sticks held
    // and what they hold now. A direction both sticks hold is pressed once and
    // let go with the last of them.
    function holdDirections(place, padIndex, held, originals) {
      const before = new Set(Object.values(sticks.get(padIndex) || {}).filter(Boolean));
      const after = new Set(Object.values(held).filter(Boolean));
      sticks.set(padIndex, held);
      const send = (type, direction) => originals[type]?.({
        type, index: DPAD[direction][0], label: DPAD[direction][1], gamepadIndex: place,
      });
      for (const direction of before) if (!after.has(direction)) send('buttonup', direction);
      for (const direction of after) if (!before.has(direction)) send('buttondown', direction);
    }

    // EmulatorJS 4.2.3 registers its "gamepad connected" listener after the
    // first poll of its GamepadHandler, so a pad the page already sees when
    // the emulator starts (a game started with the pad) is never given a
    // player, and EmulatorJS ignores every input of it. Gives each such pad
    // the first free player, as EmulatorJS would for a pad connected later.
    //
    // Then the pads new since the last call (all of them when the game
    // starts; in Safari, every pad at once when the first button is pressed
    // in the game, which EmulatorJS has just given players in the browser's
    // order) are ordered among the players they hold: those with the
    // standard mapping first (2026-12-06). The launcher and its pause menu
    // listen to the first of them, so it is player 1 rather than a pad shown
    // without a mapping (a Joy-Con in Safari, which has no Select). A pad
    // that already plays keeps its player. Run when the game starts and
    // just after a pad connects. Returns how many pads got a player.
    const seenPads = new Set();
    const PHONE = 'phone'; // in a pad's place: the player is a phone's
    function adoptGamepads() {
      if (!capabilities().gamepads) return 0;
      try {
        const ejs = emulator();
        const selection = ejs.gamepadSelection;
        let adopted = 0;
        for (const pad of ejs.gamepad.gamepads) {
          if (!pad || pad.id === undefined || pad.index === undefined) continue;
          const key = `${pad.id}_${pad.index}`;
          if (selection.includes(key)) continue;
          const free = selection.indexOf('');
          if (free < 0) break;
          selection[free] = key;
          adopted++;
        }
        let live = [];
        try { live = Array.from(ejs.gamepad.getGamepads?.() || []); } catch (error) { live = []; }
        const standard = (key) => live.some((pad) => pad && `${pad.id}_${pad.index}` === key && pad.mapping === 'standard');
        const fresh = selection.map((key, player) => ({ key, player })).filter(({ key }) => key && key !== PHONE && !seenPads.has(key));
        const ordered = [...fresh].sort((a, b) => (standard(b.key) - standard(a.key)) || (a.player - b.player));
        let moved = false;
        fresh.forEach(({ player }, place) => {
          if (selection[player] === ordered[place].key) return;
          selection[player] = ordered[place].key;
          moved = true;
        });
        for (const key of selection) if (key) seenPads.add(key);
        if ((adopted || moved) && isFunction(ejs.updateGamepadLabels)) ejs.updateGamepadLabels();
        return adopted;
      } catch (error) {
        return 0;
      }
    }

    // ---------- phones as controllers (1.3b) ----------

    // Keeps players (1-4) from the pads, those given before are free again. A
    // pad that has one of them moves to a free player. 4.2.0 has no places:
    // its pads are players in the browser's order.
    function reservePlayers(players) {
      const ejs = emulator();
      const selection = ejs?.gamepadSelection;
      if (!Array.isArray(selection)) return;
      const without = [];
      selection.forEach((key, place) => {
        const phone = players.includes(place + 1);
        if (phone && key && key !== PHONE) without.push(key);
        if (phone) selection[place] = PHONE;
        else if (key === PHONE) selection[place] = '';
      });
      for (const key of without) {
        const free = selection.indexOf('');
        if (free >= 0) selection[free] = key;
      }
      if (without.length && isFunction(ejs.updateGamepadLabels)) ejs.updateGamepadLabels();
    }

    // The players (1-4) the computer's own pads have.
    function padPlayers() {
      const ejs = emulator();
      const pads = ejs?.gamepad?.gamepads;
      if (!Array.isArray(pads)) return [];
      if (!Array.isArray(ejs.gamepadSelection)) return [1, 2, 3, 4].filter((player) => pads[player - 1]);
      const keys = pads.filter(Boolean).map((pad) => `${pad.id}_${pad.index}`);
      return [1, 2, 3, 4].filter((player) => keys.includes(ejs.gamepadSelection[player - 1]));
    }

    // What the phones hold now: "player:input".
    const pressed = new Map();

    // input: EmulatorJS's numbers, 0-15 buttons and 16-23 sticks (24 and up
    // are its own functions, such as loading a state).
    function pressFor(player, input, value) {
      if (!capabilities().players || ![1, 2, 3, 4].includes(player) || !(input >= 0 && input <= 23)) return false;
      if (value) pressed.set(`${player}:${input}`, [player, input]);
      else pressed.delete(`${player}:${input}`);
      manager().simulateInput(player - 1, input, value);
      return true;
    }

    function releasePlayers() {
      for (const [player, input] of [...pressed.values()]) pressFor(player, input, 0);
    }

    // EmulatorJS (4.2.0-4.2.3) maps buttons for player 1 alone: its defaults
    // give players 2-4 none, so the pad it hands player 2 moves nothing.
    // Gives each of them without a pad mapping a copy of player 1's default
    // pad mapping (`value2`), without its keys (`value`): the keyboard stays
    // player 1's. A player with a pad mapping of its own (set in EmulatorJS's
    // menu) keeps it. The defaults get the copy too, so the menu's Reset
    // keeps it. Run when the game starts: EmulatorJS has loaded the game's
    // saved settings by then, and drawn its controls menu, which is redrawn
    // so it shows the copy. Returns how many players got the copy.
    function sharePadControls() {
      try {
        const ejs = emulator();
        const first = ejs?.defaultControllers?.[0];
        if (!isObject(ejs?.controls) || !isObject(first)) return 0;
        const hasPad = (mapping) => isObject(mapping) &&
          Object.values(mapping).some((entry) => typeof entry?.value2 === 'string' && entry.value2 !== '');
        const padOnly = () => {
          const mapping = {};
          for (const [button, entry] of Object.entries(first)) {
            if (typeof entry?.value2 === 'string' && entry.value2 !== '') mapping[button] = { value2: entry.value2 };
          }
          return mapping;
        };
        let shared = 0;
        for (const player of [1, 2, 3]) {
          if (!hasPad(ejs.defaultControllers[player])) ejs.defaultControllers[player] = padOnly();
          if (hasPad(ejs.controls[player])) continue;
          ejs.controls[player] = padOnly();
          shared++;
        }
        if (shared && isFunction(ejs.checkGamepadInputs)) ejs.checkGamepadInputs();
        return shared;
      } catch (error) {
        return 0;
      }
    }

    // EmulatorJS 4.2.3 builds the disk menu of a game with several discs (a
    // playlist) before its settings menu, and choosing the first disc there
    // writes to allSettings, which only the settings menu creates: the game
    // fails to start. Made on "ready", before the game loads, it lets the game
    // start; the settings menu then makes its own. Returns whether it was
    // needed.
    function prepareDisksMenu() {
      const ejs = emulator();
      if (!ejs || ejs.allSettings) return false;
      ejs.allSettings = {};
      return true;
    }

    // EmulatorJS 4.2.3 picks the disc its disk menu shows as soon as it
    // builds the menu, right after the game starts (and again from its saved
    // settings): it calls setCurrentDisk even for the disc already in, which
    // opens and closes the tray while the PlayStation starts, and a game of
    // several discs stays on a black screen (Metal Gear Solid, Parasite Eve
    // II; 2026-12-06). Made on "ready", choosing the disc already in does
    // nothing; another disc still changes. Returns whether it was installed.
    const diskKeepers = new WeakSet();
    function keepCurrentDisk() {
      const ejs = emulator();
      if (!ejs || !isFunction(ejs.handleSpecialOptions) || diskKeepers.has(ejs.handleSpecialOptions)) return false;
      const original = ejs.handleSpecialOptions;
      const choose = function chooseOption(name, value) {
        if (name === 'disk') {
          try {
            const current = manager()?.getCurrentDisk?.();
            if (current !== undefined && current !== null && String(current) === String(value)) return undefined;
          } catch (error) {
            // Unknown: change it as EmulatorJS would.
          }
        }
        return original.call(this, name, value);
      };
      diskKeepers.add(choose);
      ejs.handleSpecialOptions = choose;
      return true;
    }

    // The shader of the running game, EmulatorJS's own menu included, or
    // undefined where it does not say (4.2.0 has no allSettings; there the
    // last one shown here counts, or the menu's choice).
    function shaderInUse(ejs) {
      return ejs.allSettings?.shader || sharedState(ejs).shader || ejs.settings?.shader || undefined;
    }

    // There, what is chosen in its menu afterwards must count as well.
    function watchShaderChoice(ejs) {
      const shared = sharedState(ejs);
      if (shared.watched || ejs.allSettings?.shader) return;
      shared.watched = true;
      const original = ejs.changeSettingOption;
      ejs.changeSettingOption = function changeOption(name, value, ...rest) {
        if (name === 'shader') shared.shader = value;
        return original.call(this, name, value, ...rest);
      };
    }

    // Shows the game with a shader ("none" for no shader), without saving
    // it: EmulatorJS's own saved choice stays. Returns whether it could.
    function showShader(name) {
      if (!capabilities().shader) return false;
      const ejs = emulator();
      if (name !== 'none' && !ejs.config.shaders[name]) return false;
      const value = name === 'none' ? 'disabled' : name;
      watchShaderChoice(ejs);
      ejs.changeSettingOption('shader', value, true); // true: not a choice to save
      return true;
    }

    // Takes back a shader chosen in EmulatorJS's own menu, which it keeps for
    // the game in the browser and which would win over player.shader.
    // Returns a function that puts it back (unless another one was chosen
    // there meanwhile), or null when there was none.
    function forgetSavedShader() {
      if (!capabilities().shader) return null;
      const ejs = emulator();
      const { shader } = ejs.settings;
      if (shader === undefined) return null;
      delete ejs.settings.shader;
      ejs.saveSettings();
      return () => {
        if (ejs.settings.shader !== undefined) return;
        ejs.settings.shader = shader;
        ejs.saveSettings();
      };
    }

    // A paused game draws nothing: a new shader does not show, and a window
    // of another size leaves the picture black. One frame runs; the game then
    // stands still again, unless it was resumed meanwhile. One frame at a
    // time, for both adapters of the page; the calls that come during one
    // share the next. Does nothing while the game runs, nor from the moment
    // its saves are stored for an exit until it is gone back to.
    function redrawPaused() {
      const ejs = emulator();
      if (!ejs) return Promise.resolve();
      const shared = sharedState(ejs);
      const start = () => {
        shared.nextRedraw = null;
        shared.redraw = runOneFrame(shared).catch(() => {}).then(() => { shared.redraw = null; });
        return shared.redraw;
      };
      if (shared.nextRedraw) return shared.nextRedraw;
      if (!shared.redraw) return start();
      shared.nextRedraw = shared.redraw.then(start);
      return shared.nextRedraw;
    }

    async function runOneFrame(shared) {
      const ejs = emulator();
      const gm = manager();
      if (shared.held) shared.missed = true;
      if (shared.held || !ejs?.paused || ejs.started !== true || !capabilities().frames || !isFunction(gm?.toggleMainLoop)) return;
      const from = frameCount();
      const until = Date.now() + REDRAW_MS;
      gm.toggleMainLoop(1);
      shared.drawing = true;
      try {
        while (ejs.paused && !shared.held && frameCount() === from && Date.now() < until) {
          await new Promise((resolve) => setTimeout(resolve, 4));
        }
      } finally {
        shared.drawing = false;
        if (ejs.paused && !shared.held) gm.toggleMainLoop(0);
      }
    }

    // The game is about to leave: a frame on its way stops at once (it is
    // drawn after all when the game is not left), and no other one runs: the
    // state is taken, and an arcade game is unloaded for its scores.
    function holdRedraws() {
      const ejs = emulator();
      if (!ejs) return;
      const shared = sharedState(ejs);
      if (shared.drawing && !shared.held && ejs.paused) {
        manager().toggleMainLoop(0);
        shared.missed = true;
      }
      shared.held = true;
    }

    // The threads, renderer and shader the game runs with, as EmulatorJS
    // decides them: a choice saved in its own menu, else the page's options
    // (4.2.3 reads "ejs_threads" this way before it loads the core, and needs
    // SharedArrayBuffer for threads); webgl2 is false when it loaded the
    // core's legacy (WebGL 1) build. Null when EmulatorJS is not there.
    function runningOptions() {
      const ejs = emulator();
      if (!ejs) return null;
      const saved = (name) => {
        try {
          return isFunction(ejs.preGetSetting) ? ejs.preGetSetting(name) : undefined;
        } catch (error) {
          return undefined;
        }
      };
      const threadsChoice = saved('ejs_threads');
      const threads = typeof globalThis.SharedArrayBuffer === 'function' &&
        (threadsChoice ? threadsChoice === 'enabled' : !!ejs.config?.threads);
      const shader = shaderInUse(ejs) || saved('shader') || ejs.config?.defaultOptions?.shader || 'disabled';
      return { threads, webgl2: !!(ejs.supportsWebgl2 && ejs.webgl2Enabled), shader: shader === 'disabled' ? 'none' : String(shader) };
    }

    function saveFileName() {
      if (!capabilities().saveFile) return '';
      try {
        return String(manager().getSaveFilePath()).split('/').pop() || '';
      } catch (error) {
        return '';
      }
    }

    function makeFolders(filePath) {
      const { FS } = manager();
      let dir = '';
      for (const part of filePath.split('/').slice(0, -1)) {
        if (!part) continue;
        dir += `/${part}`;
        if (!FS.analyzePath(dir).exists) FS.mkdir(dir);
      }
    }

    // Mirrors EmulatorJS's own Import Save File: write the file where the
    // core expects it, then reload save files.
    function importSaveFile(bytes) {
      needs('saveFile');
      const gm = manager();
      const filePath = String(gm.getSaveFilePath());
      makeFolders(filePath);
      if (gm.FS.analyzePath(filePath).exists && isFunction(gm.FS.unlink)) gm.FS.unlink(filePath);
      gm.FS.writeFile(filePath, bytes);
      gm.loadSaveFiles();
    }

    // Writes what the game itself saved (battery memory, memory cards) to the
    // browser's storage. EmulatorJS 4.2.3 does it only every 5 minutes and
    // when its page is left, which the in-page player's frame never is: it is
    // removed. Returns a promise of true (stored) or false, or null when
    // there is nothing to wait for: no game has started, or EmulatorJS lacks
    // the functions.
    function storeSaveFiles({ timeoutMs = STORE_SAVES_MS } = {}) {
      if (!capabilities().storeSaves || emulator().started === false) return null;
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        const done = (stored) => {
          clearTimeout(timer);
          resolve(stored);
        };
        try {
          const gm = manager();
          holdRedraws();
          closeArcadeGame();
          const written = !failedArcadeGames.has(emulator()); // false: the scores are lost
          gm.saveSaveFiles(); // the core's memory to its file
          gm.FS.syncfs(false, (error) => done(written && !error)); // the file to the browser's storage
        } catch (error) {
          done(false);
        }
      });
    }

    // EmulatorJS 4.2.3 leaves its page (a closed popup, a reload) by writing
    // the game's saves and taking /data/saves out of the file system at once.
    // The write to the browser's storage runs after that, finds an empty
    // folder and deletes the stored saves of EVERY game (2026-12-13). The
    // folder stays in place, so the same write stores them instead; the page
    // is going anyway. Made on "ready", for the exit of a game that fails to
    // start, and again when the game starts. Returns whether the folder is
    // kept now (false before the file system exists).
    const exitKeepers = new WeakSet();
    const mountKeepers = new WeakSet();
    function keepSavesMounted() {
      const ejs = emulator();
      if (!ejs) return false;
      if (isFunction(ejs.on) && !exitKeepers.has(ejs)) {
        exitKeepers.add(ejs);
        ejs.on('exit', () => {
          keepSavesMounted();
          closeArcadeGame();
        });
      }
      const fs = manager()?.FS;
      if (!isFunction(fs?.unmount)) return false;
      if (mountKeepers.has(fs.unmount)) return true;
      const original = fs.unmount;
      const unmount = function unmountOthers(folder, ...rest) {
        if (folder === SAVES_FOLDER) return undefined;
        return original.call(this, folder, ...rest);
      };
      mountKeepers.add(unmount);
      fs.unmount = unmount;
      return true;
    }

    // Runs prepare() after EmulatorJS has read the browser's storage and
    // downloaded the game, and before the core loads it. EmulatorJS does not
    // wait for its own events there, so its startGame is wrapped. Made on
    // "ready". Returns whether it was installed.
    const startWaiters = new WeakSet();
    function beforeStart(prepare) {
      const ejs = emulator();
      if (!ejs || !isFunction(ejs.startGame) || startWaiters.has(ejs.startGame)) return false;
      const original = ejs.startGame;
      const start = function startPrepared(...args) {
        return Promise.resolve()
          .then(prepare)
          .catch((error) => console.error('Preparing the game failed:', error))
          .then(() => original.apply(this, args));
      };
      startWaiters.add(start);
      ejs.startGame = start;
      return true;
    }

    // ---------- cheats (1.2) ----------

    // The codes that are on, in place of those before. They are given to the
    // core beside EmulatorJS's own list (the codes typed into its menu), not
    // through it: it keeps its list in the browser and would switch ours on
    // again at the next start.
    function setCheats(codes) {
      needs('cheats');
      const ejs = emulator();
      sharedState(ejs).cheats = [...codes];
      watchCheats(ejs);
      ejs.updateCheatUI();
    }

    // EmulatorJS clears every cheat when it draws its list again, and some
    // cores (DS, PSP) lose them with a loaded state: ours come back after both.
    const CHEATS_AFTER_LOAD_MS = [400, 1500];
    function watchCheats(ejs) {
      const shared = sharedState(ejs);
      if (shared.cheatsWatched) return;
      shared.cheatsWatched = true;
      const gm = ejs.gameManager;
      // Codes typed into EmulatorJS's menu earlier are on from the start.
      if (ejs.cheats.some((cheat) => cheat.checked)) shared.cheated = true;
      const { setCheat } = gm;
      gm.setCheat = function setAndNoteCheat(index, on, ...rest) {
        if (on) shared.cheated = true;
        return setCheat.call(this, index, on, ...rest);
      };
      const { updateCheatUI } = ejs;
      ejs.updateCheatUI = function updateAllCheats(...args) {
        const result = updateCheatUI.apply(this, args);
        shared.cheats.forEach((code, index) => gm.setCheat(ejs.cheats.length + index, true, code));
        return result;
      };
      const { loadState: load } = gm;
      gm.loadState = function loadStateAndCheats(...args) {
        const result = load.apply(this, args);
        if (shared.cheats.length) for (const ms of CHEATS_AFTER_LOAD_MS) setTimeout(() => ejs.updateCheatUI(), ms);
        return result;
      };
    }

    // The same for FBNeo's, which its menu can switch on as well.
    function watchArcadeCheats(ejs) {
      const shared = sharedState(ejs);
      if (shared.arcadeWatched) return;
      shared.arcadeWatched = true;
      const gm = ejs.gameManager;
      const { setVariable } = gm;
      gm.setVariable = function setAndNoteVariable(key, value, ...rest) {
        if (!shared.cheated && String(key).startsWith('fbneo-cheat-') &&
            arcadeCheats().some((cheat) => cheat.key === key && cheat.values[0] !== value)) shared.cheated = true;
        return setVariable.call(this, key, value, ...rest);
      };
    }

    // From the game's start on, every cheat that is switched on counts, those
    // of EmulatorJS's own menu too.
    function noteCheats() {
      const can = capabilities();
      if (can.cheats) watchCheats(emulator());
      if (can.arcadeCheats) watchArcadeCheats(emulator());
    }

    // Whether a cheat was on at any time in this play, or a state made with
    // one was loaded (markCheated): its states are marked, and the scores of
    // an arcade game are not written (closeArcadeGame).
    function wasCheated() {
      const ejs = emulator();
      return !!ejs && sharedState(ejs).cheated;
    }

    function markCheated() {
      const ejs = emulator();
      if (ejs) sharedState(ejs).cheated = true;
    }

    // FBNeo's cheats: [{ key, name, values, value }], values such as
    // "1 - Enabled"; value is the one chosen, null for none. Their names have
    // _ for spaces.
    function arcadeCheats() {
      if (!capabilities().arcadeCheats) return [];
      const ejs = emulator();
      const cheats = [];
      for (const line of String(manager().getCoreOptions()).split('\n')) {
        const match = /^(fbneo-cheat-\d+-[^-|]+-([^|]+))(?:\|[^;]*)?; (.*)$/.exec(line);
        if (!match) continue;
        const [, key, name, values] = match;
        cheats.push({ key, name, values: values.split('|'), value: ejs.settings?.[key] ?? sharedState(ejs).arcadeCheats.get(key) ?? null });
      }
      return cheats;
    }

    // Shown in EmulatorJS's own menu too, but not kept for the next start.
    function setArcadeCheat(key, value) {
      needs('arcadeCheats');
      const ejs = emulator();
      if (isFunction(ejs.changeSettingOption)) ejs.changeSettingOption(key, value, true);
      manager().setVariable(key, value);
      sharedState(ejs).arcadeCheats.set(key, value);
      if (ejs.settings && key in ejs.settings) {
        delete ejs.settings[key];
        if (isFunction(ejs.saveSettings)) ejs.saveSettings();
      }
    }

    // Cheats are off at every start: one chosen in EmulatorJS's own menu last
    // time was kept by it.
    function clearArcadeCheats() {
      for (const { key, values, value } of arcadeCheats()) if (value !== null) setArcadeCheat(key, values[0]);
    }

    // The game's own save files by their path under /data/saves. A file:
    // { bytes, savedAt } or null when there is none.
    function readSaveFile(name) {
      const { FS } = manager();
      const filePath = `${SAVES_FOLDER}/${name}`;
      if (!FS.analyzePath(filePath).exists) return null;
      return { bytes: new Uint8Array(FS.readFile(filePath)), savedAt: new Date(FS.stat(filePath).mtime).getTime() };
    }

    function writeSaveFile(name, bytes) {
      needs('gameSaves');
      const filePath = `${SAVES_FOLDER}/${name}`;
      makeFolders(filePath);
      manager().FS.writeFile(filePath, bytes);
    }

    // ---------- arcade (the fbneo core) ----------

    // It writes fbneo/<game>.hi (scores), .nv and .fs (the board's memory)
    // beside the file EmulatorJS names, which never exists. The place is
    // asked for while the game is there: closing it changes the answer.
    let arcadeFiles = null; // { dir, prefix }

    const isArcade = () => coreName() === 'fbneo';

    function arcadePlace() {
      if (!arcadeFiles && emulator()?.started && !closedArcadeGames.has(emulator())) {
        const match = String(manager().getSaveFilePath()).match(/^\/data\/saves\/(.+)\/([^/]+)\.[^./]+$/);
        if (match) arcadeFiles = { dir: `${match[1]}/fbneo`, prefix: `${match[2]}.` };
      }
      return arcadeFiles;
    }

    // Tells the core where the games keep their scores; before it starts.
    function writeHiscoreDat(bytes) {
      makeFolders('/fbneo/hiscore.dat');
      manager().FS.writeFile('/fbneo/hiscore.dat', bytes);
    }

    // The arcade games' cheats: the core reads <game>.ini when it starts and
    // makes a core option of each. files: [{ name, text }].
    function writeCheatFiles(files) {
      for (const { name, text } of files) {
        const filePath = `/fbneo/cheats/${name}`;
        makeFolders(filePath);
        manager().FS.writeFile(filePath, text);
      }
    }

    // The core writes those files only when its game is unloaded, for which
    // EmulatorJS has no command. Starting the core's program again without a
    // game does it (about 0.05 s, whatever the game's size; 2026-12-13).
    // Only before the player closes: the game is gone after it. Once per
    // game, whichever adapter of the page asks. Without the command the game
    // goes on and its scores count as not stored. Not after a cheat: then
    // nothing is written, and the scores from before this play stay.
    function closeArcadeGame() {
      const ejs = emulator();
      if (!ejs?.started || closedArcadeGames.has(ejs) || !isArcade() || wasCheated()) return;
      if (!isFunction(ejs.Module?.callMain)) {
        failedArcadeGames.add(ejs);
        return;
      }
      try {
        arcadePlace();
        closedArcadeGames.add(ejs);
        ejs.Module.callMain([]);
      } catch (error) {
        failedArcadeGames.add(ejs);
        console.error('The arcade game could not be closed:', error);
      }
    }

    // Whether the game was unloaded for its scores: it cannot be resumed.
    function isGameClosed() {
      const ejs = emulator();
      return !!ejs && closedArcadeGames.has(ejs);
    }

    function arcadeSaveFiles(place = arcadePlace()) {
      const { FS } = manager();
      const dir = place && `${SAVES_FOLDER}/${place.dir}`;
      if (!place || !isFunction(FS.readdir) || !FS.analyzePath(dir).exists) return [];
      return FS.readdir(dir).filter((name) => name.startsWith(place.prefix)).sort()
        .map((name) => ({ name: `${place.dir}/${name}`, ...readSaveFile(`${place.dir}/${name}`) }));
    }

    // Before the game starts its place is known from a copy's file names. A
    // copy of one file must not hide the others the browser has.
    function arcadeFilesBeside(names) {
      const match = /^(.+)\/([^/]+\.)[^./]+$/.exec(names[0] || '');
      return match ? arcadeSaveFiles({ dir: match[1], prefix: match[2] }) : [];
    }

    // ---------- PSP (the ppsspp core) ----------

    // All games share PSP/SAVEDATA/, a folder per save slot whose name begins
    // with a game's code: ULUS10225Settings/PARAM.SFO. This game's codes are
    // the one on its disc (read from an ISO), those in its copies, and any
    // whose folder changed since it started (other disc formats): against a
    // list of the files made then, not by the clock, which can be set back.
    const PSP_SAVES = 'PPSSPP/PSP/SAVEDATA';
    const pspCodes = new Set();
    let pspAtStart = null; // Map: file → its time

    const isPsp = () => coreName() === 'ppsspp';
    const pspCode = (folder) => /^[A-Z]{4}\d{5}/.exec(folder)?.[0] || null;

    // "ULUS-10225|…" in the ISO's volume descriptor.
    function readDiscCode() {
      const { FS } = manager();
      const disc = `/${emulator().fileName}`;
      if (![FS.open, FS.read, FS.close].every(isFunction) || !FS.analyzePath(disc).exists) return null;
      const stream = FS.open(disc, 'r');
      try {
        const bytes = new Uint8Array(10);
        FS.read(stream, bytes, 0, bytes.length, 0x8373);
        return pspCode(String.fromCharCode(...bytes).replace('-', ''));
      } finally {
        FS.close(stream);
      }
    }

    function pspSaveFiles() {
      const { FS } = manager();
      const root = `${SAVES_FOLDER}/${PSP_SAVES}`;
      if (!isFunction(FS.readdir) || !FS.analyzePath(root).exists) {
        pspAtStart ||= new Map();
        return [];
      }
      const files = [];
      for (const folder of FS.readdir(root).filter(pspCode).sort()) {
        const found = FS.readdir(`${root}/${folder}`).filter((name) => name !== '.' && name !== '..').sort()
          .map((name) => ({ name: `${PSP_SAVES}/${folder}/${name}`, ...readSaveFile(`${PSP_SAVES}/${folder}/${name}`) }));
        if (pspAtStart && found.some((file) => pspAtStart.get(file.name) !== file.savedAt)) pspCodes.add(pspCode(folder));
        files.push(...found);
      }
      pspAtStart ||= new Map(files.map((file) => [file.name, file.savedAt]));
      return files.filter((file) => pspCodes.has(pspCode(file.name.slice(PSP_SAVES.length + 1))));
    }

    // ---------- any core ----------

    // Before the game starts: what the browser has of the game whose copy on
    // disk holds `names`.
    function browserSaveFiles(names) {
      needs('gameSaves');
      if (isArcade()) return arcadeFilesBeside(names);
      if (!isPsp()) return names.map((name) => ({ name, ...readSaveFile(name) })).filter((file) => file.bytes);
      try {
        pspCodes.add(readDiscCode());
      } catch (error) {
        console.error('The disc\'s code could not be read:', error);
      }
      for (const name of names) pspCodes.add(pspCode(name.slice(PSP_SAVES.length + 1)));
      pspCodes.delete(null);
      return pspSaveFiles();
    }

    // A PSP save slot goes with its last file.
    function removeSaveFile(name) {
      const { FS } = manager();
      const filePath = `${SAVES_FOLDER}/${name}`;
      if (!FS.analyzePath(filePath).exists) return;
      FS.unlink(filePath);
      const folder = filePath.slice(0, filePath.lastIndexOf('/'));
      if (isPsp() && FS.readdir(folder).length === 2) FS.rmdir(folder); // . and ..
    }

    // The running game's: the one file EmulatorJS names, or the arcade or
    // PSP core's. [{ name, bytes, savedAt }]
    function gameSaveFiles() {
      needs('gameSaves');
      if (isArcade()) return arcadeSaveFiles();
      if (isPsp()) return pspSaveFiles();
      return saveFileNames().map((name) => ({ name, ...readSaveFile(name) })).filter((file) => file.bytes);
    }

    // The names the running game will save under, also while it has no file
    // yet. PSP games name their own folders: none can be told.
    function saveFileNames() {
      needs('gameSaves');
      if (isPsp()) return [];
      if (isArcade()) {
        const place = arcadePlace();
        return place ? ['hi', 'nv', 'fs'].map((type) => `${place.dir}/${place.prefix}${type}`) : [];
      }
      const filePath = String(manager().getSaveFilePath());
      return filePath.startsWith(`${SAVES_FOLDER}/`) ? [filePath.slice(SAVES_FOLDER.length + 1)] : [];
    }

    // The name a save from before the ROM was renamed has for this one:
    // "Snes9x/Old.srm" is "Snes9x/New.srm". Known before the game starts, when
    // EmulatorJS cannot name the file yet. Arcade and PSP saves are not named
    // after the ROM's file.
    function renamedSaveFile(name) {
      const rom = String(emulator()?.fileName || '').split('/').pop().replace(/\.[^.]*$/, '');
      const match = /^(.+\/)?[^/]+(\.[^./]+)$/.exec(name);
      return !rom || !match || isArcade() || isPsp() ? name : `${match[1] || ''}${rom}${match[2]}`;
    }

    // The core's memory to its file; EmulatorJS's file system stores it in
    // the browser by itself.
    function flushSaveFiles() {
      needs('gameSaves');
      manager().saveSaveFiles();
    }

    return Object.freeze({ capabilities, getState, loadState, screenshot, pause, resume, holdRedraws, allowRedraws, frameCount, coreName, alignGamepadEvents, adoptGamepads, sharePadControls, reservePlayers, padPlayers, pressFor, releasePlayers, prepareDisksMenu, keepCurrentDisk, showShader, forgetSavedShader, redrawPaused, runningOptions, saveFileName, importSaveFile, storeSaveFiles, keepSavesMounted, beforeStart, browserSaveFiles, writeSaveFile, removeSaveFile, gameSaveFiles, saveFileNames, renamedSaveFile, flushSaveFiles, isArcade, isGameClosed, writeHiscoreDat, writeCheatFiles, setCheats, arcadeCheats, setArcadeCheat, clearArcadeCheats, noteCheats, wasCheated, markCheated });
  }

  return Object.freeze({ create });
}));
