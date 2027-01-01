// The page that pairs a device on the home network (pair.html, 1.3): the code
// from the server's screen is typed on the numbers shown (touch, mouse,
// keyboard or gamepad), or comes with the QR code in the address's fragment,
// which is not sent to the server. Once paired, the launcher opens.
(function initPairPageModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.start(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPairPageApi() {
  'use strict';

  const DIGITS = 6;
  const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'DEL'];
  const HELP = 'Type the code from the computer: SETTINGS → HOME NETWORK → PAIR A DEVICE.';

  function messageFor({ code, triesLeft } = {}) {
    if (code === 'wrong-code' && triesLeft > 0) return `Not the code on the screen. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`;
    if (code === 'wrong-code') return 'This code is used up. Choose SHOW CODE on the computer for a new one.';
    if (code === 'no-code') return 'The computer shows no code now. Choose SHOW CODE there first.';
    if (code === 'too-many') return 'Too many tries at once. Wait a moment.';
    if (code === 'full' || code === 'damaged') return 'The computer takes no new device. See HOME NETWORK there.';
    return 'The computer does not answer. Is Lobby240p running, and is this the same network?';
  }

  // An iPad's browser says that it is a Mac; only the page can tell. Else the
  // server names the device by its browser.
  function deviceName({ userAgent = '', maxTouchPoints = 0 } = {}) {
    if (!/Macintosh/.test(userAgent) || !(maxTouchPoints > 1)) return '';
    const browser = /CriOS|Chrome/.test(userAgent) ? 'Chrome' : /FxiOS|Firefox/.test(userAgent) ? 'Firefox' : /Edg/.test(userAgent) ? 'Edge' : 'Safari';
    return `iPad, ${browser}`;
  }

  // What is typed and said. send(code) resolves to null, or to what the
  // server refused with.
  function createEntry({ send, onPaired, onChange }) {
    const entry = { typed: '', busy: false, text: HELP, tone: null };
    async function submit() {
      entry.busy = true;
      Object.assign(entry, { text: 'Pairing…', tone: null });
      onChange(entry);
      let refused;
      try { refused = await send(entry.typed); } catch (error) { refused = {}; }
      if (!refused) {
        Object.assign(entry, { text: 'Paired. Opening Lobby240p…', tone: 'ok' }); // and stays busy
        onChange(entry);
        return onPaired();
      }
      Object.assign(entry, { typed: '', busy: false, text: messageFor(refused), tone: 'warn' });
      return onChange(entry);
    }
    function press(key) {
      if (entry.busy) return undefined;
      if (key === 'DEL') entry.typed = entry.typed.slice(0, -1);
      else if (key === 'CLEAR') entry.typed = '';
      else if (/^[0-9]$/.test(key) && entry.typed.length < DIGITS) entry.typed += key;
      if (entry.typed.length === DIGITS) return submit();
      return onChange(entry);
    }
    function use(code) {
      if (entry.busy || !/^[0-9]{6}$/.test(code)) return undefined;
      entry.typed = code;
      return submit();
    }
    return { entry, press, use };
  }

  const codeInFragment = (hash) => /^#pair=([0-9]{6})$/.exec(hash || '')?.[1] || null;

  function start(window) {
    const { document, navigator, location, history } = window;
    const help = document.getElementById('help');
    const boxes = document.getElementById('boxes');
    const pad = document.getElementById('pad');
    let selected = null; // shown once the arrows or a gamepad are used

    const send = async (code) => {
      const response = await window.fetch('/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name: deviceName(navigator) }),
      });
      return response.ok ? null : response.json();
    };
    const buttons = KEYS.map((key) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.textContent = key;
      if (key.length > 1) button.className = 'small';
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => pairing.press(key));
      pad.append(button);
      return button;
    });
    function draw(entry) {
      help.textContent = entry.text;
      help.className = `help${entry.tone ? ` is-${entry.tone}` : ''}`;
      boxes.setAttribute('aria-label', `${entry.typed.length} of ${DIGITS} numbers`);
      boxes.replaceChildren(...Array.from({ length: DIGITS }, (_, index) => {
        const box = document.createElement('i');
        box.textContent = entry.typed[index] || '';
        if (!entry.busy && index === entry.typed.length) box.className = 'next';
        return box;
      }));
      pad.classList.toggle('busy', entry.busy);
      buttons.forEach((button, index) => button.classList.toggle('selected', index === selected));
    }
    // The launcher is at the same address; this page is not kept behind it.
    const pairing = createEntry({ send, onPaired: () => location.replace('/'), onChange: draw });

    function move(dx, dy) {
      if (selected === null) selected = 4; // the middle
      else {
        const x = Math.max(0, Math.min(2, selected % 3 + dx));
        const y = Math.max(0, Math.min(3, Math.floor(selected / 3) + dy));
        selected = y * 3 + x;
      }
      draw(pairing.entry);
    }
    function pressSelected() {
      if (selected === null) move(0, 0);
      else pairing.press(KEYS[selected]);
    }
    const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key)) pairing.press(event.key);
      else if (event.key === 'Backspace') pairing.press('DEL');
      else if (event.key === 'Escape') pairing.press('CLEAR');
      else if (event.key === 'Enter' || event.key === ' ') pressSelected();
      else if (arrows[event.key]) move(...arrows[event.key]);
      else return;
      event.preventDefault();
    });
    window.LobbyGamepadNavigation?.create({
      actions: {
        onUp: () => move(0, -1),
        onDown: () => move(0, 1),
        onLeft: () => move(-1, 0),
        onRight: () => move(1, 0),
        onPrimary: pressSelected,
        onBack: () => pairing.press('DEL'),
      },
    }).start();

    // From the QR code; taken out of the address, as it is good only once.
    function useFragment() {
      const code = codeInFragment(location.hash);
      if (!code) return;
      history.replaceState(null, '', location.pathname);
      pairing.use(code);
    }
    window.addEventListener('hashchange', useFragment);
    draw(pairing.entry);
    // A paired device gets this page too when it comes from the http://
    // address: the browser takes that for another site and holds the cookie
    // back. This page's own requests carry it.
    window.fetch('/api/about').then((response) => response.ok, () => false).then((paired) => {
      if (paired) location.replace('/');
      else useFragment();
    });
  }

  return { start, createEntry, messageFor, deviceName, codeInFragment, KEYS, HELP };
});
