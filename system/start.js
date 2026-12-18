// Starts Lobby240p (1.1): the start scripts run this. It starts the server
// of the version chosen in runtime/lobby240p/ (versions.js), else of this
// folder, and starts it again when the server asks for it with its exit
// code (after an update, or going back to an earlier version). A chosen
// version that stops before it answers, or does not answer in time, is left
// for the one before it, in the end this folder's own, so a broken update
// cannot keep Lobby240p from starting.

const path = require('path');
const { spawn } = require('child_process');
const { EXIT_RESTART, EXIT_PORT_IN_USE, chosenVersion, versionBefore, versionDir } = require('./versions');

const ROOT = path.resolve(__dirname, '..');
// Far longer than a start takes, also from a slow drive.
const START_TIMEOUT_MS = 60000;
const SIGNALS = Object.freeze({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129 });

let child = null;
let stopping = null;

// failed: the version asked for that did not start, when this one starts in
// its place.
function start(version, { openBrowser, failed = '' }) {
  const appDir = version ? versionDir(ROOT, version) : ROOT;
  let listening = false;
  child = spawn(process.execPath, [path.join(appDir, 'system', 'server.js')], {
    // The channel (ipc) says when the server listens, and lets the server
    // stop when this process is gone.
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: {
      ...process.env,
      LOBBY240P_STARTER: '1',
      LOBBY240P_OPEN_BROWSER: openBrowser ? '1' : '0',
      LOBBY240P_FAILED_VERSION: failed,
    },
  });
  let late = null;
  child.on('message', (message) => {
    // Too late once it is being stopped: the message may still be on its way.
    if (message?.type === 'listening' && !late) listening = true;
  });

  const timer = version && setTimeout(() => {
    if (listening) return;
    late = new Error(`no answer for ${START_TIMEOUT_MS / 1000} seconds`);
    child.kill('SIGKILL'); // it may not be able to react to another one
  }, START_TIMEOUT_MS);

  let ended = false;
  const end = (code, signal, error) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    if (stopping) process.exit(SIGNALS[stopping]);
    if (listening && code === EXIT_RESTART) {
      console.log('Lobby240p starts again…');
      start(chosenVersion(ROOT), { openBrowser: false });
    } else if (version && !listening && code !== EXIT_PORT_IN_USE) {
      const before = versionBefore(ROOT, version);
      console.error(`Lobby240p ${version} did not start${error ? ` (${error.message})` : ''}; starting ${before || 'the version in this folder'} instead.`);
      start(before, { openBrowser, failed: failed || version });
    } else {
      if (error) console.error(`Lobby240p could not start: ${error.message}`);
      process.exit(signal || code === null ? 1 : code);
    }
  };
  child.on('error', (error) => end(null, null, error));
  child.on('exit', (code, signal) => end(code, signal, late));
}

// Ctrl+C reaches the server by itself; a signal sent to this process alone
// is passed on.
for (const signal of Object.keys(SIGNALS)) {
  process.on(signal, () => {
    stopping = signal;
    child?.kill(signal);
  });
}

start(chosenVersion(ROOT), { openBrowser: process.env.LOBBY240P_OPEN_BROWSER === '1' });
