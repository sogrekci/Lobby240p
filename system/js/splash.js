// Açılış splash ekranı: tıklanınca kaybolur, altındaki ana sayfayı ortaya
// çıkarır. es.js'e hiç dokunmuyoruz, tamamen ayrı bir dosya.

document.getElementById('splash-screen').addEventListener('click', function onSplashClick() {
  const splash = document.getElementById('splash-screen');
  splash.classList.add('hidden');
  splash.removeEventListener('click', onSplashClick);
  setTimeout(() => {
    splash.remove();
    window.dispatchEvent(new Event('lobby:entered'));
  }, 450); // fade bitince DOM'dan tamamen kaldır ve preview yaşam döngüsünü başlat
});

// Tam ekran teşviki: splash'ın üzerinde yarı saydam bir katman olarak durur.
// "Never Lecture Me Again!" işaretlenirse localStorage'a yazılır, bir daha
// gösterilmez. Klavye ile de kullanılabilir: yukarı/aşağı ok butonlar
// arasında seçim yapar, Enter seçili butonu tetikler (checkbox klavyeyle
// hiç erişilemez — tabindex="-1" + bu özel navigasyon checkbox'ı atlıyor).
(function initFullscreenPrompt() {
  const STORAGE_KEY = 'lobby240p_skip_fullscreen_prompt';
  const overlay = document.getElementById('fullscreen-prompt');
  if (!overlay) return;

  let skipSaved = false;
  try { skipSaved = localStorage.getItem(STORAGE_KEY) === 'true'; } catch (e) {}
  if (skipSaved) {
    overlay.remove();
    document.getElementById('splash-screen')?.focus({ preventScroll: true });
    return;
  }

  const checkbox = document.getElementById('fs-dont-ask-checkbox');
  const goBtn = document.getElementById('fs-go-fullscreen');
  const skipBtn = document.getElementById('fs-skip');
  const buttons = [goBtn, skipBtn];
  let selectedIndex = 0;

  function updateSelection() {
    buttons.forEach((btn, i) => btn.classList.toggle('selected', i === selectedIndex));
    buttons[selectedIndex].focus({ preventScroll: true });
  }
  updateSelection(); // varsayılan olarak büyük buton seçili görünsün

  function dismiss() {
    if (checkbox.checked) {
      try { localStorage.setItem(STORAGE_KEY, 'true'); } catch (e) {}
    }
    overlay.classList.add('hidden');
    setTimeout(() => {
      overlay.remove();
      document.getElementById('splash-screen')?.focus({ preventScroll: true });
    }, 350);
  }

  // stopPropagation: bu butonlar, altındaki splash-screen'in kendi tıklama
  // olayını (uygulamaya giriş) tetiklemesin — sadece bu katmanı kapatsınlar.
  goBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.documentElement.requestFullscreen().catch(() => {});
    dismiss();
  });

  skipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  document.addEventListener('keydown', (e) => {
    if (!document.body.contains(overlay)) return; // zaten kapatılmış
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = selectedIndex === 0 ? 1 : 0; // sadece 2 seçenek var, toggle yeterli
      updateSelection();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      buttons[selectedIndex].click();
    }
  });
})();

// Splash (png) görünürken Enter, tıklamayla aynı şekilde uygulamayı açar.
// Fullscreen prompt hâlâ ekrandaysa öncelik ondadır (yukarıdaki listener
// zaten overlay kapanana kadar bu bloğa gelmeden davranışı yönetiyor).
document.addEventListener('keydown', (e) => {
  const prompt = document.getElementById('fullscreen-prompt');
  const splash = document.getElementById('splash-screen');
  if (prompt || !splash) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    splash.click();
  }
});
