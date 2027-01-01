// The page before a browser's warning (warning.html, 1.3): Lobby240p makes its
// own certificate for the home network, which no browser knows. This page
// comes over plain HTTP, says how to pass the warning in this browser, and
// goes on to the same address over HTTPS, with the QR code's fragment.
(function initWarningPageModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.start(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function createWarningPageApi() {
  'use strict';

  // The words on the browser's own buttons. Unknown ones get a hint.
  function stepsFor(userAgent, host) {
    const agent = String(userAgent || '');
    const other = { browser: 'The browser', steps: ['Choose Advanced or Details.', 'Choose to go on to this address.'] };
    if (/FxiOS|OPR|SamsungBrowser/.test(agent)) return other;
    if (/Edg/.test(agent)) return { browser: 'Edge', steps: ['Choose Advanced.', `Choose Continue to ${host}.`] };
    if (/Firefox/.test(agent)) return { browser: 'Firefox', steps: ['Choose Advanced.', 'Choose Accept the Risk and Continue.'] };
    if (/Chrome|CriOS/.test(agent)) return { browser: 'Chrome', steps: ['Choose Advanced.', `Choose Proceed to ${host}.`] };
    // The last step: an iPhone's Safari can stay on the warning without asking
    // the server for anything (docs/lessons-and-studies.md).
    if (/Safari/.test(agent)) return { browser: 'Safari', steps: ['Choose Show Details.', 'Choose visit this website.', 'Choose Visit Website.', 'If nothing happens, reload the page.'] };
    return other;
  }

  // The same port answers both; the address leaves out http's usual one.
  const secureAddress = ({ hostname, port, hash }) => `https://${hostname}:${port || 80}/${/^#pair=[0-9]{6}$/.test(hash || '') ? hash : ''}`;

  function start(window) {
    const { document, navigator, location } = window;
    const { browser, steps } = stepsFor(navigator.userAgent, location.hostname);
    document.getElementById('help').textContent = `${browser} will say that this connection is not private. That is expected: your computer made its own certificate. It asks once.`;
    document.getElementById('steps').replaceChildren(...steps.map((step) => {
      const item = document.createElement('li');
      item.textContent = step;
      return item;
    }));
    const go = document.getElementById('go');
    const aim = () => { go.href = secureAddress(location); };
    aim();
    window.addEventListener('hashchange', aim);
    go.focus({ preventScroll: true });
    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      go.click();
    });
    window.LobbyGamepadNavigation?.create({ actions: { onPrimary: () => go.click() } }).start();
  }

  return { start, stepsFor, secureAddress };
});
