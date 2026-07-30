// Sistem görünen adları artık burada hardcode edilmiyor. Bunun yerine
// themes/default/systems_data/metadata/<systemId>.xml dosyalarından
// (EmulatorJS'in desteklediği neredeyse tüm sistemler için hazır, Batocera/
// ES tarzı standart bir paket) <systemName> etiketi okunuyor. Dosya adı,
// games/roms/ altındaki klasör adıyla birebir aynı olmalı (ör. 3ds.xml ->
// games/roms/3ds/).
//
// EmulatorJS'in çekirdek (core) adı bu XML dosyalarında yer almıyor —
// bu yalnızca EmulatorJS'e özgü bir isimlendirme. Çoğu sistemde klasör adı
// zaten EmulatorJS core adıyla aynı (ör. "gba" -> "gba"), bu yüzden sadece
// gerçekten FARKLI olan istisnalar için küçük bir eşleme tablosu tutuyoruz.
const CORE_OVERRIDES = {
  megadrive: 'segaMD',
  genesis: 'segaMD',
  mastersystem: 'segaMS',
  gamegear: 'segaGG',
  segacd: 'segaCD',
  saturn: 'segaSaturn',
  ps1: 'psx',
  virtualboy: 'vb',
  pcengine: 'pce',
  neogeopocket: 'ngp',
  mame: 'mame2003',
  fbneo: 'arcade',
  gbc: 'gb', // GBC oyunları da EmulatorJS'te ayrı bir çekirdek değil, "gb" çekirdeğiyle çalışıyor
};

// EmulatorJS'in resmi sistem sayfalarından (emulatorjs.org/docs/systems/*)
// derlenmiş BIOS dosya adları. "required: true" olanlar olmadan oyun hiç
// açılmaz; "required: false" olanlar olmadan da çoğu oyun çalışır ama bazı
// özellikler/oyunlar bozuk olabilir — kullanıcı "optional olsa bile bildir"
// dediği için ikisi de EJS_biosUrl'e veriliyor.
//
// NOT: Nintendo DS (melonDS) 3 ayrı dosya istiyor (bios7.bin, bios9.bin,
// firmware.bin). EmulatorJS, EJS_biosUrl'e verilen bir ZIP dosyasını
// otomatik olarak açabiliyor (RomM projesinin dokümantasyonunda ve
// EmulatorJS'in kendi changelog'unda doğrulandı) — bu yüzden bu üç dosyayı
// "nds.zip" adıyla tek bir arşive koyup onu kullanıyoruz.
// Birden fazla bölge/donanım varyantı bios'u olan sistemler için: tek bir
// dosya seçip bölge tahmini yapmak yerine, o sistemin TÜM bios
// alternatiflerini içeren bir zip kullanıyoruz. EmulatorJS, EJS_biosUrl'e
// verilen bir zip'i otomatik olarak açıyor (RomM projesi dokümantasyonunda
// ve EmulatorJS'in kendi changelog'unda doğrulandı), çekirdek hangisine
// ihtiyaç duyarsa onu buluyor.
const BIOS_MAP = {
  psx: { file: 'psx.zip', required: true },           // scph5500/5501/5502/7001/101.bin, PSXONPSP660.bin, vs. hepsi bir arada
  ps1: { file: 'psx.zip', required: true },
  '3do': { file: '3do.zip', required: true },          // panafz1/panafz10/goldstar/sanyotry/3do_arcade_saot.bin, vs. hepsi bir arada
  segacd: { file: 'segacd.zip', required: true },      // bios_CD_U.bin + bios_CD_E.bin + bios_CD_J.bin
  mastersystem: { file: 'mastersystem.zip', required: false }, // bios_U.sms + bios_E.sms
  amiga: { file: 'amiga.zip', required: true },        // farklı Amiga modelleri için kickstart ROM'ları
  atari7800: { file: '7800 BIOS (U).rom', required: false },
  lynx: { file: 'lynxboot.img', required: true },
  coleco: { file: 'colecovision.rom', required: true },
  megadrive: { file: 'bios_MD.bin', required: false },
  genesis: { file: 'bios_MD.bin', required: false },
  gamegear: { file: 'bios.gg', required: false },
  nds: { file: 'nds.zip', required: true },            // bios7.bin + bios9.bin + firmware.bin bir arada
  c64: { file: 'c64.zip', required: false },
  c128: { file: 'c128.zip', required: false },
  gb: { file: 'gb.zip', required: false },
  gbc: { file: 'gb.zip', required: false },
  gba: { file: 'gb.zip', required: false }, // gba çekirdeği (mGBA) gb/gbc roms'ları da oynatabiliyor, aynı bios havuzunu paylaşıyor
  nes: { file: 'nes.zip', required: false },  // Famicom bios varyantları
  snes: { file: 'snes.zip', required: false }, // Super Famicom bios varyantları
};

const THEME_METADATA_BASE = 'themes/default/systems_data/metadata';

// systemId -> XML'den okunan gerçek isim. loadSystemLabels() tarafından
// doldurulur.
const systemLabelCache = {};

function defaultLabel(systemId) {
  return systemId.charAt(0).toUpperCase() + systemId.slice(1);
}

// XML içinde <systemName> etiketini büyük/küçük harf farkına takılmadan arar
// (XML belgelerinde CSS seçicileri case-sensitive olduğu için elle tarıyoruz).
function findSystemNameTag(doc) {
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].tagName.toLowerCase() === 'systemname') {
      const text = all[i].textContent.trim();
      if (text) return text;
    }
  }
  return '';
}

// Uygulama başlarken, kullanıcının games/roms/ altında GERÇEKTEN sahip olduğu
// sistemler için (tüm olası ~80 sistem için değil) metadata.xml'leri
// paralel olarak çeker ve <systemName>'i önbelleğe alır. Dosya yoksa (404)
// veya parse edilemezse o sistem sessizce varsayılan (klasör adından
// türetilen) isimle kalır.
async function loadSystemLabels(systemIds) {
  await Promise.all(systemIds.map(async (id) => {
    try {
      const res = await fetch(`${THEME_METADATA_BASE}/${id}.xml`);
      if (!res.ok) return;
      const xmlText = await res.text();
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      if (doc.querySelector('parsererror')) return;
      const name = findSystemNameTag(doc);
      if (name) systemLabelCache[id] = name;
    } catch (e) {
      // sessizce yoksay — varsayılan isim kullanılacak
    }
  }));
}

function getSystemInfo(systemId) {
  return {
    label: systemLabelCache[systemId] || defaultLabel(systemId),
    core: CORE_OVERRIDES[systemId] || systemId,
    bios: BIOS_MAP[systemId] || null, // { file, required } veya null
  };
}
