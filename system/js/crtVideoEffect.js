// Oyun önizleme videosuna CRT (crt-geom benzeri) shader efekti uygular.
// CRTFilterWebGL bir <canvas> üzerinde çalışıyor, doğrudan <video> almıyor
// (bkz. https://github.com/Ichiaka/CRTFilterWebGL) — bu yüzden video
// karelerini sürekli bir "kaynak" canvas'a çiziyoruz, kütüphane de o
// canvas'ı temel alıp kendi WebGL katmanını (this.glcanvas) üstüne
// bindiriyor.
//
// Gerçek kaynak koda göre doğrulanmış davranış:
// - start(): sourceCanvas'ı DOM'dan kaldırıp yerine kendi glcanvas'ını
//   koyar, kendi requestAnimationFrame döngüsünü (renderCRT) başlatır.
// - stop(): bu döngüyü GERÇEKTEN cancelAnimationFrame ile durdurur,
//   glcanvas'ı kaldırıp sourceCanvas'ı DOM'a geri koyar.
// - renderCRT() her karede sourceCanvas'ın o anki piksellerini okur
//   (getImageData); glcanvas'ın boyutu ise SADECE constructor anında
//   sourceCanvas'tan kopyalanır, sonradan senkronize edilmez — bu yüzden
//   boyutu efekti kurmadan önce kesinleştiriyoruz.
//
// KURULUM: indirdiğin dosyayı tam olarak şu yola koy:
//   system/js/vendor/CRTFilterWebGL.js
//
// Bu dosya bir ES module olduğu için index.html'de
// <script type="module" src="js/crtVideoEffect.js"> ile yükleniyor.
// es.js (module olmayan normal script) ile haberleşmek için
// window.CRTVideoEffect.attach(videoEl) / .detach() üzerinden çağrılıyor.

import { CRTFilterWebGL } from './vendor/CRTFilterWebGL.js';

// Efekt ayarları — kütüphanenin kendi varsayılanlarından, hafif/okunabilir
// bir önizleme için biraz yumuşatılmış. İstersen buradan ince ayar yapılabilir.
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

function ensureCanvas(wrap) {
  if (sourceCanvas) return sourceCanvas;
  sourceCanvas = document.createElement('canvas');
  sourceCanvas.className = 'es-game-crt-source';
  wrap.appendChild(sourceCanvas);
  ctx2d = sourceCanvas.getContext('2d');
  return sourceCanvas;
}

function drawLoop() {
  if (!activeVideo || activeVideo.paused || activeVideo.ended) return;
  try {
    ctx2d.drawImage(activeVideo, 0, 0, sourceCanvas.width, sourceCanvas.height);
  } catch (e) {
    // videonun ilk karesi henüz hazır değilse sessizce bir sonraki
    // frame'de tekrar dene
  }
  rafId = requestAnimationFrame(drawLoop);
}

// videoEl: efekt uygulanacak, hâlihazırda oynayan <video> elementi.
function attach(videoEl) {
  detach();
  const wrap = videoEl.closest('.es-game-media-wrap') || videoEl.parentElement;
  if (!wrap) return;

  ensureCanvas(wrap);
  activeVideo = videoEl;

  // CRTFilterWebGL kendi glcanvas boyutunu YAPIM ANINDA sourceCanvas'tan
  // kopyalıyor ve bir daha güncellemiyor — bu yüzden gerçek video boyutunu
  // efekti kurmadan önce sabitliyoruz.
  sourceCanvas.width = videoEl.videoWidth || 320;
  sourceCanvas.height = videoEl.videoHeight || 240;
  sourceCanvas.hidden = false;

  // İlk kareyi hemen çizerek renderCRT()'nin ilk çağrısında (start()
  // içinde senkron olarak tetikleniyor) boş/siyah bir kare göstermesini
  // önlüyoruz.
  try { ctx2d.drawImage(videoEl, 0, 0, sourceCanvas.width, sourceCanvas.height); } catch (e) {}

  try {
    crtEffect = new CRTFilterWebGL(sourceCanvas, CRT_CONFIG);
    crtEffect.start();
  } catch (e) {
    console.error('CRTFilterWebGL baslatilamadi:', e);
    crtEffect = null;
  }

  rafId = requestAnimationFrame(drawLoop);
}

// WebGL context'ini zorla düşürür — GPU kaynağının GERÇEKTEN serbest
// bırakıldığını garanti eden standart yöntem. stop()'un kendi temizliğine
// ek bir güvence olarak (zararsız, üstüne binmiyor).
function forceLoseWebglContext(canvas) {
  try {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) {}
}

function detach() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  activeVideo = null;

  if (crtEffect) {
    const glcanvas = crtEffect.glcanvas; // kaynak koddan bilinen gerçek özellik adı
    try { crtEffect.stop(); } catch (e) {} // sourceCanvas'ı DOM'a geri koyar, glcanvas'ı kaldırır
    if (glcanvas) forceLoseWebglContext(glcanvas);
    crtEffect = null;
  }

  if (sourceCanvas) sourceCanvas.hidden = true;
}

window.CRTVideoEffect = { attach, detach };
