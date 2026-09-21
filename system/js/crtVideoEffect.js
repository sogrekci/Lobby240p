// Applies a CRT (crt-geom-like) shader effect to the game preview video.
// CRTFilterWebGL works on a <canvas> and does not take a <video> directly
// (see https://github.com/Ichiaka/CRTFilterWebGL), so video frames are drawn
// continuously onto a "source" canvas and the library layers its own WebGL
// canvas (this.glcanvas) on top of it.
//
// Behavior verified against the actual library source:
// - start(): removes sourceCanvas from the DOM, puts its own glcanvas in its
//   place and starts its own requestAnimationFrame loop (renderCRT).
// - stop(): REALLY stops that loop with cancelAnimationFrame, removes the
//   glcanvas and puts sourceCanvas back into the DOM.
// - renderCRT() reads sourceCanvas's current pixels every frame
//   (getImageData); the glcanvas size is copied from sourceCanvas ONLY in the
//   constructor and never synchronized afterwards, so the size is fixed
//   before the effect is created.
//
// The bundled library lives at system/js/vendor/CRTFilterWebGL.js.
//
// This file is an ES module, loaded by index.html via
// <script type="module" src="js/crtVideoEffect.js">. The launcher (classic,
// non-module scripts) talks to it through
// window.CRTVideoEffect.attach(videoEl) / .detach().

import { CRTFilterWebGL } from './vendor/CRTFilterWebGL.js';

// Effect settings: the library defaults, softened slightly for a light,
// readable preview. Fine-tune here if needed.
const CRT_CONFIG = {
  barrelDistortion: 0.001,
  curvature: 0.002,
  chromaticAberration: 0.0004,
  staticNoise: 0.0008,
  horizontalTearing: 0,
  glowBloom: 0.001,
  verticalJitter: 0.0006,
  retraceLines: true,
  scanlineIntensity: 0.5,
  dotMask: false,
  brightness: 0.95,
  contrast: 1.05,
  desaturation: 0.05,
  flicker: 0.008,
  signalLoss: 0,
};

let sourceCanvas = null;
let ctx2d = null;
let crtEffect = null;
let rafId = null;
let activeVideo = null;
let failureLogged = false;

function ensureCanvas(wrap) {
  if (!sourceCanvas) {
    sourceCanvas = document.createElement('canvas');
    sourceCanvas.className = 'es-game-crt-source';
    ctx2d = sourceCanvas.getContext('2d');
  }
  if (sourceCanvas.parentNode !== wrap) wrap.appendChild(sourceCanvas);
  return sourceCanvas;
}

function drawLoop() {
  if (!activeVideo || activeVideo.paused || activeVideo.ended) return;
  try {
    ctx2d.drawImage(activeVideo, 0, 0, sourceCanvas.width, sourceCanvas.height);
  } catch (e) {
    // The first video frame may not be ready yet; silently retry on the
    // next frame.
  }
  rafId = requestAnimationFrame(drawLoop);
}

// videoEl: the already-playing <video> element to apply the effect to.
function attach(videoEl) {
  detach();
  const wrap = videoEl.closest('.es-game-media-wrap') || videoEl.parentElement;
  if (!wrap) return false;

  ensureCanvas(wrap);
  if (!ctx2d || typeof ctx2d.drawImage !== 'function') {
    sourceCanvas.hidden = true;
    return false;
  }

  // CRTFilterWebGL copies its glcanvas size from sourceCanvas AT
  // CONSTRUCTION TIME and never updates it, so the real video size is fixed
  // before the effect is created.
  sourceCanvas.width = videoEl.videoWidth || 320;
  sourceCanvas.height = videoEl.videoHeight || 240;
  sourceCanvas.hidden = false;

  // Draw the first frame immediately so the first renderCRT() call
  // (triggered synchronously inside start()) does not show an empty/black
  // frame.
  try { ctx2d.drawImage(videoEl, 0, 0, sourceCanvas.width, sourceCanvas.height); } catch (e) {}

  let candidate = null;
  try {
    // PREPARE + VALIDATE: without WebGL the vendor constructor returns a
    // half-initialized object instead of throwing. Reject it before start().
    candidate = new CRTFilterWebGL(sourceCanvas, CRT_CONFIG);
    if (!candidate?.gl || !candidate.glcanvas || typeof candidate.start !== 'function') {
      throw new Error('WebGL context unavailable');
    }

    // START: the vendor replaces sourceCanvas with glcanvas in the DOM and
    // starts its own render loop.
    candidate.start();
    if (candidate.glcanvas.parentNode !== wrap || sourceCanvas.parentNode) {
      throw new Error('CRT canvas swap did not complete');
    }

    // COMMIT: global active state is published only after both loops are set
    // up successfully, so the catch path can fall back fully to plain video.
    activeVideo = videoEl;
    const nextRafId = requestAnimationFrame(drawLoop);
    crtEffect = candidate;
    rafId = nextRafId;
    failureLogged = false;
    return true;
  } catch (error) {
    rollbackAttach(wrap, candidate);
    if (!failureLogged) {
      console.warn('CRT preview unavailable; using plain video.', error);
      failureLogged = true;
    }
    return false;
  }
}

// Forcibly loses the WebGL context: the standard way to guarantee GPU
// resources are REALLY released. Extra insurance on top of stop()'s own
// cleanup (harmless, does not conflict with it).
function forceLoseWebglContext(canvas) {
  try {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) {}
}

function restoreSourceCanvas(wrap, effect) {
  const glcanvas = effect?.glcanvas || null;

  // stop() normally puts the source canvas back. If start() failed midway,
  // animationFrameId may be unset and the vendor stop() may do nothing; the
  // DOM repair below covers that case too.
  try { effect?.stop?.(); } catch (e) {}

  if (glcanvas?.parentNode) {
    if (sourceCanvas.parentNode) {
      glcanvas.remove();
    } else {
      glcanvas.parentNode.replaceChild(sourceCanvas, glcanvas);
    }
  }
  if (sourceCanvas && wrap && sourceCanvas.parentNode !== wrap) wrap.appendChild(sourceCanvas);

  if (glcanvas) forceLoseWebglContext(glcanvas);
  if (sourceCanvas) sourceCanvas.hidden = true;
}

function rollbackAttach(wrap, effect) {
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
  activeVideo = null;
  restoreSourceCanvas(wrap, effect);
  if (crtEffect === effect) crtEffect = null;
}

function detach() {
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
  activeVideo = null;

  if (crtEffect) {
    const wrap = crtEffect.glcanvas?.parentNode || sourceCanvas?.parentNode;
    restoreSourceCanvas(wrap, crtEffect);
    crtEffect = null;
  }

  if (sourceCanvas) sourceCanvas.hidden = true;
}

window.CRTVideoEffect = { attach, detach };
