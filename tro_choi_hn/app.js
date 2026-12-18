/* ===== Kiểm tra dữ liệu đầu vào ===== */
const $ = id => document.getElementById(id);

if (!window.HN_DATA) {
  $('statusTip').textContent = 'Chưa thấy data/hn.js: chạy phần 9 của tram_sac_xe_dien_toan_bo_quan_huyen_Ha_Noi_v2.ipynb rồi tải lại trang.';
  throw new Error('thiếu data/hn.js');
}

const H = window.HN_DATA;
const W = H.weights;
const DB = Object.fromEntries(H.districts.map(d => [d.slug, d]));

/* ===== Công thức chấm điểm AHP (khớp notebook phần 5 & 7) ===== */
let C = [];
let LH = [];
const KEYS = ['pop', 'apt', 'poi', 'road', 'charger'];
const NAME = ['Dân số trong ô', 'Chung cư (500 m)', 'Điểm đến (500 m)', 'Cách đường trục chính', 'Cách trạm sạc gần nhất'];
const UNIT = ['người', '', '', 'm', 'm'];

// Bảng màu 6 mức thân thiện người mù màu ("Năng lượng Đô thị Xanh")
const LV = [
  ['Thấp', '#94a3b8', '#0f172a'],
  ['TB thấp', '#38bdf8', '#082f49'],
  ['Trung bình', '#2dd4bf', '#042f2e'],
  ['TB tốt', '#10b981', '#022c22'],
  ['Tốt', '#059669', '#ffffff'],
  ['Rất tốt', '#f59e0b', '#1c1917']
];
const CUT = [20, 35, 50, 65, 80];

const tf = (j, x) => (H.log && j < 3) ? Math.log1p(x) : x;
const clamp = x => Math.max(0, Math.min(1, x));

function nrm(j, x) {
  if (j === 4) return Math.min(x, 2000) / 2000;
  const [lo, hi] = LH[j];
  const n = hi === lo ? 0 : clamp((tf(j, x) - lo) / (hi - lo));
  return j === 3 ? 1 - n : n;
}

const dist = (a, b) => Math.hypot(
  (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180),
  (a[0] - b[0]) * 110540
);

function parts(c, placedList) {
  let d = c.v[4];
  for (const p of placedList) d = Math.min(d, dist(c.c, p));
  return [...c.v.slice(0, 4), d].map((x, j) => {
    const n = nrm(j, x);
    return { x, n, pt: 100 * W[KEYS[j]] * n };
  });
}

const score = (c, placedList) => c.x ? null : parts(c, placedList).reduce((s, p) => s + p.pt, 0);
const level = s => { let i = 0; while (i < 5 && s >= CUT[i]) i++; return i; };
const prefersReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtInt = n => Math.round(n).toLocaleString('vi-VN');

/* ===== Bộ tổng hợp âm thanh Web Audio API (offline-safe) ===== */
const Sound = (() => {
  let ctx = null;
  let enabled = localStorage.getItem('evgis_sound') !== '0';

  function ensureCtx() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur = 0.08, type = 'sine', gain = 0.06, delay = 0, lpFreq = 0) {
    const ac = ensureCtx();
    if (!ac) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (lpFreq > 0) {
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(lpFreq, t0);
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function sweep(startFreq, endFreq, dur = 0.12, type = 'sine', gain = 0.055, delay = 0, lpFreq = 0) {
    const ac = ensureCtx();
    if (!ac) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (lpFreq > 0) {
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(lpFreq, t0);
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    isOn: () => enabled,
    toggle() {
      enabled = !enabled;
      localStorage.setItem('evgis_sound', enabled ? '1' : '0');
      if (enabled) tone(587.33, 0.09, 'sine', 0.05);
      return enabled;
    },
    cellTick(sc, excluded) {
      if (excluded) return tone(175, 0.09, 'triangle', 0.05);
      const f = 330 + (clamp(sc / 100) * 520);
      tone(f, 0.085, 'sine', 0.05);
    },
    placePin(stepIdx) {
      const notes = [440, 554.37, 659.25];
      tone(notes[Math.min(stepIdx, 2)], 0.14, 'triangle', 0.07);
    },
    challengeDone(ratio) {
      const chord = ratio >= 85 ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 493.88, 587.33];
      chord.forEach((f, idx) => tone(f, 0.22, 'sine', 0.055, idx * 0.065));
    },
    themeSwitch(isDark) {
      if (isDark) {
        sweep(620, 260, 0.18, 'sine', 0.05);
        sweep(310, 130, 0.18, 'triangle', 0.035, 0, 700);
      } else {
        sweep(320, 760, 0.16, 'sine', 0.05);
        tone(1046.5, 0.08, 'sine', 0.03, 0.07);
      }
    },
    openDistrict() {
      sweep(190, 480, 0.19, 'sawtooth', 0.038, 0, 950);
      tone(698.46, 0.11, 'triangle', 0.055, 0.11);
    },
    goOverview() {
      sweep(520, 210, 0.18, 'triangle', 0.055, 0, 850);
      tone(220, 0.12, 'sine', 0.045, 0.09);
    },
    compassRecenter() {
      tone(1174.66, 0.06, 'sine', 0.045);
      tone(1760, 0.08, 'sine', 0.03, 0.025);
    },
    heatmapToggle(on) {
      if (on) {
        sweep(293.66, 587.33, 0.14, 'triangle', 0.05);
        tone(440, 0.11, 'sine', 0.035, 0.03);
      } else {
        sweep(587.33, 293.66, 0.12, 'sine', 0.045);
      }
    },
    filterLevel(active) {
      if (active) {
        tone(740, 0.055, 'square', 0.03, 0, 1400);
        tone(987.77, 0.06, 'square', 0.028, 0.035, 1400);
      } else {
        sweep(740, 493.88, 0.07, 'square', 0.028, 0, 1100);
      }
    },
    legendCollapse(collapsed) {
      sweep(collapsed ? 480 : 240, collapsed ? 240 : 480, 0.075, 'triangle', 0.045);
    },
    drawerList(kind, open) {
      if (!open) {
        sweep(340, 215, 0.075, 'sine', 0.04);
        return;
      }
      if (kind === 'city') {
        tone(523.25, 0.09, 'triangle', 0.05);
        tone(783.99, 0.11, 'triangle', 0.05, 0.045);
      } else if (kind === 'district') {
        tone(587.33, 0.08, 'triangle', 0.05);
        tone(880, 0.1, 'triangle', 0.045, 0.04);
      } else {
        [349.23, 440, 523.25].forEach((f, idx) => tone(f, 0.065, 'sine', 0.048, idx * 0.032));
      }
    },
    drawerClose() {
      sweep(466.16, 207.65, 0.1, 'triangle', 0.045, 0, 1000);
    },
    challengeStart() {
      tone(146.83, 0.11, 'triangle', 0.065);
      sweep(293.66, 587.33, 0.15, 'sawtooth', 0.045, 0.04, 1600);
    },
    challengeExit() {
      tone(493.88, 0.08, 'triangle', 0.05);
      tone(329.63, 0.1, 'triangle', 0.045, 0.055);
    },
    snapMenuOpen(isOpen) {
      if (isOpen) sweep(420, 840, 0.065, 'sine', 0.04);
      else sweep(680, 390, 0.055, 'sine', 0.035);
    },
    snapApply(preset) {
      const mul = preset === 'left' ? 1.06 : (preset === 'bottom' ? 0.94 : 1);
      tone(164.81 * mul, 0.065, 'triangle', 0.06);
      sweep(783.99 * mul, 1046.5 * mul, 0.07, 'sine', 0.045, 0.045);
    },
    dragDrop() {
      sweep(185, 78, 0.08, 'sine', 0.075);
    }
  };
})();

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

/* ===== Khởi tạo bản đồ ===== */
const map = L.map('map', { zoomControl: false }).setView([21.0, 105.8], 11);
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

const TILE_SOURCES = {
  primary: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  fallback: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'
};
let tileFallback = false;
let tileErrors = 0;

const baseLayer = L.tileLayer(TILE_SOURCES.primary, {
  subdomains: ['server', 'services'],
  maxZoom: 19,
  updateWhenZooming: false,
  updateWhenIdle: false,
  keepBuffer: 3,
  attribution: 'Tiles &copy; Esri, HERE, Garmin, OpenStreetMap contributors'
}).addTo(map);

baseLayer.on('tileload', () => { tileErrors = 0; });
baseLayer.on('tileerror', () => {
  if (tileFallback) return;
  if (++tileErrors >= 4) {
    tileFallback = true;
    baseLayer.setUrl(TILE_SOURCES.fallback);
  }
});

map.createPane('cellPane');
const cellPaneEl = map.getPane('cellPane');
cellPaneEl.style.zIndex = 395;
cellPaneEl.style.opacity = '0';
cellPaneEl.style.pointerEvents = 'none';
cellPaneEl.classList.add('leaflet-cell-pane');
const cellRenderer = L.canvas({ pane: 'cellPane', padding: 0.5 }).addTo(map);

map.createPane('borderPane');
map.getPane('borderPane').style.zIndex = 450;
map.getPane('borderPane').style.pointerEvents = 'none';

map.createPane('effectPane');
map.getPane('effectPane').style.zIndex = 460;
map.getPane('effectPane').style.pointerEvents = 'none';

const VALID_SIZES = [200, 250, 500];
const SIZE_KEY = 'evgis_grid_size';
let curSize = VALID_SIZES.includes(+localStorage.getItem(SIZE_KEY)) ? +localStorage.getItem(SIZE_KEY) : 250;

function syncScaleData(size) {
  const sc = window.HN_SCALES && window.HN_SCALES[String(size)];
  if (!sc) return;
  H.districts.forEach(d => {
    if (sc.districts && sc.districts[d.slug]) d.st = sc.districts[d.slug];
  });
  if (sc.top_city) H.top_city = sc.top_city;
}
syncScaleData(curSize);

let stage = 0;
let gridReady = false;
let placed = [];
let game = null;
let sel = null;
let focus = null;
let cur = null;
let token = 0;
let cityOn = false;
let rankOn = false;
let lastCounts = null;

const polys = [];
const cellsL = L.layerGroup().addTo(map);
const pins = L.layerGroup().addTo(map);
const effectsL = L.layerGroup().addTo(map);
const topL = L.layerGroup().addTo(map);
const cityL = L.layerGroup().addTo(map);
const borderL = L.layerGroup().addTo(map);

const distL = {};
function ovStyle(d) {
  if (cur === null) {
    return {
      color: '#0a7d5a',
      weight: 2,
      dashArray: null,
      fillColor: LV[level(d.st.mean)][1],
      fillOpacity: 0.36
    };
  }
  if (cur === d.slug) return { color: '#0a7d5a', weight: 1, dashArray: null, fillOpacity: 0 };
  return { color: '#0a7d5a', weight: 1.25, dashArray: '4 4', fillColor: '#0a7d5a', fillOpacity: 0.05 };
}

const distTip = d => `<b>${d.ten}</b><br>${fmtInt(d.st.n)} ô · TB ${d.st.mean.toFixed(1)} điểm · ${d.st.stations} trạm hiện có` +
  (cur === d.slug ? '' : '<br>Bấm để mở');

H.districts.forEach(d => {
  const l = L.geoJSON(d.geom, { style: ovStyle(d) }).addTo(map);
  l.on('click', () => { if (cur !== d.slug) openDistrict(d.slug); });
  l.bindTooltip(() => distTip(d), { sticky: true });
  distL[d.slug] = l;
});

const allBounds = () => L.featureGroup(Object.values(distL)).getBounds();

function smoothBounds(bounds, opts = {}) {
  const padOpts = {
    paddingTopLeft: opts.leftPad || [28, 70],
    paddingBottomRight: opts.rightPad || [28, 92],
    ...opts
  };
  if (prefersReducedMotion()) map.fitBounds(bounds, padOpts);
  else map.flyToBounds(bounds, { duration: 0.56, easeLinearity: 0.25, ...padOpts });
}

map.fitBounds(allBounds(), { paddingTopLeft: [24, 68], paddingBottomRight: [24, 88] });

function restyle() {
  H.districts.forEach(d => {
    const fg = distL[d.slug];
    const isCur = cur === d.slug;
    fg.setStyle(ovStyle(d));
    fg.eachLayer(layer => {
      layer.options.interactive = !isCur;
      if (layer._path) {
        layer._path.style.pointerEvents = isCur ? 'none' : '';
        layer._path.classList.toggle('leaflet-interactive', !isCur);
      }
    });
  });
  borderL.clearLayers();
  if (cur) {
    const g = DB[cur].geom;
    L.geoJSON(g, { pane: 'borderPane', interactive: false, style: { color: '#fff', weight: 7, opacity: 0.9, fill: false } }).addTo(borderL);
    L.geoJSON(g, { pane: 'borderPane', interactive: false, style: { color: '#0a7d5a', weight: 3.5, opacity: 1, fill: false } }).addTo(borderL);
  }
}

(H.stations || []).forEach(s =>
  L.marker(s, { icon: L.divIcon({ className: 'st', iconSize: [9, 9] }), interactive: false, keyboard: false })
    .bindTooltip('Trạm sạc hiện có').addTo(map)
);

/* ===== Bộ chọn quận trên Breadcrumb Pill ===== */
const selEl = $('districtSelect');
[...H.districts].sort((a, b) => a.ten.localeCompare(b.ten, 'vi')).forEach(d => {
  const opt = document.createElement('option');
  opt.value = d.slug;
  opt.textContent = d.ten;
  selEl.appendChild(opt);
});
selEl.onchange = () => {
  if (!selEl.value) goOverview();
  else openDistrict(selEl.value);
};

/* ===== Chủ đề Sáng / Đêm & Âm thanh ===== */
function applyTheme(theme) {
  const dark = theme === 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('evgis_theme', theme);
  $('bTheme').setAttribute('aria-pressed', String(dark));
  $('bTheme').title = dark ? 'Chế độ Sáng' : 'Chế độ Đêm';
  $('icoMoon').hidden = dark;
  $('icoSun').hidden = !dark;
}
applyTheme(localStorage.getItem('evgis_theme') === 'dark' ? 'dark' : 'light');
$('bTheme').onclick = () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  Sound.themeSwitch(next === 'dark');
};

function syncSoundUi() {
  const on = Sound.isOn();
  $('bSound').setAttribute('aria-pressed', String(on));
  $('bSound').title = on ? 'Âm thanh: Bật' : 'Âm thanh: Tắt';
  $('icoSoundOn').hidden = !on;
  $('icoSoundOff').hidden = on;
}
syncSoundUi();
$('bSound').onclick = () => { Sound.toggle(); syncSoundUi(); };

/* ===== Trạng thái & Drawer ===== */
function setStatus(msg) {
  $('statusTip').textContent = msg || '';
}

function openDrawer(title, sub, html) {
  $('drawerTitle').textContent = title;
  $('drawerSub').textContent = sub || '';
  $('drawerBody').innerHTML = html;
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
}

function closeDrawer() {
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
  if (cur === null) {
    rankOn = false;
    if (cityOn) { cityOn = false; cityL.clearLayers(); }
    renderDock();
  }
}

$('bCloseDrawer').onclick = () => {
  Sound.drawerClose();
  closeDrawer();
};

/* ===== Chú giải gọn (Compact Legend Strip) ===== */
if (window.innerWidth <= 720) {
  $('legendStrip').classList.add('collapsed');
  $('bToggleLegend').setAttribute('aria-expanded', 'false');
  $('bToggleLegend').setAttribute('aria-label', 'Mở rộng chú giải');
}

$('bToggleLegend').onclick = () => {
  const collapsed = $('legendStrip').classList.toggle('collapsed');
  $('bToggleLegend').setAttribute('aria-expanded', String(!collapsed));
  $('bToggleLegend').setAttribute('aria-label', collapsed ? 'Mở rộng chú giải' : 'Thu gọn chú giải');
  Sound.legendCollapse(collapsed);
};

function renderLegend(cnt) {
  lastCounts = cnt || null;
  const items = LV.map((l, i) => {
    const active = focus === i ? 'active' : '';
    const staticCls = stage === 2 ? '' : 'static';
    const num = cnt ? `<span class="lg-cnt tnum">${fmtInt(cnt[i])}</span>` : '';
    return `<button type="button" class="lg-item ${active} ${staticCls}" data-l="${i}" ${stage === 2 ? '' : 'tabindex="-1"'}>
      <span class="lg-swatch" style="background:${l[1]}"></span>
      <span>${l[0]}</span>${num}
    </button>`;
  }).join('');

  $('legendBody').innerHTML = `<div class="legend-grid">${items}</div>
    <div class="legend-foot">
      <span class="legend-foot-item"><span class="lg-swatch" style="background:#64748b"></span>Ô NaN (mặt nước)</span>
      <span class="legend-foot-item"><span class="dot-stn"></span>Trạm hiện có</span>
    </div>`;
}

$('legendBody').onclick = e => {
  const btn = e.target.closest('[data-l]');
  if (!btn || stage !== 2) return;
  const l = +btn.dataset.l;
  focus = focus === l ? null : l;
  Sound.filterLevel(focus !== null);
  paint(placed);
};

renderLegend();

/* ===== Floating Action Dock (Biến đổi theo ngữ cảnh, 0 nút disabled) ===== */
function renderDock() {
  const dock = $('dock');
  if (game && !game.done) {
    const curSum = game.picks.reduce((a, p) => a + p.s, 0);
    const dots = [0, 1, 2].map(i => `<span class="dot ${i < game.picks.length ? 'filled' : ''}"></span>`).join('');
    dock.innerHTML = `
      <div class="challenge-hud">
        <span class="dots" aria-hidden="true">${dots}</span>
        <span class="challenge-meta tnum"><strong>${game.picks.length}/3</strong> · ${curSum.toFixed(1)} đ</span>
      </div>
      <button id="bGameReset" type="button" class="dock-btn ghost">Làm lại</button>
      <button id="bGameExit" type="button" class="dock-btn">Thoát</button>
    `;
    $('bGameReset').onclick = startChallenge;
    $('bGameExit').onclick = exitChallenge;
    return;
  }

  if (cur === null) {
    dock.innerHTML = `
      <button id="bCity" type="button" class="dock-btn ${cityOn ? '' : 'primary'}" aria-pressed="${cityOn}">Đề xuất Top 10</button>
      <button id="bRank" type="button" class="dock-btn ghost" aria-pressed="${rankOn}">Xếp hạng Quận</button>
    `;
    $('bCity').onclick = toggleCityTop;
    $('bRank').onclick = toggleDistrictRanking;
    return;
  }

  const topOn = topL.getLayers().length > 0;
  dock.innerHTML = `
    <button id="bAll" type="button" class="dock-btn" aria-pressed="${stage === 2}" title="Phím tắt: Space">Bản đồ nhiệt</button>
    <button id="bGame" type="button" class="dock-btn primary">Thử thách 3 trạm</button>
    <button id="bTop" type="button" class="dock-btn ghost" aria-pressed="${topOn}">Top 10 quận</button>
  `;
  $('bAll').onclick = toggleHeatmap;
  $('bGame').onclick = startChallenge;
  $('bTop').onclick = toggleDistrictTop;
}

/* ===== Nạp quận và lưới ô 250 m ===== */
const scriptPromises = {};
function loadScript(src) {
  if (scriptPromises[src]) return scriptPromises[src];
  scriptPromises[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => {
      delete scriptPromises[src];
      rej(new Error('thiếu file'));
    };
    document.head.appendChild(s);
  });
  return scriptPromises[src];
}

function loadCells(slug, size = curSize) {
  if (size === 250) {
    window.HN_CELLS = window.HN_CELLS || {};
    if (window.HN_CELLS[slug]) return Promise.resolve(window.HN_CELLS[slug]);
    return loadScript(`data/${slug}.js`).then(() => {
      if (window.HN_CELLS[slug]) return window.HN_CELLS[slug];
      throw new Error('rỗng');
    });
  }
  window.HN_CELLS_BY_SIZE = window.HN_CELLS_BY_SIZE || {};
  const key = String(size);
  window.HN_CELLS_BY_SIZE[key] = window.HN_CELLS_BY_SIZE[key] || {};
  if (window.HN_CELLS_BY_SIZE[key][slug]) return Promise.resolve(window.HN_CELLS_BY_SIZE[key][slug]);
  return loadScript(`data/${key}/${slug}.js`).then(() => {
    if (window.HN_CELLS_BY_SIZE[key] && window.HN_CELLS_BY_SIZE[key][slug]) {
      return window.HN_CELLS_BY_SIZE[key][slug];
    }
    throw new Error('rỗng');
  });
}

function resetCells() {
  gridReady = false;
  cellPaneEl.style.opacity = '0';
  cellPaneEl.style.pointerEvents = 'none';
  cellsL.clearLayers();
  polys.length = 0;
  pins.clearLayers();
  effectsL.clearLayers();
  topL.clearLayers();
  cityL.clearLayers();
  sel = null;
  focus = null;
  game = null;
  placed = [];
  stage = 0;
  cityOn = false;
  rankOn = false;
}

function openDistrict(slug, cellIdx, opts = {}) {
  const my = ++token;
  const d = DB[slug];
  const reqSize = curSize;
  resetCells();
  cur = slug;
  selEl.value = slug;
  closeDrawer();
  restyle();
  renderLegend();
  renderDock();
  if (!opts.keepView) Sound.openDistrict();

  let flightDone = Boolean(opts.keepView);
  let flightTimer = null;
  const markFlightDone = () => {
    if (flightDone) return;
    flightDone = true;
    if (flightTimer) { clearTimeout(flightTimer); flightTimer = null; }
  };

  if (cellIdx == null && !opts.keepView) {
    const isLeftSnap = isDesktopLayout() && document.body.dataset.snap === 'left';
    const leftPad = isLeftSnap ? [390, 72] : [24, 68];
    const rightPad = (!isLeftSnap && window.innerWidth > 960) ? [390, 88] : [24, 88];
    map.once('moveend', markFlightDone);
    flightTimer = setTimeout(markFlightDone, prefersReducedMotion() ? 50 : 660);
    smoothBounds(distL[slug].getBounds(), { leftPad, rightPad });
  }
  setStatus(`Đang tải lưới ${reqSize} m của ${d.ten}...`);

  loadCells(slug, reqSize).then(data => {
    if (my !== token) return;
    C = data.cells;
    LH = data.lh;
    if (cellIdx != null && C[cellIdx]) {
      map.once('moveend', markFlightDone);
      flightTimer = setTimeout(markFlightDone, prefersReducedMotion() ? 50 : 620);
      if (prefersReducedMotion()) map.setView(C[cellIdx].c, 15);
      else map.flyTo(C[cellIdx].c, 15, { duration: 0.52 });
    }
    buildGrid(my, cellIdx, () => flightDone, opts);
  }).catch(() => {
    if (my !== token) return;
    markFlightDone();
    setStatus(`Không nạp được dữ liệu lưới ${reqSize} m của ${d.ten}.`);
  });
}

function goOverview(opts) {
  token++;
  resetCells();
  cur = null;
  C = [];
  selEl.value = '';
  closeDrawer();
  restyle();
  renderLegend();
  renderDock();
  if (!opts || !opts.silent) Sound.goOverview();
  smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [24, 88] });
  setStatus(`Chọn một quận trên bản đồ hoặc từ thanh trên để xem lưới ${curSize} m.`);
}

$('bHome').onclick = () => {
  if (cur !== null) goOverview();
  else {
    Sound.compassRecenter();
    smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [24, 88] });
  }
};

$('compass').onclick = () => {
  Sound.compassRecenter();
  if (cur !== null) {
    const rightPad = window.innerWidth > 960 ? 390 : 24;
    smoothBounds(distL[cur].getBounds(), { leftPad: [24, 68], rightPad: [rightPad, 88] });
  } else {
    smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [24, 88] });
  }
};

function buildGrid(my, cellIdx, isFlightDone, opts = {}) {
  stage = 1;
  let n0 = 0;
  setStatus(`Đang dựng ma trận lưới ${curSize} m...`);
  (function step() {
    if (my !== token) return;
    for (let n = 0; n < 600 && n0 < C.length; n++, n0++) mkCell(n0);
    if (n0 < C.length || (isFlightDone && !isFlightDone())) {
      return requestAnimationFrame(step);
    }
    gridReady = true;
    if (opts.keepHeatmap) {
      stage = 2;
      paint(placed);
    } else {
      renderLegend();
    }
    cellPaneEl.style.pointerEvents = 'auto';
    cellPaneEl.style.opacity = '1';
    renderDock();
    setStatus(stage === 2
      ? `Đang hiện bản đồ nhiệt lưới ${curSize} m. Bấm mức ở chú giải để lọc.`
      : 'Bấm một ô để xem điểm, hoặc chọn "Bản đồ nhiệt" / "Thử thách 3 trạm".');
    if (cellIdx != null && C[cellIdx]) {
      selectCell(C[cellIdx], cellIdx);
    }
  })();
}

const tip = c => c.x
  ? 'Ô loại trừ (mặt nước > 50%)'
  : (game && !game.done)
    ? 'Bấm để đặt trạm tại ô này'
    : stage < 2
      ? 'Bấm để xem phân rã 5 tiêu chí'
      : (s => `${s.toFixed(1)} điểm · ${LV[level(s)][0]}`)(score(c, placed));

function mkCell(i) {
  const c = C[i];
  const ll = [];
  for (let j = 0; j < 8; j += 2) ll.push([c.p[j], c.p[j + 1]]);
  const p = L.polygon(ll, {
    renderer: cellRenderer,
    pane: 'cellPane',
    weight: 0.5,
    color: c.x ? '#64748b' : '#475569',
    fillColor: c.x ? '#64748b' : '#94a3b8',
    fillOpacity: c.x ? 0.35 : 0.06
  }).addTo(cellsL);
  p.on('click', e => { L.DomEvent.stopPropagation(e); cellClick(c, i); });
  p.on('mouseover', () => {
    if (sel !== i) p.setStyle({ weight: 1.5, color: '#0a7d5a' });
  });
  p.on('mouseout', () => {
    if (sel !== i) {
      p.setStyle(stage === 2 && !c.x
        ? { weight: 0.35, color: '#ffffff', opacity: 0.45 }
        : { weight: 0.5, color: c.x ? '#64748b' : '#475569', opacity: 1 });
    }
  });
  p.bindTooltip(() => tip(c), { sticky: true });
  polys[i] = p;
}

function paint(list) {
  const cnt = [0, 0, 0, 0, 0, 0];
  if (stage !== 2) focus = null;
  C.forEach((c, i) => {
    const p = polys[i];
    if (!p) return;
    const s = score(c, list);
    if (stage === 2 && s !== null) {
      const l = level(s);
      cnt[l]++;
      p.setStyle({
        fillColor: LV[l][1],
        fillOpacity: focus === null || focus === l ? 0.65 : 0.05,
        color: '#ffffff',
        weight: 0.35,
        opacity: 0.45
      });
    } else {
      p.setStyle({
        fillColor: c.x ? '#64748b' : '#94a3b8',
        fillOpacity: c.x ? 0.35 : 0.06,
        color: c.x ? '#64748b' : '#475569',
        weight: 0.5,
        opacity: 1
      });
    }
  });
  renderLegend(stage === 2 ? cnt : null);
}

/* ===== Xem chi tiết ô 250 m (Animated Count-up + Bars) ===== */
function cellClick(c, i) {
  if (game && !game.done) return gpick(c);
  selectCell(c, i);
}

function animateNumber(el, target) {
  if (prefersReducedMotion()) { el.textContent = target.toFixed(1); return; }
  const start = performance.now();
  const dur = 320;
  (function frame(now) {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = (target * eased).toFixed(1);
    if (t < 1) requestAnimationFrame(frame);
  })(start);
}

function selectCell(c, i) {
  if (sel !== null && polys[sel]) {
    const prev = C[sel];
    polys[sel].setStyle(stage === 2 && !prev.x
      ? { weight: 0.35, color: '#ffffff', opacity: 0.45 }
      : { weight: 0.5, color: prev.x ? '#64748b' : '#475569', opacity: 1 });
  }
  sel = i;
  polys[i].setStyle({ weight: 2.5, color: '#0f172a', opacity: 1 }).bringToFront();

  if (c.x) {
    Sound.cellTick(0, true);
    openDrawer(
      'Ô loại trừ (NaN)',
      `${DB[cur].ten} · Ô #${i + 1}`,
      `<p>Ô lưới ${curSize} m này bị mặt nước che phủ trên 50% diện tích nên không thể đặt trạm sạc.</p>`
    );
    return;
  }

  const ps = parts(c, placed);
  const s = ps.reduce((a, p) => a + p.pt, 0);
  const l = level(s);
  const all = C.filter(k => !k.x).map(k => score(k, placed));
  const r = 1 + all.filter(v => v > s).length;
  Sound.cellTick(s, false);

  const html = `
    <div class="score-hero">
      <div class="score-big tnum"><span id="animScore">0.0</span><span class="score-denom">/ 100</span></div>
      <span class="level-chip" style="background:${LV[l][1]};color:${LV[l][2]}">${LV[l][0]}</span>
    </div>
    <p class="rank-meta tnum">Hạng <strong>${fmtInt(r)}</strong> / ${fmtInt(all.length)} ô hợp lệ · Top ${Math.max(1, Math.round(100 * r / all.length))}%</p>
    ${ps.map((p, j) => `
      <div class="crit">
        <div class="crit-row">
          <b>${NAME[j]}</b>
          <span class="crit-val tnum">${fmtInt(p.x)}${UNIT[j] ? ' ' + UNIT[j] : ''} · +${p.pt.toFixed(1)}</span>
        </div>
        <div class="bar"><i data-w="${(p.n * 100).toFixed(0)}%"></i></div>
      </div>
    `).join('')}
  `;
  openDrawer(`Ô lưới ${curSize} m #${i + 1}`, `${DB[cur].ten} · ${c.c[0].toFixed(4)}, ${c.c[1].toFixed(4)}`, html);
  animateNumber($('animScore'), s);
  requestAnimationFrame(() => {
    document.querySelectorAll('#drawerBody .bar i').forEach(el => { el.style.width = el.dataset.w; });
  });
}

/* ===== Các chế độ trong quận ===== */
function toggleHeatmap() {
  if (!gridReady || (game && !game.done)) return;
  stage = stage === 2 ? 1 : 2;
  Sound.heatmapToggle(stage === 2);
  paint(placed);
  renderDock();
  setStatus(stage === 2
    ? 'Đang hiện bản đồ nhiệt 6 mức tiềm năng. Bấm mức ở chú giải để lọc.'
    : 'Đã tắt tô màu toàn quận. Bấm một ô bất kỳ để xem điểm.');
}

function toggleDistrictTop() {
  if (!gridReady || (game && !game.done)) return;
  if (topL.getLayers().length) {
    topL.clearLayers();
    Sound.drawerList('district', false);
    renderDock();
    setStatus('Đã ẩn Top 10 quận.');
    return;
  }
  const top10 = C.map((c, i) => ({ c, i, s: score(c, placed) }))
    .filter(o => o.s !== null)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10);

  top10.forEach((o, k) => {
    L.marker(o.c.c, {
      icon: L.divIcon({ className: '', html: `<div class="pin t">${k + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] })
    }).on('click', () => cellClick(o.c, o.i)).addTo(topL);
  });

  renderDock();
  const listHtml = `<div class="rank-list">${top10.map((o, k) => `
    <button type="button" class="rank-item" data-cell="${o.i}">
      <span class="rank-num tnum">#${k + 1}</span>
      <span class="rank-name">Ô #${o.i + 1}<span class="rank-meta-line tnum">Dân số ${fmtInt(o.c.v[0])} · Trạm gần ${fmtInt(o.c.v[4])} m</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.s)][1]}"></span>${o.s.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  Sound.drawerList('district', true);
  openDrawer(`Top 10 vị trí — ${DB[cur].ten}`, 'Bấm một dòng hoặc ghim trên bản đồ', listHtml);
  $('drawerBody').onclick = e => {
    const row = e.target.closest('[data-cell]');
    if (!row) return;
    const idx = +row.dataset.cell;
    selectCell(C[idx], idx);
    if (prefersReducedMotion()) map.setView(C[idx].c, 15);
    else map.flyTo(C[idx].c, 15, { duration: 0.55 });
  };
  setStatus(`Đang hiển thị 10 vị trí điểm cao nhất của ${DB[cur].ten}.`);
}

/* ===== Thử thách 3 trạm (Đa giác quan + Radar Ripple + Vòng 2 km) ===== */
function startChallenge() {
  if (!gridReady) return;
  stage = 1;
  placed = [];
  pins.clearLayers();
  effectsL.clearLayers();
  topL.clearLayers();
  paint([]);
  closeDrawer();
  game = { picks: [], done: false };
  Sound.challengeStart();
  renderDock();
  setStatus('Lượt 1/3: bấm một ô hợp lệ trên bản đồ để đặt trạm sạc đầu tiên.');
}

function exitChallenge() {
  game = null;
  placed = [];
  pins.clearLayers();
  effectsL.clearLayers();
  closeDrawer();
  paint([]);
  Sound.challengeExit();
  renderDock();
  setStatus('Đã thoát chế độ thử thách.');
}

function addPin(c, n, cls) {
  return L.marker(c.c, {
    icon: L.divIcon({ className: '', html: `<div class="pin ${cls}">${n}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] })
  }).addTo(pins);
}

function addChallengeEffects(latlng) {
  // Vòng bán kính cạnh tranh 2 km
  L.circle(latlng, {
    pane: 'effectPane',
    radius: 2000,
    color: '#7c3aed',
    weight: 1.25,
    dashArray: '4 4',
    fillColor: '#7c3aed',
    fillOpacity: 0.06,
    interactive: false
  }).addTo(effectsL);

  if (!prefersReducedMotion()) {
    const rip = L.marker(latlng, {
      pane: 'effectPane',
      interactive: false,
      icon: L.divIcon({ className: '', html: '<div class="ripple-wrap"><div class="ripple-ring"></div></div>', iconSize: [56, 56], iconAnchor: [28, 28] })
    }).addTo(effectsL);
    setTimeout(() => effectsL.removeLayer(rip), 950);
  }
}

function gpick(c) {
  if (c.x) { Sound.cellTick(0, true); return setStatus('Ô này bị mặt nước che phủ, hãy chọn ô khác.'); }
  if (game.picks.some(p => p.c === c)) return setStatus('Bạn đã chọn ô này rồi, hãy chọn vị trí khác.');

  const idx = game.picks.length;
  const s = score(c, placed);
  game.picks.push({ c, s });
  placed.push(c.c);
  addPin(c, idx + 1, 'p');
  addChallengeEffects(c.c);
  Sound.placePin(idx);
  vibrate(12);
  renderDock();

  if (game.picks.length < 3) {
    setStatus(`Đã đặt ${game.picks.length}/3 trạm (vòng tím hiển thị vùng ảnh hưởng 2 km). Chọn lượt ${game.picks.length + 1}.`);
    return;
  }
  finishChallenge();
}

function finishChallenge() {
  game.done = true;
  const sim = [];
  const opt = [];
  for (let k = 0; k < 3; k++) {
    let b = null;
    let bs = -1;
    for (const c of C) {
      if (c.x) continue;
      const s = score(c, sim);
      if (s > bs) { bs = s; b = c; }
    }
    opt.push({ c: b, s: bs });
    sim.push(b.c);
  }

  // Thả tuần tự 3 ghim của Máy + đường nối nét đứt với lựa chọn của Bạn
  opt.forEach((o, k) => {
    const delay = prefersReducedMotion() ? 0 : k * 250;
    setTimeout(() => {
      if (!game) return;
      addPin(o.c, k + 1, 'm');
      L.polyline([game.picks[k].c.c, o.c.c], {
        pane: 'effectPane',
        color: '#ea580c',
        weight: 1.5,
        dashArray: '5 6',
        opacity: 0.78,
        interactive: false
      }).addTo(effectsL);
    }, delay);
  });

  const me = game.picks.reduce((a, p) => a + p.s, 0);
  const best = opt.reduce((a, p) => a + p.s, 0);
  const ratio = 100 * me / best;

  placed = [];
  stage = 2;
  paint([]);
  renderDock();
  Sound.challengeDone(ratio);
  vibrate([14, 40, 20]);

  const verdict = ratio >= 95 ? 'Xuất sắc' : ratio >= 85 ? 'Rất tốt' : ratio >= 70 ? 'Khá tốt' : 'Cần tối ưu thêm';
  setStatus('Hoàn thành! Ghim tím là lựa chọn của bạn, ghim cam là phương án tối ưu của máy.');

  const html = `
    <div class="score-hero">
      <div class="score-big tnum">${ratio.toFixed(0)}<span class="score-denom">% so với máy</span></div>
      <span class="level-chip" style="background:${ratio >= 85 ? '#10b981' : '#f59e0b'};color:#052e16">${verdict}</span>
    </div>
    <table class="cmp-table">
      <thead><tr><th>Lượt</th><th>Bạn</th><th>Máy</th><th>Lệch</th></tr></thead>
      <tbody>
        ${[0, 1, 2].map(k => {
          const d = dist(game.picks[k].c.c, opt[k].c.c);
          const dStr = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
          return `<tr>
            <td>Lượt ${k + 1}</td>
            <td class="tnum">${game.picks[k].s.toFixed(1)}</td>
            <td class="tnum">${opt[k].s.toFixed(1)}</td>
            <td class="tnum">${dStr}</td>
          </tr>`;
        }).join('')}
        <tr>
          <td><strong>Tổng</strong></td>
          <td class="tnum"><strong>${me.toFixed(1)}</strong></td>
          <td class="tnum"><strong>${best.toFixed(1)}</strong></td>
          <td></td>
        </tr>
      </tbody>
    </table>
    <p class="rank-meta">Máy chọn tuần tự 3 ô tối ưu có tính suy giảm cạnh tranh trong bán kính 2 km quanh mỗi trạm đã đặt.</p>
    <div class="drawer-actions">
      <button id="bPlayAgain" type="button" class="dock-btn primary">Chơi lại</button>
      <button id="bExitGameDrawer" type="button" class="dock-btn ghost">Đóng</button>
    </div>
  `;
  openDrawer(`Kết quả Thử thách — ${DB[cur].ten}`, 'Đối chiếu lựa chọn theo từng lượt', html);
  $('bPlayAgain').onclick = startChallenge;
  $('bExitGameDrawer').onclick = closeDrawer;
}

/* ===== Toàn Hà Nội: Top 10 & Bảng xếp hạng 31 khu vực ===== */
function toggleCityTop() {
  if (cur !== null) goOverview({ silent: true });
  cityOn = !cityOn;
  rankOn = false;
  cityL.clearLayers();

  if (!cityOn) {
    closeDrawer();
    Sound.drawerList('city', false);
    renderDock();
    setStatus('Chọn một quận trên bản đồ hoặc xem bảng xếp hạng.');
    return;
  }

  H.top_city.forEach((o, n) => {
    L.marker([o.lat, o.lon], {
      icon: L.divIcon({ className: '', html: `<div class="pin t">${n + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] })
    }).bindTooltip(`${o.ten} · ${o.score.toFixed(1)} điểm`).on('click', () => openDistrict(o.slug, o.k)).addTo(cityL);
  });

  renderDock();
  const listHtml = `<div class="rank-list">${H.top_city.map((o, n) => `
    <button type="button" class="rank-item" data-s="${o.slug}" data-k="${o.k}">
      <span class="rank-num tnum">#${n + 1}</span>
      <span class="rank-name">${o.ten}<span class="rank-meta-line">Bấm để mở lưới ${curSize} m tại ô này</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.score)][1]}"></span>${o.score.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  Sound.drawerList('city', true);
  openDrawer('Top 10 vị trí toàn Hà Nội', 'Thang điểm AHP 0–100 (chuẩn hóa toàn thành phố)', listHtml);
  $('drawerBody').onclick = e => {
    const r = e.target.closest('[data-s]');
    if (r) openDistrict(r.dataset.s, +r.dataset.k);
  };
  smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [window.innerWidth > 960 ? 390 : 24, 88] });
  setStatus('Đang hiển thị 10 ô tiềm năng cao nhất toàn Hà Nội.');
}

function toggleDistrictRanking() {
  if (cur !== null) goOverview({ silent: true });
  rankOn = !rankOn;
  if (cityOn) { cityOn = false; cityL.clearLayers(); }

  if (!rankOn) {
    closeDrawer();
    Sound.drawerList('ranking', false);
    renderDock();
    return;
  }

  renderDock();
  const sorted = [...H.districts].sort((a, b) => b.st.mean - a.st.mean);
  const html = `<div class="rank-list">${sorted.map((d, idx) => `
    <button type="button" class="rank-item" data-open="${d.slug}">
      <span class="rank-num tnum">${idx + 1}</span>
      <span class="rank-name">${d.ten}<span class="rank-meta-line tnum">${fmtInt(d.st.n)} ô · ${d.st.stations} trạm hiện có</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(d.st.mean)][1]}"></span>${d.st.mean.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  Sound.drawerList('ranking', true);
  openDrawer('Xếp hạng 31 khu vực', 'Sắp xếp theo điểm tiềm năng trung bình', html);
  $('drawerBody').onclick = e => {
    const r = e.target.closest('[data-open]');
    if (r) openDistrict(r.dataset.open);
  };
  setStatus(`Bấm vào một quận trong danh sách để bay tới và mở lưới ${curSize} m.`);
}

/* ===== Kéo thả thanh chú thích / thanh xếp hạng & Snap Layouts ===== */
const SNAP_KEY = 'evgis_snap_layout';
const POS_KEYS = { drawer: 'evgis_pos_drawer', legend: 'evgis_pos_legend' };
const SNAP_LABELS = { right: 'Phải – Trái', left: 'Trái – Phải', bottom: 'Gọn Đáy' };

function isDesktopLayout() {
  return window.innerWidth > 720;
}

function clampPos(el, left, top) {
  const pad = 8;
  const w = el.offsetWidth || 260;
  const h = el.offsetHeight || 160;
  const maxL = Math.max(pad, window.innerWidth - w - pad);
  const maxT = Math.max(pad, window.innerHeight - h - pad);
  return {
    left: Math.round(Math.min(Math.max(pad, left), maxL)),
    top: Math.round(Math.min(Math.max(pad, top), maxT))
  };
}

function applySavedPos(el, storageKey, keepHeight) {
  if (!isDesktopLayout()) {
    clearInlinePos(el);
    return;
  }
  const raw = localStorage.getItem(storageKey);
  if (!raw) return;
  try {
    const pos = JSON.parse(raw);
    if (typeof pos.left !== 'number' || typeof pos.top !== 'number') return;
    if (keepHeight && pos.height) el.style.height = `${pos.height}px`;
    const clamped = clampPos(el, pos.left, pos.top);
    el.style.left = `${clamped.left}px`;
    el.style.top = `${clamped.top}px`;
    el.dataset.dragged = '1';
  } catch {
    localStorage.removeItem(storageKey);
  }
}

function clearInlinePos(el) {
  delete el.dataset.dragged;
  el.style.left = '';
  el.style.top = '';
  el.style.width = '';
  el.style.height = '';
}

function makeDraggable(el, handleSelector, storageKey, keepHeight) {
  const handle = el.querySelector(handleSelector);
  if (!handle) return;

  let active = false;
  let dragging = false;
  let pid = null;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;
  let lockHeight = null;

  handle.addEventListener('pointerdown', e => {
    if (!isDesktopLayout() || e.button !== 0) return;
    if (e.target.closest('button, select, input, a')) return;
    active = true;
    dragging = false;
    pid = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    const rect = el.getBoundingClientRect();
    origLeft = rect.left;
    origTop = rect.top;
    lockHeight = keepHeight ? Math.round(rect.height) : null;
  });

  window.addEventListener('pointermove', e => {
    if (!active || e.pointerId !== pid) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!dragging) {
      if (Math.hypot(dx, dy) < 5) return;
      dragging = true;
      el.classList.add('is-dragging');
      el.dataset.dragged = '1';
      if (lockHeight) el.style.height = `${lockHeight}px`;
    }
    const next = clampPos(el, origLeft + dx, origTop + dy);
    el.style.left = `${next.left}px`;
    el.style.top = `${next.top}px`;
  });

  function endDrag(e) {
    if (!active || (e.pointerId != null && e.pointerId !== pid)) return;
    active = false;
    pid = null;
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    const rect = el.getBoundingClientRect();
    const payload = { left: Math.round(rect.left), top: Math.round(rect.top) };
    if (lockHeight) payload.height = lockHeight;
    localStorage.setItem(storageKey, JSON.stringify(payload));
    Sound.dragDrop();
  }

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
}

function applySnapLayout(name, resetDragged) {
  const valid = ['right', 'left', 'bottom'].includes(name) ? name : 'right';
  document.body.dataset.snap = valid;
  localStorage.setItem(SNAP_KEY, valid);

  document.querySelectorAll('#snapMenu .snap-card').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.snap === valid));
  });

  if (resetDragged) {
    localStorage.removeItem(POS_KEYS.drawer);
    localStorage.removeItem(POS_KEYS.legend);
    clearInlinePos($('drawer'));
    clearInlinePos($('legendStrip'));
  }
}

function initSnapAndDrag() {
  const savedSnap = localStorage.getItem(SNAP_KEY) || 'right';
  applySnapLayout(savedSnap, false);
  applySavedPos($('drawer'), POS_KEYS.drawer, true);
  applySavedPos($('legendStrip'), POS_KEYS.legend, false);

  makeDraggable($('drawer'), '.drawer-head', POS_KEYS.drawer, true);
  makeDraggable($('legendStrip'), '.legend-head', POS_KEYS.legend, false);

  const bSnap = $('bSnap');
  const snapMenu = $('snapMenu');

  let suppressSnapCloseSound = false;
  snapMenu.addEventListener('toggle', ({ newState }) => {
    const isOpen = newState === 'open';
    bSnap.setAttribute('aria-expanded', String(isOpen));
    if (suppressSnapCloseSound && !isOpen) {
      suppressSnapCloseSound = false;
    } else {
      Sound.snapMenuOpen(isOpen);
    }
    if (isOpen && !CSS.supports('position-area', 'block-end')) {
      const tr = bSnap.getBoundingClientRect();
      const mr = snapMenu.getBoundingClientRect();
      snapMenu.style.top = `${Math.round(tr.bottom + 8)}px`;
      snapMenu.style.left = `${Math.round(Math.max(12, Math.min(tr.left, window.innerWidth - mr.width - 12)))}px`;
    }
  });

  snapMenu.addEventListener('click', e => {
    const card = e.target.closest('[data-snap]');
    if (!card) return;
    const target = card.dataset.snap;
    applySnapLayout(target, true);
    Sound.snapApply(target);
    suppressSnapCloseSound = true;
    if (typeof snapMenu.hidePopover === 'function') snapMenu.hidePopover();
    setStatus(`Đã áp dụng bố cục Snap "${SNAP_LABELS[target]}". Có thể nhấn giữ tiêu đề bảng để kéo tự do.`);
  });

  window.addEventListener('resize', () => {
    if (!isDesktopLayout()) {
      clearInlinePos($('drawer'));
      clearInlinePos($('legendStrip'));
    } else {
      applySavedPos($('drawer'), POS_KEYS.drawer, true);
      applySavedPos($('legendStrip'), POS_KEYS.legend, false);
    }
  });
}

/* ===== Phím tắt bàn phím (Esc & Space) ===== */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const snapMenu = $('snapMenu');
    if (snapMenu && snapMenu.matches(':popover-open')) return;
    if ($('drawer').classList.contains('open')) { Sound.drawerClose(); closeDrawer(); return; }
    if (game && !game.done) { exitChallenge(); return; }
    if (cur !== null) { goOverview(); }
  } else if (e.code === 'Space') {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) return;
    if (cur !== null && (!game || game.done)) {
      e.preventDefault();
      toggleHeatmap();
    }
  }
});

/* ===== Chuyển đổi kích thước ô lưới (200m / 250m / 500m) ===== */
function syncSizeUi() {
  document.querySelectorAll('#sizeSeg .size-btn').forEach(btn => {
    btn.setAttribute('aria-checked', String(+btn.dataset.size === curSize));
  });
  const sel = $('sizeSelect');
  if (sel) sel.value = String(curSize);
}

function setGridSize(nextSize) {
  const sz = +nextSize;
  if (!VALID_SIZES.includes(sz) || sz === curSize) return;
  curSize = sz;
  localStorage.setItem(SIZE_KEY, String(curSize));
  syncScaleData(curSize);
  syncSizeUi();
  Sound.filterLevel(true);

  if (cur === null) {
    restyle();
    if (cityOn) {
      cityOn = false;
      toggleCityTop();
    } else if (rankOn) {
      rankOn = false;
      toggleDistrictRanking();
    } else {
      setStatus(`Đã chuyển sang lưới ${curSize} m. Chọn một quận để xem chi tiết.`);
    }
    return;
  }

  const wasHeatmap = stage === 2;
  openDistrict(cur, null, { keepView: true, keepHeatmap: wasHeatmap });
}

function initSizeSwitcher() {
  syncSizeUi();
  const seg = $('sizeSeg');
  if (seg) {
    seg.addEventListener('click', e => {
      const btn = e.target.closest('[data-size]');
      if (btn) setGridSize(+btn.dataset.size);
    });
  }
  const sel = $('sizeSelect');
  if (sel) {
    sel.addEventListener('change', () => setGridSize(+sel.value));
  }
}

/* ===== Khởi động giao diện ===== */
initSizeSwitcher();
initSnapAndDrag();
renderDock();
setStatus(`Chọn một quận trên bản đồ hoặc từ thanh trên để xem lưới ${curSize} m.`);
