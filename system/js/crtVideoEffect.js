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
    // videonun ilk karesi henüz hazır değilse sessizce bir sonraki
    // frame'de tekrar dene
  }
  rafId = requestAnimationFrame(drawLoop);
}

// videoEl: efekt uygulanacak, hâlihazırda oynayan <video> elementi.
function attach(videoEl) {
  detach();
  const wrap = videoEl.closest('.es-game-media-wrap') || videoEl.parentElement;
  if (!wrap) return false;

  ensureCanvas(wrap);
  if (!ctx2d || typeof ctx2d.drawImage !== 'function') {
    sourceCanvas.hidden = true;
    return false;
  }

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

  let candidate = null;
  try {
    // PREPARE + VALIDATE: vendor constructor WebGL yoksa throw etmek yerine
    // yarım bir nesne döndürüyor. start() çağrısından önce bunu reddet.
    candidate = new CRTFilterWebGL(sourceCanvas, CRT_CONFIG);
    if (!candidate?.gl || !candidate.glcanvas || typeof candidate.start !== 'function') {
      throw new Error('WebGL context unavailable');
    }

    // START: vendor burada sourceCanvas'ı DOM'dan çıkarıp glcanvas ile
    // değiştirir ve kendi render döngüsünü başlatır.
    candidate.start();
    if (candidate.glcanvas.parentNode !== wrap || sourceCanvas.parentNode) {
      throw new Error('CRT canvas swap did not complete');
    }

    // COMMIT: her iki döngü de başarıyla kurulmadan global aktif durum
    // yayınlanmaz. Böylece catch yolu tamamen plain video'ya dönebilir.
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

// WebGL context'ini zorla düşürür — GPU kaynağının GERÇEKTEN serbest
// bırakıldığını garanti eden standart yöntem. stop()'un kendi temizliğine
// ek bir güvence olarak (zararsız, üstüne binmiyor).
function forceLoseWebglContext(canvas) {
  try {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) {}
}

function restoreSourceCanvas(wrap, effect) {
  const glcanvas = effect?.glcanvas || null;

  // stop() normalde kaynak canvas'ı geri koyar. start() yarıda kaldıysa
  // animationFrameId set edilmemiş olabileceğinden vendor stop() hiçbir şey
  // yapmayabilir; aşağıdaki DOM düzeltmesi bu durumu da kapsar.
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
