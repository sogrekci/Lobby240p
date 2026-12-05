// Standard Gamepad API adapter for Lobby240p's launcher. This module only
// translates controller state into semantic callbacks; the launcher scripts
// remain the sole owner of systems, games, discovery, BIOS, popup, and
// persistence state.
(function initGamepadNavigationModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyGamepadNavigation = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createGamepadNavigationApi() {
  'use strict';

  const AXIS_THRESHOLD = 0.55;
  const REPEAT_DELAY_MS = 360;
  const REPEAT_INTERVAL_MS = 115;
  const HOLD_MS = 600;

  // The D-pad, the left stick and the right stick all steer (an arcade
  // stick's switch may send any of the three: DP, LS, RS).
  const DIRECTIONS = {
    up: { button: 12, axes: [1, 3], sign: -1, action: 'onUp' },
    down: { button: 13, axes: [1, 3], sign: 1, action: 'onDown' },
    left: { button: 14, axes: [0, 2], sign: -1, action: 'onLeft' },
    right: { button: 15, axes: [0, 2], sign: 1, action: 'onRight' },
  };

  const EDGE_BUTTONS = {
    primary: { button: 0, action: 'onPrimary' },
    back: { button: 1, action: 'onBack' },
    surprise: { button: 2, action: 'onSurprise' },
    favorite: { button: 3, action: 'onFavorite' },
    previousView: { button: 4, action: 'onPreviousView' },
    nextView: { button: 5, action: 'onNextView' },
    search: { button: 7, action: 'onSearch' },
    gameMenu: { button: 8, action: 'onGameMenu' },
    settings: { button: 9, action: 'onSettings' },
  };

  // Buttons with a tap and a hold action (HOLD_MS): the hold fires while the
  // button is still down; a release before that is the tap. holdStart and
  // holdEnd let the launcher draw the hold's progress.
  const HOLD_BUTTONS = {
    continue: {
      button: 6, tap: 'onContinue', hold: 'onSavePicker', holdStart: 'onContinueHoldStart', holdEnd: 'onContinueHoldEnd',
    },
  };

  function isPressed(button) {
    if (!button) return false;
    return button.pressed === true || Number(button.value) >= 0.5;
  }

  function readDirection(gamepad, definition, axisThreshold) {
    if (isPressed(gamepad?.buttons?.[definition.button])) return true;
    return definition.axes.some((index) => {
      const axis = Number(gamepad?.axes?.[index]);
      if (!Number.isFinite(axis)) return false;
      return definition.sign < 0 ? axis <= -axisThreshold : axis >= axisThreshold;
    });
  }

  // { up, down, left, right } of a gamepad: D-pad or either stick. The
  // player's pause menu reads it too (playerHost.js).
  function readDirections(gamepad, axisThreshold = AXIS_THRESHOLD) {
    const directions = {};
    for (const [name, definition] of Object.entries(DIRECTIONS)) {
      directions[name] = readDirection(gamepad, definition, axisThreshold);
    }
    return directions;
  }

  function readSnapshot(gamepad, axisThreshold) {
    const snapshot = {};
    for (const [name, definition] of Object.entries(DIRECTIONS)) {
      snapshot[name] = readDirection(gamepad, definition, axisThreshold);
    }
    for (const [name, definition] of Object.entries({ ...EDGE_BUTTONS, ...HOLD_BUTTONS })) {
      snapshot[name] = isPressed(gamepad?.buttons?.[definition.button]);
    }
    return snapshot;
  }

  function hasInput(snapshot) {
    return Object.values(snapshot).some(Boolean);
  }

  function createInputProcessor(actions = {}, options = {}) {
    const axisThreshold = Number.isFinite(options.axisThreshold)
      ? Math.max(0, Math.min(1, options.axisThreshold))
      : AXIS_THRESHOLD;
    const repeatDelay = Number.isFinite(options.repeatDelay)
      ? Math.max(0, options.repeatDelay)
      : REPEAT_DELAY_MS;
    const repeatInterval = Number.isFinite(options.repeatInterval)
      ? Math.max(1, options.repeatInterval)
      : REPEAT_INTERVAL_MS;
    const holdMs = Number.isFinite(options.holdMs) ? Math.max(0, options.holdMs) : HOLD_MS;

    let previous = {};
    let nextRepeat = {};
    let holds = {}; // name -> { since, fired }
    let awaitingNeutral = false;

    function reset(requireNeutral = true) {
      // A hold in progress ends without its tap or hold action.
      for (const name of Object.keys(holds)) {
        if (!holds[name].fired) actions[HOLD_BUTTONS[name].holdEnd]?.();
      }
      holds = {};
      previous = {};
      nextRepeat = {};
      awaitingNeutral = requireNeutral;
    }

    function update(gamepad, timestamp = 0, blocked = false) {
      const now = Number.isFinite(timestamp) ? timestamp : 0;
      const snapshot = readSnapshot(gamepad, axisThreshold);

      if (blocked) {
        reset(true);
        return;
      }

      if (awaitingNeutral) {
        if (!hasInput(snapshot)) awaitingNeutral = false;
        previous = snapshot;
        return;
      }

      for (const [name, definition] of Object.entries(DIRECTIONS)) {
        const pressed = snapshot[name];
        // A held direction's repeats say so ({ repeat: true }): holding ↑ ↓
        // jumps by letter after a while (listView.js).
        if (pressed && !previous[name]) {
          actions[definition.action]?.({ repeat: false });
          nextRepeat[name] = now + repeatDelay;
        } else if (pressed && now >= (nextRepeat[name] ?? Infinity)) {
          actions[definition.action]?.({ repeat: true });
          nextRepeat[name] = now + repeatInterval;
        } else if (!pressed) {
          delete nextRepeat[name];
        }
      }

      for (const [name, definition] of Object.entries(EDGE_BUTTONS)) {
        if (snapshot[name] && !previous[name]) actions[definition.action]?.();
      }
      for (const [name, definition] of Object.entries(HOLD_BUTTONS)) {
        const hold = holds[name];
        if (snapshot[name] && !previous[name]) {
          holds[name] = { since: now, fired: false };
          actions[definition.holdStart]?.();
        } else if (snapshot[name] && hold && !hold.fired && now - hold.since >= holdMs) {
          hold.fired = true;
          actions[definition.holdEnd]?.();
          actions[definition.hold]?.();
        } else if (!snapshot[name] && hold) {
          delete holds[name];
          if (!hold.fired) {
            actions[definition.holdEnd]?.();
            actions[definition.tap]?.();
          }
        }
      }

      previous = snapshot;
    }

    return { update, reset };
  }

  function create(options = {}) {
    const hostWindow = options.window || (typeof window !== 'undefined' ? window : null);
    const navigatorApi = options.navigator || hostWindow?.navigator || null;
    const requestFrame = options.requestAnimationFrame || hostWindow?.requestAnimationFrame?.bind(hostWindow);
    const cancelFrame = options.cancelAnimationFrame || hostWindow?.cancelAnimationFrame?.bind(hostWindow);
    const processor = createInputProcessor(options.actions, options);

    let started = false;
    let suspended = false;
    let frameId = null;
    let activeIndex = null;

    function standardPads() {
      let pads = [];
      try { pads = Array.from(navigatorApi?.getGamepads?.() || []); } catch (error) { return []; }
      return pads
        .filter((pad) => pad && pad.connected !== false && pad.mapping === 'standard')
        .sort((a, b) => a.index - b.index);
    }

    function schedule() {
      if (!started || suspended || frameId !== null || typeof requestFrame !== 'function') return;
      if (standardPads().length === 0) return;
      frameId = requestFrame(poll);
    }

    function poll(timestamp) {
      frameId = null;
      if (!started || suspended) return;
      const pad = standardPads()[0] || null;
      if (!pad) {
        activeIndex = null;
        processor.reset(true);
        return;
      }
      if (activeIndex !== pad.index) {
        activeIndex = pad.index;
        processor.reset(true);
      }
      processor.update(pad, timestamp, options.isBlocked?.() === true);
      schedule();
    }

    function handleConnectionChange() {
      const next = standardPads()[0] || null;
      if (!next || next.index !== activeIndex) {
        activeIndex = next?.index ?? null;
        processor.reset(true);
      }
      schedule();
    }

    function start() {
      if (started) return;
      started = true;
      suspended = false;
      hostWindow?.addEventListener?.('gamepadconnected', handleConnectionChange);
      hostWindow?.addEventListener?.('gamepaddisconnected', handleConnectionChange);
      const pad = standardPads()[0] || null;
      activeIndex = pad?.index ?? null;
      processor.reset(false);
      schedule();
    }

    function suspend() {
      suspended = true;
      if (frameId !== null && typeof cancelFrame === 'function') cancelFrame(frameId);
      frameId = null;
      processor.reset(true);
    }

    function resume() {
      if (!started) return;
      suspended = false;
      activeIndex = standardPads()[0]?.index ?? null;
      processor.reset(true);
      schedule();
    }

    function destroy() {
      suspend();
      started = false;
      hostWindow?.removeEventListener?.('gamepadconnected', handleConnectionChange);
      hostWindow?.removeEventListener?.('gamepaddisconnected', handleConnectionChange);
      activeIndex = null;
    }

    return { start, suspend, resume, destroy };
  }

  return {
    AXIS_THRESHOLD,
    REPEAT_DELAY_MS,
    REPEAT_INTERVAL_MS,
    HOLD_MS,
    readDirections,
    createInputProcessor,
    create,
  };
});
