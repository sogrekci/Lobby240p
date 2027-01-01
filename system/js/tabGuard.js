// One active launcher tab. The launcher saves the collections as a whole
// document, so an older tab still open would write its stale copy
// over what a newer tab saved. A launcher tab announces itself on a
// BroadcastChannel when it loads; every older tab then stops saving and
// shows "OPEN IN ANOTHER TAB" (launcher.js), until it is reloaded and so
// becomes the newest tab itself. The player window does not take part.
// Another browser (or 127.0.0.1 next to localhost) shares no channel: both
// stay in use, and the server's revision check (If-Match, 412) stops a page
// that would save stale collections.
(function exposeTabGuard(root) {
  'use strict';

  const CHANNEL_NAME = 'lobby240p-launcher';

  // BroadcastChannelImpl: the browser's BroadcastChannel; without one (very
  // old browsers) the tab simply stays active.
  function createTabGuard({ BroadcastChannelImpl = null } = {}) {
    let active = true;
    let channel = null;
    const listeners = [];

    // Listeners run while the tab still counts as active, so a save that
    // was only scheduled can still be sent.
    function deactivate() {
      if (!active) return;
      for (const listener of listeners.splice(0)) {
        try { listener(); } catch (error) { console.error('Tab guard listener failed:', error); }
      }
      active = false;
      try { channel?.close(); } catch (error) { /* already closed */ }
      channel = null;
    }

    if (typeof BroadcastChannelImpl === 'function') {
      try {
        channel = new BroadcastChannelImpl(CHANNEL_NAME);
        // A channel never receives its own messages: any "opened" is a
        // newer launcher tab.
        channel.onmessage = (event) => {
          if (event?.data?.type === 'opened') deactivate();
        };
        channel.postMessage({ type: 'opened' });
      } catch (error) {
        channel = null;
      }
    }

    return Object.freeze({
      isActive: () => active,
      // The server refused a save because another tab or browser saved
      // since this page read the file: this page stops as if a newer tab
      // had opened.
      release: deactivate,
      // Runs fn when a newer tab opens (at once if one already has).
      onInactive(fn) {
        if (typeof fn !== 'function') return;
        if (active) listeners.push(fn);
        else fn();
      },
    });
  }

  const api = Object.freeze({ CHANNEL_NAME, createTabGuard });
  root.LobbyTabGuard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof globalThis !== 'undefined' ? globalThis : window));
