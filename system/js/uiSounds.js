// UI sounds (Phase 7.3a): short chiptune-style blips made in code with the
// Web Audio API, so there are no sound files to ship or license. The
// launcher calls playUiSound(name) from its operations; nothing plays while
// a game runs, with ui.sounds off, or before the browser allows audio (the
// first click or key press unlocks it; a gamepad press does not count).
//
// A sound is a list of notes: [frequency Hz, duration s, options]. Options:
// `to` slides the pitch, `wave` (square by default), `gain` (0–1).
// Like an old sound chip there is one voice: a new sound cuts the one
// playing, so an action that confirms, closes a screen and starts a game
// is heard as its last sound only.

const UI_SOUNDS = Object.freeze({
  move: [[880, 0.025, { gain: 0.5 }]],
  card: [[660, 0.06, { to: 990 }]],
  confirm: [[784, 0.04], [1175, 0.06]],
  back: [[1175, 0.04], [784, 0.06]],
  open: [[523, 0.035, { wave: 'triangle' }], [659, 0.035, { wave: 'triangle' }], [784, 0.05, { wave: 'triangle' }]],
  favoriteOn: [[1047, 0.035], [1319, 0.035], [1568, 0.07]],
  favoriteOff: [[1568, 0.035], [1047, 0.07]],
  coin: [[988, 0.07], [1319, 0.3, { decay: true }]],
  bonk: [[180, 0.09, { to: 120, gain: 0.8 }]],
});

// A held direction repeats every ~115 ms (gamepadNavigation.js); moves
// closer together than this are skipped, and a run of them gets quieter.
const UI_SOUND_MOVE_GAP_MS = 90;
const UI_SOUND_RUN_MS = 250;

const uiSounds = {
  context: null,
  voice: [], // the oscillators of the sound playing
  lastMoveAt: 0,
  played: [], // the last sounds, newest last (a debugging aid; tests read it)
};

function uiSoundsEnabled() {
  if (!state.settings.loaded) return false;
  if (effectiveSetting('ui.sounds') === false) return false;
  if (isInlinePlayerActive() || state.playerOpen) return false;
  return true;
}

function uiAudioContext() {
  if (uiSounds.context) return uiSounds.context;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  try {
    uiSounds.context = new AudioContextClass();
  } catch (error) {
    return null;
  }
  return uiSounds.context;
}

// Plays a named sound; returns whether it was played.
function playUiSound(name, now = performance.now()) {
  const notes = UI_SOUNDS[name];
  if (!notes || !uiSoundsEnabled()) return false;
  let level = (Number(effectiveSetting('ui.soundVolume')) || 0) / 100;
  if (name === 'move') {
    const since = now - uiSounds.lastMoveAt;
    if (since < UI_SOUND_MOVE_GAP_MS) return false;
    if (since < UI_SOUND_RUN_MS) level *= 0.6;
    uiSounds.lastMoveAt = now;
  }
  if (level <= 0) return false;
  const context = uiAudioContext();
  if (!context) return false;
  if (context.state === 'suspended') context.resume?.().catch?.(() => {});
  for (const oscillator of uiSounds.voice) {
    try { oscillator.stop(); } catch (error) { /* already stopped */ }
  }
  uiSounds.voice = [];
  try {
    let at = context.currentTime;
    for (const [frequency, duration, options = {}] of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = options.wave || 'square';
      oscillator.frequency.setValueAtTime(frequency, at);
      if (options.to) oscillator.frequency.linearRampToValueAtTime(options.to, at + duration);
      // Square waves are loud: 0.25 of the volume is the loudest a note gets.
      const peak = 0.25 * level * (options.gain ?? 1);
      gain.gain.setValueAtTime(peak, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration * (options.decay ? 1 : 0.95));
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + duration);
      uiSounds.voice.push(oscillator);
      at += duration;
    }
  } catch (error) {
    return false;
  }
  uiSounds.played.push(name);
  if (uiSounds.played.length > 50) uiSounds.played.shift();
  return true;
}
