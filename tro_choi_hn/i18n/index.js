/* Module: tro_choi_hn/i18n/index.js
 * Trách nhiệm duy nhất: Quản lý ngôn ngữ hiện tại (vi / en), lưu localStorage,
 * phát sự kiện đổi ngôn ngữ cho các module (2D, 3D, Station, GridOpacity) và dịch DOM tĩnh.
 */
(function () {
  const LANG_KEY = 'evgis_lang';
  const listeners = new Set();
  let currentLang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'vi';

  function getLang() {
    return currentLang;
  }

  function t(key, params) {
    const dict = (window.EV_I18N_DICT && window.EV_I18N_DICT[currentLang]) || {};
    const fallback = (window.EV_I18N_DICT && window.EV_I18N_DICT.vi) || {};
    let txt = dict[key] != null ? dict[key] : (fallback[key] != null ? fallback[key] : key);
    if (params && typeof params === 'object') {
      Object.keys(params).forEach(k => {
        txt = txt.replace(new RegExp(`\\{${k}\\}`, 'g'), String(params[k]));
      });
    }
    return txt;
  }

  function applyDom(root = document) {
    document.documentElement.lang = currentLang;
    root.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.dataset.i18n);
    });
    root.querySelectorAll('[data-i18n-title]').forEach(el => {
      el.title = t(el.dataset.i18nTitle);
    });
    const langBtn = document.getElementById('bLang');
    if (langBtn) {
      langBtn.textContent = currentLang.toUpperCase();
      langBtn.title = t('lang_btn_title');
      langBtn.setAttribute('aria-label', t('lang_btn_title'));
    }
  }

  function setLang(lang) {
    const next = lang === 'en' ? 'en' : 'vi';
    if (next === currentLang) return;
    currentLang = next;
    try { localStorage.setItem(LANG_KEY, currentLang); } catch { /* ignore */ }
    applyDom();
    listeners.forEach(fn => {
      try { fn(currentLang); } catch { /* ignore */ }
    });
  }

  function toggleLang() {
    setLang(currentLang === 'vi' ? 'en' : 'vi');
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function stripViDiacritics(str) {
    return String(str == null ? '' : str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  function districtName(viName) {
    if (!viName) return currentLang === 'en' ? 'Hanoi' : 'Hà Nội';
    if (currentLang !== 'en') return viName;
    return stripViDiacritics(viName);
  }

  const EN_TYPE_MAP = {
    'Trạm sạc nhanh DC (Ô tô điện)': 'DC Fast Charging Station (EV)',
    'Trạm sạc hỗn hợp AC/DC': 'Hybrid AC/DC Charging Station',
    'Trạm sạc tiêu chuẩn (Bãi đỗ / TTTM)': 'Standard Charging Station (Parking / Mall)',
    'Trạm sạc siêu nhanh HyperCharge': 'HyperCharge Ultra-Fast Station',
    'Trạm sạc & đổi pin xe máy điện': 'E-Motorbike Charging & Battery Swap',
    'Cổng sạc xe máy điện': 'E-Motorbike Port'
  };

  function localizeGeoText(str) {
    if (!str || currentLang !== 'en') return str;
    if (EN_TYPE_MAP[str]) return EN_TYPE_MAP[str];
    let out = String(str)
      .replace(/^Trạm sạc\s+/i, 'Charging Station ')
      .replace(/\(xe máy điện\)/gi, '(E-Motorbike)')
      .replace(/\bHà Nội\b/g, 'Hanoi')
      .replace(/\bPhố\s+([^,]+)/g, '$1 St.')
      .replace(/\bĐường Tỉnh Lộ\s+/gi, 'Provincial Rd. ')
      .replace(/\bTỉnh Lộ\s+/gi, 'Provincial Rd. ')
      .replace(/\bQuốc Lộ\s+/gi, 'National Hwy ')
      .replace(/\bĐường\s+([^,]+)/g, '$1 Rd.')
      .replace(/\bNgõ\s+/g, 'Alley ')
      .replace(/\bPhường\s+/g, 'Ward ')
      .replace(/\bQuận\s+/g, 'Dist. ')
      .replace(/\bẢnh thực tế trạm sạc\s*·\s*Thiết bị sạc/g, 'Real Station Photo · Charger')
      .replace(/\bẢnh thực tế trạm sạc\s*·\s*Vị trí đỗ xe/g, 'Real Station Photo · Parking')
      .replace(/\bẢnh thực tế trạm sạc\s*·\s*Toàn cảnh trạm/g, 'Real Station Photo · Overview')
      .replace(/\bẢnh thực tế trạm sạc\s*·\s*Lối vào & tiếp cận/g, 'Real Station Photo · Entrance')
      .replace(/\bẢnh khu vực/g, 'Area View')
      .replace(/\bẢnh đường phố/g, 'Street View');
    return stripViDiacritics(out);
  }

  window.EV_I18N = {
    getLang,
    setLang,
    toggleLang,
    t,
    applyDom,
    onChange,
    districtName,
    localizeGeoText
  };
})();
