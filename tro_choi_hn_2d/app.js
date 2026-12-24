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

const W_POP = 100 * W.pop;
const W_APT = 100 * W.apt;
const W_POI = 100 * W.poi;
const W_ROAD = 100 * W.road;
const W_CHG = 100 * W.charger;

function scoreFast(c, placedList) {
  if (c.x) return null;
  const v = c.v;
  const log = H.log;
  const lh0 = LH[0], lh1 = LH[1], lh2 = LH[2], lh3 = LH[3];
  const v0 = log ? Math.log1p(v[0]) : v[0];
  const v1 = log ? Math.log1p(v[1]) : v[1];
  const v2 = log ? Math.log1p(v[2]) : v[2];
  const n0 = lh0[1] === lh0[0] ? 0 : clamp((v0 - lh0[0]) / (lh0[1] - lh0[0]));
  const n1 = lh1[1] === lh1[0] ? 0 : clamp((v1 - lh1[0]) / (lh1[1] - lh1[0]));
  const n2 = lh2[1] === lh2[0] ? 0 : clamp((v2 - lh2[0]) / (lh2[1] - lh2[0]));
  const n3 = lh3[1] === lh3[0] ? 1 : 1 - clamp((v[3] - lh3[0]) / (lh3[1] - lh3[0]));
  let d = v[4];
  if (placedList && placedList.length) {
    const lat = c.c[0], lon = c.c[1];
    const cosLat = Math.cos(lat * Math.PI / 180) * 111320;
    for (let i = 0; i < placedList.length; i++) {
      const p = placedList[i];
      const dd = Math.hypot((lon - p[1]) * cosLat, (lat - p[0]) * 110540);
      if (dd < d) d = dd;
    }
  }
  const n4 = d >= 2000 ? 1 : d / 2000;
  return W_POP * n0 + W_APT * n1 + W_POI * n2 + W_ROAD * n3 + W_CHG * n4;
}

const score = (c, placedList) => scoreFast(c, placedList);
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
      const mul = preset === 'left' ? 1.06 : 1;
      tone(164.81 * mul, 0.065, 'triangle', 0.06);
      sweep(783.99 * mul, 1046.5 * mul, 0.07, 'sine', 0.045, 0.045);
    },
    langSwitch(toEn) {
      if (toEn) {
        tone(587.33, 0.07, 'triangle', 0.048);
        tone(880, 0.09, 'sine', 0.045, 0.045);
      } else {
        tone(783.99, 0.07, 'triangle', 0.048);
        tone(523.25, 0.09, 'sine', 0.045, 0.045);
      }
    },
    dragDrop() {
      sweep(185, 78, 0.08, 'sine', 0.075);
    },
    compassDetent(kind) {
      if (kind === 0) {
        tone(880, 0.06, 'sine', 0.045);
        tone(1318.5, 0.08, 'sine', 0.035, 0.035);
      } else if (kind === 90) {
        tone(523.25, 0.055, 'triangle', 0.05);
      } else if (kind === 45) {
        tone(659.25, 0.04, 'sine', 0.035);
      } else if (kind === 15) {
        tone(783.99, 0.025, 'sine', 0.02);
      }
    }
  };
})();

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

/* ===== Khởi tạo bản đồ & Hỗ trợ xoay hướng nhìn 360° ===== */
let mapHeading = 0;       // Góc hướng nhìn (0° = Bắc, 90° = Đông, 180° = Nam, 270° = Tây)
let rawHeading = 0;       // Góc liên tục khi kéo vô-lăng trước khi hút từ tính
let mapOverscanActive = false;

const map = L.map('map', { zoomControl: false }).setView([21.0, 105.8], 11);
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

// Đưa nút Zoom / Thước tỷ lệ / Attribution ra khỏi #map đang xoay để luôn cố định đẹp ở góc màn hình
const mapStageEl = $('mapStage');
if (mapStageEl && map._controlContainer) {
  mapStageEl.appendChild(map._controlContainer);
}

// Patch tọa độ chuột và kéo bản đồ trực tiếp trên L.Map.prototype / L.Draggable.prototype
// (Leaflet 1.9.4 bundle nội bộ hàm getMousePosition nên phải patch mouseEventToContainerPoint)
const _origMouseEventToContainerPoint = L.Map.prototype.mouseEventToContainerPoint;
L.Map.prototype.mouseEventToContainerPoint = function (e) {
  if (this !== map || mapHeading === 0) {
    return _origMouseEventToContainerPoint.call(this, e);
  }
  const rad = mapHeading * Math.PI / 180;
  const vx = e.clientX - window.innerWidth / 2;
  const vy = e.clientY - window.innerHeight / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return new L.Point(
    this._container.clientWidth / 2 + vx * cos - vy * sin,
    this._container.clientHeight / 2 + vx * sin + vy * cos
  );
};

const _origDragOnMove = L.Draggable.prototype._onMove;
L.Draggable.prototype._onMove = function (e) {
  if (this._element !== map._mapPane || mapHeading === 0 || (e.touches && e.touches.length > 1)) {
    return _origDragOnMove.call(this, e);
  }
  const first = (e.touches && e.touches.length === 1) ? e.touches[0] : e;
  let offset = new L.Point(first.clientX, first.clientY)._subtract(this._startPoint);
  if (!offset.x && !offset.y) return;
  if (Math.abs(offset.x) + Math.abs(offset.y) < this.options.clickTolerance) return;
  const rad = mapHeading * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  offset = new L.Point(offset.x * cos - offset.y * sin, offset.x * sin + offset.y * cos);
  L.DomEvent.preventDefault(e);
  if (!this._moved) {
    this.fire('dragstart');
    this._moved = true;
    this._startPos = L.DomUtil.getPosition(this._element).subtract(offset);
    L.DomUtil.addClass(document.body, 'leaflet-dragging');
    this._lastTarget = e.target || e.srcElement;
    if (window.SVGElementInstance && (this._lastTarget instanceof window.SVGElementInstance)) {
      this._lastTarget = this._lastTarget.correspondingUseElement;
    }
    L.DomUtil.addClass(this._lastTarget, 'leaflet-drag-target');
  }
  this._newPos = this._startPos.add(offset);
  this._moving = true;
  L.Util.cancelAnimFrame(this._animRequest);
  this._lastEvent = e;
  this._animRequest = L.Util.requestAnimFrame(this._updatePosition, this, true);
};

const _origTooltipSetPos = L.Tooltip.prototype._setPosition;
L.Tooltip.prototype._setPosition = function (pos) {
  _origTooltipSetPos.call(this, pos);
  if (mapHeading !== 0 && this._container && this._container.style.transform) {
    this._container.style.transform += ` rotate(${mapHeading}deg)`;
  }
};

function syncMapOverscan(forceOverscan) {
  const mapEl = $('map');
  if (!mapEl) return;
  const needOverscan = forceOverscan || mapHeading !== 0 || compassExpanded;
  if (needOverscan) {
    mapOverscanActive = true;
    const sz = Math.ceil(Math.hypot(window.innerWidth, window.innerHeight)) + 48;
    if (mapEl.style.width !== `${sz}px` || mapEl.style.height !== `${sz}px`) {
      const center = map.getCenter();
      mapEl.style.width = `${sz}px`;
      mapEl.style.height = `${sz}px`;
      map.invalidateSize({ animate: false });
      map.setView(center, map.getZoom(), { animate: false });
    }
  } else if (mapOverscanActive) {
    mapOverscanActive = false;
    const center = map.getCenter();
    mapEl.style.width = '100%';
    mapEl.style.height = '100%';
    map.invalidateSize({ animate: false });
    map.setView(center, map.getZoom(), { animate: false });
  }
}

const DATA_BASE = '../tro_choi_hn/data';
const TILE_SOURCES = {
  explore: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  exploreRef: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
  analysis: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  command: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  satellite: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  satelliteRef: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  fallback: 'https://{s}.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
};
const MODE_KEY = 'evgis2d_mode';
const VALID_MODES = ['explore', 'analysis', 'command', 'satellite'];
let geoMode = VALID_MODES.includes(localStorage.getItem(MODE_KEY)) ? localStorage.getItem(MODE_KEY) : 'explore';
let tileFallback = false;
let tileErrors = 0;

const baseLayer = L.tileLayer(TILE_SOURCES[geoMode] || TILE_SOURCES.explore, {
  subdomains: ['server', 'services'],
  maxZoom: 19,
  updateWhenZooming: false,
  updateWhenIdle: false,
  keepBuffer: 3,
  attribution: 'Tiles &copy; Esri, HERE, Garmin, OpenStreetMap contributors'
}).addTo(map);

const refLayer = L.tileLayer(TILE_SOURCES.exploreRef, {
  subdomains: ['server', 'services'],
  maxZoom: 19,
  updateWhenZooming: false,
  updateWhenIdle: false,
  keepBuffer: 2,
  opacity: 0.92
});
if (geoMode === 'explore') refLayer.addTo(map);

baseLayer.on('tileload', () => { tileErrors = 0; });
baseLayer.on('tileerror', () => {
  if (tileFallback) return;
  if (++tileErrors >= 4) {
    tileFallback = true;
    baseLayer.setUrl(TILE_SOURCES.fallback);
  }
});

map.createPane('cityHeatPane');
const cityHeatPaneEl = map.getPane('cityHeatPane');
cityHeatPaneEl.style.zIndex = 392;
cityHeatPaneEl.style.pointerEvents = 'none';
cityHeatPaneEl.classList.add('leaflet-cell-pane');

map.createPane('cellPane');
const cellPaneEl = map.getPane('cellPane');
cellPaneEl.style.zIndex = 395;
cellPaneEl.style.opacity = '0';
cellPaneEl.style.pointerEvents = 'none';
cellPaneEl.classList.add('leaflet-cell-pane');
const cellRenderer = L.canvas({ pane: 'cellPane', padding: 0.15 }).addTo(map);

map.createPane('borderPane');
map.getPane('borderPane').style.zIndex = 450;
map.getPane('borderPane').style.pointerEvents = 'none';

map.createPane('effectPane');
map.getPane('effectPane').style.zIndex = 460;
map.getPane('effectPane').style.pointerEvents = 'none';

map.createPane('stationPane');
map.getPane('stationPane').style.zIndex = 620;

const VALID_SIZES = [200, 250, 500];
const SIZE_KEY = 'evgis2d_grid_size';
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
let cityHeatOn = false;
let cityHeatToken = 0;
let cityHeatDataSize = null;
let cityHeatDistricts = null;
let cityHeatCounts = null;
let rankOn = false;
let lastCounts = null;

const TEMP_KEY = 'evgis2d_temp_stations';
let tempStations = [];
const selectedTempIds = new Set();
let tempPopOpen = false;
let focusedTempId = null;
let tempSeq = 1;

function loadTempStations() {
  try {
    const raw = localStorage.getItem(TEMP_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(t => t && Array.isArray(t.latlng) && t.latlng.length === 2 &&
      Number.isFinite(t.latlng[0]) && Number.isFinite(t.latlng[1])).map(t => ({
      id: String(t.id || `ts_${tempSeq++}`),
      latlng: [Number(t.latlng[0]), Number(t.latlng[1])],
      slug: String(t.slug || ''),
      districtName: String(t.districtName || 'Hà Nội'),
      cellIdx: Number.isInteger(t.cellIdx) ? t.cellIdx : -1,
      size: VALID_SIZES.includes(+t.size) ? +t.size : 250,
      score: Number.isFinite(+t.score) ? +t.score : null
    }));
  } catch {
    localStorage.removeItem(TEMP_KEY);
    return [];
  }
}

function saveTempStations() {
  try {
    localStorage.setItem(TEMP_KEY, JSON.stringify(tempStations));
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage
  }
}

tempStations = loadTempStations();
if (tempStations.length) tempSeq = tempStations.length + 1;

function activePlaced() {
  if (game && !game.done) return placed;
  return tempStations.map(t => t.latlng);
}

const polys = [];
const cellsL = L.layerGroup().addTo(map);
const pins = L.layerGroup().addTo(map);
const effectsL = L.layerGroup().addTo(map);
const tempPinsL = L.layerGroup().addTo(map);
const tempEffectsL = L.layerGroup().addTo(map);
const topL = L.layerGroup().addTo(map);
const cityL = L.layerGroup().addTo(map);
const borderL = L.layerGroup().addTo(map);

const distL = {};
function ovStyle(d) {
  if (cur === null) {
    if (cityHeatOn) {
      return {
        color: '#0a7d5a',
        weight: 1.5,
        dashArray: null,
        fillOpacity: 0
      };
    }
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

const DN = name => (window.EV_I18N ? window.EV_I18N.districtName(name) : name);
const distTip = d => `<b>${DN(d.ten)}</b><br>${fmtInt(d.st.n)} ${T('cells_unit')} · ${T('avg_prefix')} ${d.st.mean.toFixed(1)} ${T('pts')} · ${d.st.stations} ${T('stations_unit')}` +
  (cur === d.slug ? '' : `<br>${T('tip_dist_open_2d')}`);

H.districts.forEach(d => {
  const l = L.geoJSON(d.geom, { style: ovStyle(d) }).addTo(map);
  l.on('click', () => { if (cur !== d.slug) openDistrict(d.slug); });
  l.bindTooltip(() => distTip(d), { sticky: true });
  distL[d.slug] = l;
});

const allBounds = () => L.featureGroup(Object.values(distL)).getBounds();

function smoothBounds(bounds, opts = {}) {
  const mapEl = $('map');
  const ox = mapEl ? Math.max(0, Math.round((mapEl.clientWidth - window.innerWidth) / 2)) : 0;
  const oy = mapEl ? Math.max(0, Math.round((mapEl.clientHeight - window.innerHeight) / 2)) : 0;
  const lp = opts.leftPad || [28, 70];
  const rp = opts.rightPad || [28, 92];
  const padOpts = {
    ...opts,
    paddingTopLeft: [lp[0] + ox, lp[1] + oy],
    paddingBottomRight: [rp[0] + ox, rp[1] + oy]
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

/* ===== Interactive Station Discovery + Smart Marker Clustering (2D) ===== */
const STATIONS_LIST = window.StationDiscovery ? window.StationDiscovery.getStations() : [];
const stationClusterL = L.layerGroup().addTo(map);
let selectedStationId = null;

const STN_BOLT_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6.5L9.5 22 20 10h-6.5L13 2z"/></svg>';

function getStationScreenPoint2D(st) {
  const cp = map.latLngToContainerPoint([st.lat, st.lon]);
  const dx = cp.x - map._container.clientWidth / 2;
  const dy = cp.y - map._container.clientHeight / 2;
  if (mapHeading === 0) {
    return { x: window.innerWidth / 2 + dx, y: window.innerHeight / 2 + dy };
  }
  const rad = -mapHeading * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: window.innerWidth / 2 + (dx * cos - dy * sin),
    y: window.innerHeight / 2 + (dx * sin + dy * cos)
  };
}

function clearStationFocus2D() {
  if (!selectedStationId) return;
  selectedStationId = null;
  if (window.StationDiscovery) window.StationDiscovery.clearSelection();
  renderStationMarkers();
}

function selectStation2D(st) {
  selectedStationId = st.station_id;
  renderStationMarkers();
  const targetZoom = Math.max(map.getZoom(), 14);
  if (prefersReducedMotion()) map.setView([st.lat, st.lon], targetZoom, { animate: false });
  else map.flyTo([st.lat, st.lon], targetZoom, { duration: 0.48, easeLinearity: 0.25 });
  if (window.StationDiscovery) {
    window.StationDiscovery.openStation(st, {
      getScreenPoint: getStationScreenPoint2D,
      onClose: () => {
        selectedStationId = null;
        renderStationMarkers();
      }
    });
  }
  if (Sound && Sound.click) Sound.click(82);
}

function createStationMarker2D(st) {
  const isSel = selectedStationId === st.station_id;
  const isDim = selectedStationId !== null && !isSel;
  const opCls = st.operator && st.operator.toLowerCase().includes('vinfast') ? 'op-vinfast' : 'op-other';
  const offCls = st.status === 'Ngừng hoạt động' ? 'st-off' : '';
  const cls = `stn-mk ${opCls} ${offCls}${isSel ? ' is-selected' : ''}${isDim ? ' is-dimmed' : ''}`;
  const mk = L.marker([st.lat, st.lon], {
    pane: 'stationPane',
    zIndexOffset: isSel ? 950 : 120,
    icon: L.divIcon({
      className: 'stn-mk-wrap',
      html: `<div class="${cls}" data-stn-id="${st.station_id}" role="button" tabindex="0" aria-label="${window.StationDiscovery ? window.StationDiscovery.displayName(st) : st.station_id}">${STN_BOLT_SVG}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    })
  });
  mk.on('mouseover', e => {
    if (!window.StationDiscovery) return;
    const pt = getStationScreenPoint2D(st);
    window.StationDiscovery.showPreview(st, pt.x, pt.y);
  });
  mk.on('mouseout', () => {
    if (window.StationDiscovery) window.StationDiscovery.hidePreview();
  });
  mk.on('click', e => {
    L.DomEvent.stopPropagation(e);
    selectStation2D(st);
  });
  return mk;
}

function renderStationMarkers() {
  stationClusterL.clearLayers();
  if (!STATIONS_LIST.length) return;
  const z = map.getZoom();
  const bounds = map.getBounds().pad(0.18);
  const visible = STATIONS_LIST.filter(s => bounds.contains([s.lat, s.lon]) || s.station_id === selectedStationId);

  if (z >= 13) {
    visible.forEach(st => createStationMarker2D(st).addTo(stationClusterL));
    if (window.StationDiscovery) window.StationDiscovery.updateConnector();
    return;
  }

  // Pixel-grid Smart Marker Clustering khi zoom < 13
  const gridPx = z <= 10 ? 52 : 44;
  const buckets = new Map();
  let selectedObj = null;

  for (const st of visible) {
    if (st.station_id === selectedStationId) {
      selectedObj = st;
      continue;
    }
    const p = map.latLngToLayerPoint([st.lat, st.lon]);
    const key = `${Math.floor(p.x / gridPx)},${Math.floor(p.y / gridPx)}`;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(st);
  }

  buckets.forEach(group => {
    if (group.length === 1) {
      createStationMarker2D(group[0]).addTo(stationClusterL);
      return;
    }
    let latSum = 0, lonSum = 0;
    for (const s of group) { latSum += s.lat; lonSum += s.lon; }
    const cLat = latSum / group.length;
    const cLon = lonSum / group.length;
    const sz = group.length >= 25 ? 40 : (group.length >= 10 ? 35 : 30);
    const dimCls = selectedStationId !== null ? ' is-dimmed' : '';
    const cmk = L.marker([cLat, cLon], {
      pane: 'stationPane',
      zIndexOffset: 100,
      icon: L.divIcon({
        className: 'stn-cluster-wrap',
        html: `<div class="stn-cluster${dimCls}" style="width:${sz}px;height:${sz}px" title="${group.length} trạm sạc — Bấm để phóng to tách cụm">${group.length}</div>`,
        iconSize: [sz, sz],
        iconAnchor: [sz / 2, sz / 2]
      })
    });
    cmk.on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (window.StationDiscovery) window.StationDiscovery.hidePreview();
      const nextZ = Math.min(15, z + 2.5);
      if (prefersReducedMotion()) map.setView([cLat, cLon], nextZ, { animate: false });
      else map.flyTo([cLat, cLon], nextZ, { duration: 0.45 });
    });
    cmk.addTo(stationClusterL);
  });

  if (selectedObj) {
    createStationMarker2D(selectedObj).addTo(stationClusterL);
  }
  if (window.StationDiscovery) window.StationDiscovery.updateConnector();
}

map.on('moveend zoomend', renderStationMarkers);
map.on('move zoom', () => { if (window.StationDiscovery) window.StationDiscovery.updateConnector(); });
renderStationMarkers();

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
  requestAnimationFrame(syncTempAnchorPosition);
}

function openDrawer(title, sub, html) {
  if (selectedStationId) {
    selectedStationId = null;
    if (window.StationDiscovery) window.StationDiscovery.clearSelection();
    renderStationMarkers();
  }
  $('drawerTitle').textContent = title;
  $('drawerSub').textContent = sub || '';
  $('drawerBody').innerHTML = html;
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  requestAnimationFrame(syncTempAnchorPosition);
  setTimeout(syncTempAnchorPosition, 240);
}

function closeDrawer() {
  if (selectedStationId) {
    selectedStationId = null;
    if (window.StationDiscovery) window.StationDiscovery.clearSelection();
    renderStationMarkers();
  }
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
  if (cur === null) {
    rankOn = false;
    if (cityOn) { cityOn = false; cityL.clearLayers(); }
    renderDock();
  }
  requestAnimationFrame(syncTempAnchorPosition);
  setTimeout(syncTempAnchorPosition, 240);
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

function isHeatmapInteractive() {
  return stage === 2 || (cur === null && cityHeatOn && Boolean(cityHeatDistricts));
}

const T = (k, p) => (window.EV_I18N ? window.EV_I18N.t(k, p) : k);
let gridOpacityAlpha = 0.85;

function renderLegend(cnt) {
  lastCounts = cnt || null;
  const interactive = isHeatmapInteractive();
  const items = LV.map((l, i) => {
    const active = focus === i ? 'active' : '';
    const staticCls = interactive ? '' : 'static';
    const num = cnt ? `<span class="lg-cnt tnum">${fmtInt(cnt[i])}</span>` : '';
    return `<button type="button" class="lg-item ${active} ${staticCls}" data-l="${i}" ${interactive ? '' : 'tabindex="-1"'}>
      <span class="lg-swatch" style="background:${l[1]}"></span>
      <span>${T(`lv_${i}`)}</span>${num}
    </button>`;
  }).join('');

  const tempLegend = (tempStations.length && !(game && !game.done))
    ? `<span class="legend-foot-item"><span class="dot-temp"></span>${T('legend_temp')} (${tempStations.length})</span>`
    : '';
  $('legendBody').innerHTML = `<div class="legend-grid">${items}</div>
    <div class="legend-foot">
      <span class="legend-foot-item"><span class="lg-swatch" style="background:#64748b"></span>${T('legend_nan')}</span>
      <span class="legend-foot-item"><span class="dot-stn"></span>${T('legend_stn')}</span>${tempLegend}
    </div>`;
}

$('legendBody').onclick = e => {
  const btn = e.target.closest('[data-l]');
  if (!btn || !isHeatmapInteractive()) return;
  const l = +btn.dataset.l;
  focus = focus === l ? null : l;
  Sound.filterLevel(focus !== null);
  if (cur === null && cityHeatOn) {
    rebuildCityHeatBitmap();
    cityHeatLayer.redraw();
    renderLegend(cityHeatCounts);
  } else {
    paint(activePlaced());
  }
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
      <button id="bCityHeat" type="button" class="dock-btn" aria-pressed="${cityHeatOn}" title="Space">${T('dock_city_heat')}</button>
      <button id="bCity" type="button" class="dock-btn ${cityOn ? '' : 'primary'}" aria-pressed="${cityOn}">${T('dock_top10_city')}</button>
      <button id="bRank" type="button" class="dock-btn ghost" aria-pressed="${rankOn}">${T('dock_rank')}</button>
    `;
    $('bCityHeat').onclick = toggleCityHeatmap;
    $('bCity').onclick = toggleCityTop;
    $('bRank').onclick = toggleDistrictRanking;
    return;
  }

  const topOn = topL.getLayers().length > 0;
  dock.innerHTML = `
    <button id="bAll" type="button" class="dock-btn" aria-pressed="${stage === 2}" title="Space">${T('dock_heatmap')}</button>
    <button id="bGame" type="button" class="dock-btn primary">${T('dock_challenge')}</button>
    <button id="bTop" type="button" class="dock-btn ghost" aria-pressed="${topOn}">${T('dock_top10_dist')}</button>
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
    return loadScript(`${DATA_BASE}/${slug}.js`).then(() => {
      if (window.HN_CELLS[slug]) return window.HN_CELLS[slug];
      throw new Error('rỗng');
    });
  }
  window.HN_CELLS_BY_SIZE = window.HN_CELLS_BY_SIZE || {};
  const key = String(size);
  window.HN_CELLS_BY_SIZE[key] = window.HN_CELLS_BY_SIZE[key] || {};
  if (window.HN_CELLS_BY_SIZE[key][slug]) return Promise.resolve(window.HN_CELLS_BY_SIZE[key][slug]);
  return loadScript(`${DATA_BASE}/${key}/${slug}.js`).then(() => {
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
  renderTempUi();
}

/* ===== Bản đồ nhiệt toàn thành phố (Web Mercator TypedArray + Offscreen Bitmap Cache -> 60 FPS cho 85.000+ ô) ===== */
let cityHeatFlat = null;        // { n, mx: Float64Array, my: Float64Array, lv: Uint8Array, minMx, maxMx, minMy, maxMy, cellMerc }
let cityHeatBitmap = null;      // Offscreen <canvas> dựng 1 lần cho toàn Hà Nội

function lonToMx(lon) {
  return (lon + 180) / 360;
}

function latToMy(lat) {
  const s = Math.sin(lat * Math.PI / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

function rebuildCityHeatBitmap() {
  if (!cityHeatFlat || !cityHeatFlat.n) {
    cityHeatBitmap = null;
    return;
  }
  const f = cityHeatFlat;
  const spanX = Math.max(1e-7, f.maxMx - f.minMx);
  const spanY = Math.max(1e-7, f.maxMy - f.minMy);
  const maxDim = 1536;
  const scale = maxDim / Math.max(spanX, spanY);
  const bw = Math.max(64, Math.ceil(spanX * scale));
  const bh = Math.max(64, Math.ceil(spanY * scale));

  if (!cityHeatBitmap) cityHeatBitmap = document.createElement('canvas');
  if (cityHeatBitmap.width !== bw || cityHeatBitmap.height !== bh) {
    cityHeatBitmap.width = bw;
    cityHeatBitmap.height = bh;
  }
  const bctx = cityHeatBitmap.getContext('2d');
  bctx.clearRect(0, 0, bw, bh);

  const cellPx = Math.max(1.2, f.cellMerc * scale + 0.35);
  const half = cellPx * 0.5;
  const { n, mx, my, lv, minMx, minMy } = f;

  for (let levelIdx = 0; levelIdx <= 6; levelIdx++) {
    bctx.fillStyle = levelIdx === 6 ? '#64748b' : LV[levelIdx][1];
    bctx.globalAlpha = levelIdx === 6
      ? (focus === null ? 0.34 : 0.08)
      : ((focus === null || focus === levelIdx) ? 0.68 : 0.08);
    bctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (lv[i] !== levelIdx) continue;
      const x = (mx[i] - minMx) * scale - half;
      const y = (my[i] - minMy) * scale - half;
      bctx.rect(x, y, cellPx, cellPx);
    }
    bctx.fill();
  }
  bctx.globalAlpha = 1;
}

const CityHeatLayer = L.Layer.extend({
  onAdd(m) {
    this._map = m;
    this._canvas = document.createElement('canvas');
    this._canvas.className = 'leaflet-zoom-animated';
    this._canvas.style.pointerEvents = 'none';
    m.getPane('cityHeatPane').appendChild(this._canvas);
    m.on('moveend zoomend viewreset resize', this.redraw, this);
    m.on('zoomanim', this._onZoomAnim, this);
    this.redraw();
  },
  onRemove(m) {
    m.off('moveend zoomend viewreset resize', this.redraw, this);
    m.off('zoomanim', this._onZoomAnim, this);
    if (this._canvas && this._canvas.parentNode) this._canvas.parentNode.removeChild(this._canvas);
    this._canvas = null;
    this._map = null;
  },
  _onZoomAnim(e) {
    if (!this._canvas || !this._map) return;
    const scale = this._map.getZoomScale(e.zoom);
    const offset = this._map._latLngBoundsToNewLayerBounds(this._map.getBounds(), e.zoom, e.center).min;
    L.DomUtil.setTransform(this._canvas, offset, scale);
  },
  redraw() {
    if (!this._canvas || !this._map) return;
    const size = this._map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const topLeft = this._map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(this._canvas, topLeft);
    this._canvas.style.width = `${size.x}px`;
    this._canvas.style.height = `${size.y}px`;
    const pw = Math.round(size.x * dpr);
    const ph = Math.round(size.y * dpr);
    if (this._canvas.width !== pw || this._canvas.height !== ph) {
      this._canvas.width = pw;
      this._canvas.height = ph;
    }
    const ctx = this._canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    if (!cityHeatOn || cur !== null || !cityHeatFlat || !cityHeatFlat.n) return;

    const zoom = this._map.getZoom();
    const worldPx = 256 * Math.pow(2, zoom);
    const origin = this._map.getPixelOrigin();
    const panePos = this._map._getMapPanePos();
    const ox = origin.x - panePos.x;
    const oy = origin.y - panePos.y;
    const f = cityHeatFlat;

    // Zoom toàn cảnh (< 13): 1 lệnh drawImage duy nhất từ Offscreen Bitmap -> < 0.5 ms (60 FPS)
    if (zoom < 13 && cityHeatBitmap) {
      const dx = f.minMx * worldPx - ox;
      const dy = f.minMy * worldPx - oy;
      const dw = (f.maxMx - f.minMx) * worldPx;
      const dh = (f.maxMy - f.minMy) * worldPx;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(cityHeatBitmap, dx, dy, dw, dh);
      return;
    }

    // Zoom cận cảnh (>= 13): chỉ vẽ các ô trong viewport trực tiếp từ Float64Array -> sắc nét từng pixel
    const cellPx = f.cellMerc * worldPx + 0.4;
    const half = cellPx * 0.5;
    const padMerc = (cellPx + 24) / worldPx;
    const minMxV = ox / worldPx - padMerc;
    const maxMxV = (ox + size.x) / worldPx + padMerc;
    const minMyV = oy / worldPx - padMerc;
    const maxMyV = (oy + size.y) / worldPx + padMerc;
    const { n, mx, my, lv } = f;

    for (let levelIdx = 0; levelIdx <= 6; levelIdx++) {
      ctx.fillStyle = levelIdx === 6 ? '#64748b' : LV[levelIdx][1];
      ctx.globalAlpha = levelIdx === 6
        ? (focus === null ? 0.34 : 0.08)
        : ((focus === null || focus === levelIdx) ? 0.68 : 0.08);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        if (lv[i] !== levelIdx) continue;
        const x = mx[i];
        const y = my[i];
        if (x < minMxV || x > maxMxV || y < minMyV || y > maxMyV) continue;
        ctx.rect(x * worldPx - ox - half, y * worldPx - oy - half, cellPx, cellPx);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
});

const cityHeatLayer = new CityHeatLayer().addTo(map);

function computeCityHeatBuckets(rawList) {
  const placedNow = activePlaced();
  const cnt = [0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const entry of rawList) total += entry.data.cells.length;

  const mx = new Float64Array(total);
  const my = new Float64Array(total);
  const lv = new Uint8Array(total);
  let minMx = Infinity, maxMx = -Infinity, minMy = Infinity, maxMy = -Infinity;
  let cellMerc = 0;

  const prevLH = LH;
  let idx = 0;
  for (const entry of rawList) {
    LH = entry.data.lh;
    const cells = entry.data.cells;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const x = lonToMx(c.c[1]);
      const y = latToMy(c.c[0]);
      mx[idx] = x;
      my[idx] = y;
      if (x < minMx) minMx = x;
      if (x > maxMx) maxMx = x;
      if (y < minMy) minMy = y;
      if (y > maxMy) maxMy = y;
      if (!cellMerc && c.p && c.p.length >= 8) {
        const dx = Math.abs(lonToMx(c.p[1]) - lonToMx(c.p[5]));
        const dy = Math.abs(latToMy(c.p[0]) - latToMy(c.p[2]));
        cellMerc = Math.max(dx, dy);
      }
      if (c.x) {
        lv[idx] = 6;
      } else {
        const l = level(scoreFast(c, placedNow));
        lv[idx] = l;
        cnt[l]++;
      }
      idx++;
    }
  }
  LH = prevLH;

  if (!cellMerc) cellMerc = (curSize / 40075016.686) / Math.cos(21 * Math.PI / 180);
  const pad = cellMerc * 0.6;
  cityHeatDistricts = rawList.map(entry => ({ slug: entry.slug, data: entry.data }));
  cityHeatFlat = {
    n: total,
    mx,
    my,
    lv,
    minMx: minMx - pad,
    maxMx: maxMx + pad,
    minMy: minMy - pad,
    maxMy: maxMy + pad,
    cellMerc
  };
  cityHeatCounts = cnt;
  rebuildCityHeatBitmap();
}

function rebuildCityHeatFromCache() {
  if (!cityHeatDistricts || cityHeatDataSize !== curSize) return;
  computeCityHeatBuckets(cityHeatDistricts);
  cityHeatLayer.redraw();
  renderLegend(cityHeatCounts);
}

async function loadAndRenderCityHeatmap(silentSound) {
  const myHeat = ++cityHeatToken;
  const reqSize = curSize;
  const slugs = H.districts.map(d => d.slug);

  if (cityHeatDistricts && cityHeatDataSize === reqSize) {
    rebuildCityHeatFromCache();
    restyle();
    renderDock();
    setStatus(`Đang hiện bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m · 31 khu vực). Bấm mức ở chú giải để lọc.`);
    return;
  }

  restyle();
  renderDock();
  let loaded = 0;
  const results = [];
  const batchSize = 6;
  setStatus(`Đang tải bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m: 0/${slugs.length})...`);

  try {
    for (let i = 0; i < slugs.length; i += batchSize) {
      if (myHeat !== cityHeatToken || !cityHeatOn || cur !== null) return;
      const chunk = slugs.slice(i, i + batchSize);
      const batchRes = await Promise.all(chunk.map(async slug => {
        const data = await loadCells(slug, reqSize);
        loaded++;
        if (myHeat === cityHeatToken && cityHeatOn && cur === null) {
          setStatus(`Đang tải bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m: ${loaded}/${slugs.length})...`);
        }
        return { slug, data };
      }));
      results.push(...batchRes);
    }
    if (myHeat !== cityHeatToken || !cityHeatOn || cur !== null) return;
    cityHeatDataSize = reqSize;
    computeCityHeatBuckets(results);
    cityHeatLayer.redraw();
    renderLegend(cityHeatCounts);
    renderDock();
    if (!silentSound) Sound.heatmapToggle(true);
    setStatus(`Đang hiện bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m · 31 khu vực). Bấm mức ở chú giải để lọc.`);
  } catch {
    if (myHeat !== cityHeatToken) return;
    cityHeatOn = false;
    restyle();
    renderLegend();
    renderDock();
    setStatus(`Không tải đủ dữ liệu bản đồ nhiệt toàn Hà Nội cho lưới ${reqSize} m.`);
  }
}

function toggleCityHeatmap() {
  if (cur !== null) return toggleHeatmap();
  cityHeatOn = !cityHeatOn;
  if (!cityHeatOn) {
    cityHeatToken++;
    focus = null;
    cityHeatLayer.redraw();
    restyle();
    renderLegend();
    renderDock();
    Sound.heatmapToggle(false);
    setStatus(`Đã tắt bản đồ nhiệt toàn Hà Nội. Chọn một quận để xem lưới ${curSize} m.`);
    return;
  }
  loadAndRenderCityHeatmap(false);
}

function openDistrict(slug, cellIdx, opts = {}) {
  const my = ++token;
  const d = DB[slug];
  const reqSize = curSize;
  const inheritCityHeat = cur === null && cityHeatOn && opts.keepHeatmap === undefined;
  const effectiveOpts = inheritCityHeat ? { ...opts, keepHeatmap: true } : opts;
  cityHeatToken++;
  resetCells();
  cur = slug;
  cityHeatLayer.redraw();
  selEl.value = slug;
  closeDrawer();
  restyle();
  renderLegend();
  renderDock();
  if (!effectiveOpts.keepView) Sound.openDistrict();

  let flightDone = Boolean(effectiveOpts.keepView);
  let flightTimer = null;
  const markFlightDone = () => {
    if (flightDone) return;
    flightDone = true;
    if (flightTimer) { clearTimeout(flightTimer); flightTimer = null; }
  };

  if (cellIdx == null && !effectiveOpts.keepView) {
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
    buildGrid(my, cellIdx, () => flightDone, effectiveOpts);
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
  renderDock();
  if (!opts || !opts.silent) Sound.goOverview();
  smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [24, 88] });
  if (cityHeatOn) {
    loadAndRenderCityHeatmap(true);
  } else {
    cityHeatLayer.redraw();
    renderLegend();
    setStatus(`Chọn một quận trên bản đồ hoặc từ thanh trên để xem lưới ${curSize} m.`);
  }
}

$('bHome').onclick = () => {
  if (cur !== null) goOverview();
  else {
    Sound.compassRecenter();
    smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [24, 88] });
  }
};

/* ===== La bàn 3 trạng thái: Mini Indicator -> Vô lăng phóng to -> Xoay có Smart Magnetic Detents ===== */
const DIR_LABELS = [
  ['Bắc', 'N'], ['Đông Bắc', 'NE'], ['Đông', 'E'], ['Đông Nam', 'SE'],
  ['Nam', 'S'], ['Tây Nam', 'SW'], ['Tây', 'W'], ['Tây Bắc', 'NW']
];
const STEER_GAIN = 0.65;
let compassExpanded = false;
let lastDetentKey = '0';

function normDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

function shortestDiff(a, b) {
  return ((a - b + 540) % 360) - 180;
}

function applyMagneticDetents(raw) {
  const n = normDeg(raw);
  if (Math.abs(shortestDiff(n, 0)) <= 3.5) return { deg: 0, detent: 0, label: 'Bắt hướng Bắc (0°)' };
  for (const m of [90, 180, 270]) {
    if (Math.abs(shortestDiff(n, m)) <= 2.6) return { deg: m, detent: 90, label: `Khóa góc ${m}°` };
  }
  for (const m of [45, 135, 225, 315]) {
    if (Math.abs(shortestDiff(n, m)) <= 1.7) return { deg: m, detent: 45, label: `Hút mốc ${m}°` };
  }
  const near15 = (Math.round(n / 15) * 15) % 360;
  if (near15 % 45 !== 0 && Math.abs(shortestDiff(n, near15)) <= 0.85) {
    return { deg: near15, detent: 15, label: `Điểm dừng ${near15}°` };
  }
  return { deg: Math.round(n) % 360, detent: null, label: '' };
}

function headingDirectionText(deg) {
  const idx = Math.round(normDeg(deg) / 45) % 8;
  return `${DIR_LABELS[idx][0]} · ${DIR_LABELS[idx][1]}`;
}

function applyMapHeading(deg, opts = {}) {
  const clean = normDeg(Math.round(deg));
  if (clean !== 0) syncMapOverscan(true);
  mapHeading = clean;

  const animate = Boolean(opts.animate) && !prefersReducedMotion();
  if (animate && mapStageEl) {
    mapStageEl.classList.add('is-animating-bearing');
    $('compassWrap').classList.add('is-animating');
    clearTimeout(applyMapHeading._t);
    applyMapHeading._t = setTimeout(() => {
      mapStageEl.classList.remove('is-animating-bearing');
      $('compassWrap').classList.remove('is-animating');
    }, 340);
  }

  // Để hướng nhìn `mapHeading` lên đỉnh màn hình, bản đồ xoay ngược -mapHeading
  document.documentElement.style.setProperty('--map-bearing', `${-mapHeading}deg`);

  // Đồng bộ La bàn mini (giữ nguyên tư thế góc xoay khi thu nhỏ)
  const miniNeedle = $('compassMiniNeedle');
  if (miniNeedle) miniNeedle.style.transform = `rotate(${mapHeading}deg)`;
  const miniDeg = $('compassMiniDeg');
  if (miniDeg) {
    miniDeg.textContent = `${mapHeading}°`;
    miniDeg.hidden = mapHeading === 0;
  }

  // Đồng bộ Vô lăng phóng to
  const rotor = $('cwRotor');
  if (rotor) rotor.style.transform = `rotate(${mapHeading}deg)`;
  const degEl = $('cwDeg');
  if (degEl) degEl.textContent = `${mapHeading}°`;
  const dirEl = $('cwDir');
  if (dirEl) dirEl.textContent = headingDirectionText(mapHeading);

  const dial = $('cwDial');
  if (dial) {
    dial.setAttribute('aria-valuenow', String(mapHeading));
    if (opts.detent != null) dial.dataset.detent = String(opts.detent);
    else delete dial.dataset.detent;
  }

  const detEl = $('cwDetent');
  if (detEl) {
    const label = opts.detentLabel || (mapHeading === 0 ? 'Hướng Bắc chuẩn' : 'Xoay tự do');
    detEl.textContent = label;
    detEl.classList.toggle('is-locked', opts.detent === 0 || opts.detent === 90 || opts.detent === 45 || mapHeading === 0);
  }
  if (window.StationDiscovery) window.StationDiscovery.updateConnector();
}

function resetNorth(opts = {}) {
  rawHeading = 0;
  lastDetentKey = '0';
  applyMapHeading(0, { animate: true, detent: 0, detentLabel: 'Bắt hướng Bắc (0°)' });
  setTimeout(() => {
    if (mapHeading === 0 && !compassExpanded) syncMapOverscan(false);
  }, 360);
  if (!opts.silent) {
    Sound.compassDetent(0);
    vibrate(10);
  }
}

function setCompassExpanded(open) {
  compassExpanded = Boolean(open);
  const wheel = $('compassWheel');
  const mini = $('compass');
  if (!wheel || !mini) return;
  wheel.hidden = !compassExpanded;
  mini.setAttribute('aria-expanded', String(compassExpanded));
  if (compassExpanded) {
    syncMapOverscan(true);
    Sound.snapMenuOpen(true);
  } else {
    if (mapHeading === 0) syncMapOverscan(false);
    Sound.snapMenuOpen(false);
  }
}

function buildCompassTicks() {
  const g = $('cwTicks');
  if (!g) return;
  const ns = 'http://www.w3.org/2000/svg';
  const cx = 110;
  const cy = 110;
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg - 90) * Math.PI / 180;
    const isMajor = deg % 30 === 0;
    const r1 = isMajor ? 73 : 75;
    const r2 = 81;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', (cx + r1 * Math.cos(rad)).toFixed(1));
    line.setAttribute('y1', (cy + r1 * Math.sin(rad)).toFixed(1));
    line.setAttribute('x2', (cx + r2 * Math.cos(rad)).toFixed(1));
    line.setAttribute('y2', (cy + r2 * Math.sin(rad)).toFixed(1));
    line.setAttribute('class', isMajor ? 'cw-tick major' : 'cw-tick');
    g.appendChild(line);

    if (isMajor) {
      const rl = 95;
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', (cx + rl * Math.cos(rad)).toFixed(1));
      txt.setAttribute('y', (cy + rl * Math.sin(rad) + 3.5).toFixed(1));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('class', 'cw-deg-lbl');
      txt.textContent = String(deg);
      g.appendChild(txt);
    }
  }
}

function initCompassWheel() {
  buildCompassTicks();
  applyMapHeading(0);

  const mini = $('compass');
  const northMini = $('bCompassNorth');
  const northWheel = $('cwNorthBtn');
  const closeBtn = $('bCloseCompass');
  const dial = $('cwDial');

  // Click chữ N trên la bàn mini hoặc vô lăng -> reset ngay về hướng Bắc 0°
  northMini.addEventListener('click', e => {
    e.stopPropagation();
    resetNorth();
  });
  northWheel.addEventListener('click', e => {
    e.stopPropagation();
    resetNorth();
  });

  // Click la bàn mini -> mở vô lăng; Nhấn đúp -> về Bắc 0°
  let miniClickTimer = null;
  mini.addEventListener('click', () => {
    clearTimeout(miniClickTimer);
    miniClickTimer = setTimeout(() => {
      setCompassExpanded(!compassExpanded);
    }, 180);
  });
  mini.addEventListener('dblclick', e => {
    e.preventDefault();
    clearTimeout(miniClickTimer);
    resetNorth();
  });
  mini.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setCompassExpanded(!compassExpanded);
    }
  });

  closeBtn.addEventListener('click', () => setCompassExpanded(false));

  // Click ra ngoài để thu gọn vô lăng mà vẫn giữ tư thế góc xoay trên la bàn mini
  document.addEventListener('pointerdown', e => {
    if (!compassExpanded) return;
    if (e.target.closest('#compassWrap')) return;
    setCompassExpanded(false);
  });

  // 1) Nhấn đúp trên vô lăng -> về hướng Bắc 0°
  dial.addEventListener('dblclick', e => {
    e.preventDefault();
    resetNorth();
  });

  // 2) Lăn chuột trên vòng tròn: 1° (giữ Shift: 10°)
  dial.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 10 : 1;
    const dir = e.deltaY > 0 ? 1 : -1;
    rawHeading = normDeg(mapHeading + dir * step);
    const det = (rawHeading === 0) ? 0 : (rawHeading % 90 === 0 ? 90 : (rawHeading % 45 === 0 ? 45 : null));
    applyMapHeading(rawHeading, {
      detent: det,
      detentLabel: det === 0 ? 'Bắt hướng Bắc (0°)' : (det ? `Mốc ${rawHeading}°` : `Tinh chỉnh ${step}°`)
    });
    if (det !== null) Sound.compassDetent(det);
  }, { passive: false });

  // 3) Giữ chuột / cảm ứng & kéo theo quỹ đạo tròn như vô lăng (có độ đầm + Smart Magnetic Detents)
  let steering = false;
  let steerPid = null;
  let prevAngle = 0;

  function ptrAngle(e) {
    const r = dial.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
  }

  dial.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('#cwNorthBtn')) return;
    e.preventDefault();
    steering = true;
    steerPid = e.pointerId;
    rawHeading = mapHeading;
    prevAngle = ptrAngle(e);
    dial.classList.add('is-rotating');
    if (dial.setPointerCapture) dial.setPointerCapture(e.pointerId);
  });

  dial.addEventListener('pointermove', e => {
    if (!steering || e.pointerId !== steerPid) return;
    const curAngle = ptrAngle(e);
    const delta = shortestDiff(curAngle, prevAngle);
    prevAngle = curAngle;
    if (Math.abs(delta) < 0.05) return;

    rawHeading = normDeg(rawHeading + delta * STEER_GAIN);
    const snapped = applyMagneticDetents(rawHeading);
    const detKey = snapped.detent !== null ? `${snapped.detent}:${snapped.deg}` : '';
    if (detKey && detKey !== lastDetentKey) {
      Sound.compassDetent(snapped.detent);
      if (snapped.detent === 0 || snapped.detent === 90) vibrate(8);
    }
    lastDetentKey = detKey;
    applyMapHeading(snapped.deg, { detent: snapped.detent, detentLabel: snapped.label });
  });

  function stopSteer(e) {
    if (!steering || (e.pointerId != null && e.pointerId !== steerPid)) return;
    steering = false;
    steerPid = null;
    dial.classList.remove('is-rotating');
    rawHeading = mapHeading;
  }

  dial.addEventListener('pointerup', stopSteer);
  dial.addEventListener('pointercancel', stopSteer);
}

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
      paint(activePlaced());
    } else {
      renderLegend();
    }
    cellPaneEl.style.pointerEvents = 'auto';
    cellPaneEl.style.opacity = String(gridOpacityAlpha);
    renderDock();
    renderTempUi();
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
      : (s => `${s.toFixed(1)} điểm · ${LV[level(s)][0]}`)(score(c, activePlaced()));

function mkCell(i) {
  const c = C[i];
  const ll = [];
  for (let j = 0; j < 8; j += 2) ll.push([c.p[j], c.p[j + 1]]);
  const p = L.polygon(ll, {
    renderer: cellRenderer,
    pane: 'cellPane',
    weight: 0.5,
    color: c.x ? '#94a3b8' : curGridTheme().plainLine,
    fillColor: c.x ? '#64748b' : curGridTheme().plainFill,
    fillOpacity: c.x ? 0.42 : curGridTheme().plainFillOp,
    weight: 0.95,
    opacity: curGridTheme().plainOp
  }).addTo(cellsL);
  p.on('click', e => { L.DomEvent.stopPropagation(e); cellClick(c, i); });
  p.on('mouseover', () => {
    if (sel !== i) {
      const th = curGridTheme();
      p.setStyle({
        weight: 2.6,
        color: th.hoverLine,
        opacity: 1,
        fillColor: th.hoverFill,
        fillOpacity: stage === 2 && !c.x ? 0.86 : th.hoverFillOp
      }).bringToFront();
    }
  });
  p.on('mouseout', () => {
    if (sel !== i) {
      p.setStyle(baseCellStyle(c));
    }
  });
  p.bindTooltip(() => tip(c), { sticky: true });
  polys[i] = p;
}

function paint(list) {
  const cnt = [0, 0, 0, 0, 0, 0];
  const th = curGridTheme();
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
        fillOpacity: focus === null || focus === l ? 0.72 : 0.06,
        color: th.heatLine,
        weight: 0.55,
        opacity: th.heatOp
      });
    } else {
      p.setStyle({
        fillColor: c.x ? '#64748b' : th.plainFill,
        fillOpacity: c.x ? 0.42 : th.plainFillOp,
        color: c.x ? '#94a3b8' : th.plainLine,
        weight: 0.95,
        opacity: th.plainOp
      });
    }
    if (sel === i) {
      p.setStyle({ weight: 3, color: th.selLine, opacity: 1 }).bringToFront();
    }
  });
  renderLegend(stage === 2 ? cnt : null);
}

const GRID_THEMES = {
  explore:   { plainLine: '#1e293b', plainOp: 0.72, plainFill: '#334155', plainFillOp: 0.08, heatLine: '#0f172a', heatOp: 0.42, hoverLine: '#0284c7', hoverFill: '#38bdf8', hoverFillOp: 0.36, selLine: '#0f172a' },
  analysis:  { plainLine: '#0f172a', plainOp: 0.78, plainFill: '#1e293b', plainFillOp: 0.08, heatLine: '#0f172a', heatOp: 0.48, hoverLine: '#d97706', hoverFill: '#fbbf24', hoverFillOp: 0.38, selLine: '#0f172a' },
  command:   { plainLine: '#38bdf8', plainOp: 0.72, plainFill: '#38bdf8', plainFillOp: 0.11, heatLine: '#ffffff', heatOp: 0.52, hoverLine: '#fde047', hoverFill: '#fde047', hoverFillOp: 0.40, selLine: '#ffffff' },
  satellite: { plainLine: '#f8fafc', plainOp: 0.85, plainFill: '#ffffff', plainFillOp: 0.12, heatLine: '#ffffff', heatOp: 0.65, hoverLine: '#fde047', hoverFill: '#fde047', hoverFillOp: 0.42, selLine: '#ffffff' }
};
const curGridTheme = () => GRID_THEMES[geoMode] || GRID_THEMES.explore;

function baseCellStyle(c) {
  const th = curGridTheme();
  if (stage === 2 && !c.x) {
    const s = score(c, activePlaced());
    const l = level(s);
    return {
      fillColor: LV[l][1],
      fillOpacity: focus === null || focus === l ? 0.72 : 0.06,
      color: th.heatLine,
      weight: 0.55,
      opacity: th.heatOp
    };
  }
  return {
    fillColor: c.x ? '#64748b' : th.plainFill,
    fillOpacity: c.x ? 0.42 : th.plainFillOp,
    color: c.x ? '#94a3b8' : th.plainLine,
    weight: 0.95,
    opacity: th.plainOp
  };
}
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

function selectCell(c, i, opts = {}) {
  if (sel !== null && polys[sel]) {
    polys[sel].setStyle(baseCellStyle(C[sel]));
  }
  sel = i;
  polys[i].setStyle({ weight: 3, color: curGridTheme().selLine, opacity: 1 }).bringToFront();

  if (c.x) {
    focusedTempId = null;
    if (!opts.silent) Sound.cellTick(0, true);
    renderTempUi();
    openDrawer(
      T('drw_cell_nan_title'),
      `${DN(DB[cur].ten)} · #${i + 1}`,
      `<p>${T('drw_cell_nan_desc')}</p>`
    );
    return;
  }

  const curPlaced = activePlaced();
  const ps = parts(c, curPlaced);
  const s = ps.reduce((a, p) => a + p.pt, 0);
  const baseScore = score(c, []);
  const delta = (!(game && !game.done) && tempStations.length) ? (s - baseScore) : 0;
  const deltaHtml = Math.abs(delta) >= 0.05
    ? `<span class="delta-chip tnum">${delta > 0 ? '+' : ''}${delta.toFixed(1)} ${T('pts')}</span>`
    : '';
  const l = level(s);
  const all = C.filter(k => !k.x).map(k => score(k, curPlaced));
  const r = 1 + all.filter(v => v > s).length;
  if (!opts.silent) Sound.cellTick(s, false);

  const unitOf = j => (j === 0 ? T('unit_pop') : UNIT[j]);
  const html = `
    <div class="score-hero">
      <div class="score-big tnum"><span id="animScore">0.0</span><span class="score-denom">/ 100</span></div>
      <span class="level-chip" style="background:${LV[l][1]};color:${LV[l][2]}">${T(`lv_${l}`)}</span>${deltaHtml}
    </div>
    <p class="rank-meta tnum">#<strong>${fmtInt(r)}</strong> / ${fmtInt(all.length)} ${T('cells_unit')} · Top ${Math.max(1, Math.round(100 * r / all.length))}%</p>
    ${ps.map((p, j) => `
      <div class="crit">
        <div class="crit-row">
          <b>${T(`crit_${j}`)}</b>
          <span class="crit-val tnum">${fmtInt(p.x)}${unitOf(j) ? ' ' + unitOf(j) : ''} · +${p.pt.toFixed(1)}</span>
        </div>
        <div class="bar"><i data-w="${(p.n * 100).toFixed(0)}%"></i></div>
      </div>
    `).join('')}
  `;
  const matchedTemp = findTempAtCoord(c.c);
  focusedTempId = matchedTemp ? matchedTemp.id : null;
  renderTempLayers();
  renderTempUi();
  openDrawer(T('drw_cell_title', { dist: DN(DB[cur].ten), idx: i + 1 }), `${curSize} m · ${c.c[0].toFixed(4)}, ${c.c[1].toFixed(4)}`, html);
  if (opts.silent) {
    $('animScore').textContent = s.toFixed(1);
    document.querySelectorAll('#drawerBody .bar i').forEach(el => { el.style.width = el.dataset.w; });
  } else {
    animateNumber($('animScore'), s);
    requestAnimationFrame(() => {
      document.querySelectorAll('#drawerBody .bar i').forEach(el => { el.style.width = el.dataset.w; });
    });
  }
}

/* ===== Các chế độ trong quận ===== */
function toggleHeatmap() {
  if (!gridReady || (game && !game.done)) return;
  stage = stage === 2 ? 1 : 2;
  Sound.heatmapToggle(stage === 2);
  paint(activePlaced());
  renderDock();
  setStatus(stage === 2
    ? 'Đang hiện bản đồ nhiệt 6 mức tiềm năng. Bấm mức ở chú giải để lọc.'
    : 'Đã tắt tô màu toàn quận. Bấm một ô bất kỳ để xem điểm.');
}

function toggleDistrictTop(opts = {}) {
  if (!gridReady || (game && !game.done)) return;
  if (topL.getLayers().length && !opts.refresh) {
    topL.clearLayers();
    Sound.drawerList('district', false);
    renderDock();
    setStatus(T('top_dist_hidden'));
    return;
  }
  topL.clearLayers();
  const curPlaced = activePlaced();
  const top10 = C.map((c, i) => ({ c, i, s: score(c, curPlaced) }))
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
      <span class="rank-name">${T('top_cell_label', { idx: o.i + 1 })}<span class="rank-meta-line tnum">${T('top_cell_meta', { pop: fmtInt(o.c.v[0]), dist: fmtInt(o.c.v[4]) })}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.s)][1]}"></span>${o.s.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  if (!opts.refresh) Sound.drawerList('district', true);
  openDrawer(T('drw_top_dist_title', { dist: DN(DB[cur].ten) }), T('top_dist_sub_2d'), listHtml);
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
  tempPinsL.clearLayers();
  tempEffectsL.clearLayers();
  tempPopOpen = false;
  topL.clearLayers();
  paint([]);
  closeDrawer();
  game = { picks: [], done: false };
  Sound.challengeStart();
  renderDock();
  renderTempUi();
  setStatus('Lượt 1/3: bấm một ô hợp lệ trên bản đồ để đặt trạm sạc đầu tiên.');
}

function exitChallenge() {
  game = null;
  placed = [];
  pins.clearLayers();
  effectsL.clearLayers();
  closeDrawer();
  renderTempLayers();
  paint(activePlaced());
  Sound.challengeExit();
  renderDock();
  renderTempUi();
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
  renderTempLayers();
  paint(activePlaced());
  renderDock();
  renderTempUi();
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
function toggleCityTop(opts = {}) {
  if (cur !== null) goOverview({ silent: true });
  cityOn = opts.refresh ? true : !cityOn;
  rankOn = false;
  cityL.clearLayers();

  if (!cityOn) {
    closeDrawer();
    Sound.drawerList('city', false);
    renderDock();
    setStatus(T('status_ready_2d'));
    return;
  }

  H.top_city.forEach((o, n) => {
    L.marker([o.lat, o.lon], {
      icon: L.divIcon({ className: '', html: `<div class="pin t">${n + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] })
    }).bindTooltip(`${DN(o.ten)} · ${o.score.toFixed(1)} ${T('pts')}`).on('click', () => openDistrict(o.slug, o.k)).addTo(cityL);
  });

  renderDock();
  const listHtml = `<div class="rank-list">${H.top_city.map((o, n) => `
    <button type="button" class="rank-item" data-s="${o.slug}" data-k="${o.k}">
      <span class="rank-num tnum">#${n + 1}</span>
      <span class="rank-name">${DN(o.ten)}<span class="rank-meta-line">${T('top_open_cell_hint', { size: curSize })}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.score)][1]}"></span>${o.score.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  if (!opts.refresh) Sound.drawerList('city', true);
  openDrawer(T('drw_top_city_title'), T('drw_top_sub', { size: curSize }), listHtml);
  $('drawerBody').onclick = e => {
    const r = e.target.closest('[data-s]');
    if (r) openDistrict(r.dataset.s, +r.dataset.k);
  };
  if (!opts.refresh) smoothBounds(allBounds(), { leftPad: [24, 68], rightPad: [window.innerWidth > 960 ? 390 : 24, 88] });
  setStatus(T('top_city_showing'));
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
      <span class="rank-name">${DN(d.ten)}<span class="rank-meta-line tnum">${fmtInt(d.st.n)} ${T('cells_unit')} · ${d.st.stations} ${T('stations_unit')}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(d.st.mean)][1]}"></span>${d.st.mean.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;

  Sound.drawerList('ranking', true);
  openDrawer(T('drw_rank_title'), T('drw_rank_sub', { size: curSize }), html);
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
  const valid = ['right', 'left'].includes(name) ? name : 'right';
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
    syncMapOverscan(false);
    syncTempAnchorPosition();
  });
}

/* ===== Phím tắt bàn phím (Esc & Space) ===== */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const snapMenu = $('snapMenu');
    if (snapMenu && snapMenu.matches(':popover-open')) return;
    if (compassExpanded) { setCompassExpanded(false); return; }
    if (tempPopOpen) { tempPopOpen = false; renderTempUi(); return; }
    if ($('drawer').classList.contains('open')) { Sound.drawerClose(); closeDrawer(); return; }
    if (game && !game.done) { exitChallenge(); return; }
    if (cur !== null) { goOverview(); }
  } else if (e.code === 'Space') {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) return;
    if (cur === null) {
      e.preventDefault();
      toggleCityHeatmap();
    } else if (!game || game.done) {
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
    if (cityHeatOn) {
      focus = null;
      loadAndRenderCityHeatmap(true);
    }
    if (cityOn) {
      cityOn = false;
      toggleCityTop();
    } else if (rankOn) {
      rankOn = false;
      toggleDistrictRanking();
    } else if (!cityHeatOn) {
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

/* ===== Trạm sạc tạm thời (nhiều ô + tính lại vùng ảnh hưởng 2 km + xóa 1/nhiều/tất cả) ===== */
function findTempAtCoord(latlng) {
  return tempStations.find(t => dist(t.latlng, latlng) < 25) || null;
}

function syncTempAnchorPosition() {
  const dockAnchor = document.querySelector('.dock-anchor');
  if (!dockAnchor) return;
  // Trên Desktop: #tempAnchor nằm chung cột flex bên trong .dock-anchor -> không bao giờ lọt đè ở mọi mức zoom
  if (isDesktopLayout()) {
    dockAnchor.style.bottom = '';
    return;
  }
  // Trên Mobile: khi Bottom Sheet #drawer đang mở, đẩy .dock-anchor lên đúng 10px trên đỉnh #drawer
  const drawer = $('drawer');
  if (drawer && drawer.classList.contains('open')) {
    const r = drawer.getBoundingClientRect();
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    if (r.height > 0) {
      const needed = Math.round(vh - r.top + 10);
      dockAnchor.style.bottom = `${Math.min(Math.max(18, needed), Math.max(18, vh - 80))}px`;
      return;
    }
  }
  dockAnchor.style.bottom = '';
}

function renderTempLayers(rippleLatLng) {
  tempPinsL.clearLayers();
  tempEffectsL.clearLayers();
  if (game && !game.done) return;

  tempStations.forEach((t, idx) => {
    L.circle(t.latlng, {
      pane: 'effectPane',
      radius: 2000,
      color: '#db2777',
      weight: 1.25,
      dashArray: '4 4',
      fillColor: '#db2777',
      fillOpacity: 0.055,
      interactive: false
    }).addTo(tempEffectsL);

    L.marker(t.latlng, {
      icon: L.divIcon({
        className: '',
        html: `<div class="pin temp${focusedTempId === t.id ? ' focused' : ''}">T${idx + 1}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      })
    }).bindTooltip(
      `<b>Trạm tạm T${idx + 1}</b><br>${t.districtName}${t.cellIdx >= 0 ? ` · Ô #${t.cellIdx + 1}` : ''}<br>Bấm để xóa trạm này`
    ).on('click', e => {
      L.DomEvent.stopPropagation(e);
      focusedTempId = t.id;
      tempPopOpen = false;
      Sound.filterLevel(true);
      if (gridReady && C.length) {
        const matchIdx = C.findIndex(c => !c.x && dist(c.c, t.latlng) < 25);
        if (matchIdx >= 0) {
          selectCell(C[matchIdx], matchIdx, { silent: true });
        } else {
          renderTempLayers();
          renderTempUi();
        }
      } else {
        renderTempLayers();
        renderTempUi();
      }
      setStatus(`Đang chọn trạm tạm T${idx + 1} (${t.districtName}). Bấm "Xóa trạm này" ở dưới để gỡ.`);
    }).addTo(tempPinsL);
  });

  if (rippleLatLng && !prefersReducedMotion()) {
    const rip = L.marker(rippleLatLng, {
      pane: 'effectPane',
      interactive: false,
      icon: L.divIcon({
        className: '',
        html: '<div class="ripple-wrap"><div class="ripple-ring" style="border-color:var(--pin-temp)"></div></div>',
        iconSize: [56, 56],
        iconAnchor: [28, 28]
      })
    }).addTo(tempEffectsL);
    setTimeout(() => tempEffectsL.removeLayer(rip), 950);
  }
}

function measureImpact(prevList, nextList) {
  if (!gridReady || !C.length) return { affected: 0, avgDelta: 0 };
  let affected = 0;
  let sumDelta = 0;
  for (const c of C) {
    if (c.x) continue;
    const d = score(c, nextList) - score(c, prevList);
    if (Math.abs(d) >= 0.05) {
      affected++;
      sumDelta += d;
    }
  }
  return { affected, avgDelta: affected ? sumDelta / affected : 0 };
}

function refreshAfterTempChange(actionLabel, prevList, rippleLatLng, autoHeatmap) {
  saveTempStations();
  renderTempLayers(rippleLatLng);
  const nextList = activePlaced();
  const impact = measureImpact(prevList, nextList);

  if (gridReady && C.length) {
    if (autoHeatmap && stage < 2) stage = 2;
    paint(nextList);
    renderDock();
    if (topL.getLayers().length) {
      topL.clearLayers();
      toggleDistrictTop();
    }
    if (sel !== null && C[sel] && $('drawer').classList.contains('open')) {
      selectCell(C[sel], sel, { silent: true });
    }
  } else if (cityHeatOn) {
    rebuildCityHeatFromCache();
  } else {
    renderLegend(lastCounts);
  }

  renderTempUi();
  if (impact.affected > 0) {
    const sign = impact.avgDelta > 0 ? '+' : '';
    setStatus(`${actionLabel} · Tính lại ${fmtInt(impact.affected)} ô vùng 2 km (TB ${sign}${impact.avgDelta.toFixed(1)} đ).`);
  } else {
    setStatus(actionLabel);
  }
}

function toggleTempAtSelectedCell() {
  if (game && !game.done) return;
  if (focusedTempId) {
    const target = tempStations.find(t => t.id === focusedTempId);
    if (target) {
      removeTempByIds([target.id]);
      return;
    }
    focusedTempId = null;
  }
  if (!gridReady || sel === null || !C[sel] || C[sel].x) return;
  const c = C[sel];
  const existing = findTempAtCoord(c.c);
  const prevList = activePlaced();

  if (existing) {
    removeTempByIds([existing.id]);
    return;
  }

  const sNow = score(c, prevList);
  const id = `ts_${Date.now()}_${tempSeq++}`;
  tempStations.push({
    id,
    latlng: [c.c[0], c.c[1]],
    slug: cur,
    districtName: DB[cur].ten,
    cellIdx: sel,
    size: curSize,
    score: sNow !== null ? +sNow.toFixed(1) : null
  });
  focusedTempId = id;
  Sound.placePin(Math.min(tempStations.length - 1, 2));
  vibrate(12);
  refreshAfterTempChange(`Đã đặt trạm tạm T${tempStations.length} (${DB[cur].ten} · Ô #${sel + 1})`, prevList, c.c, true);
}

function removeTempByIds(ids) {
  if (!ids.length) return;
  const idSet = new Set(ids);
  const prevList = activePlaced();
  const removedCount = tempStations.filter(t => idSet.has(t.id)).length;
  if (!removedCount) return;
  tempStations = tempStations.filter(t => !idSet.has(t.id));
  ids.forEach(id => selectedTempIds.delete(id));
  if (focusedTempId && idSet.has(focusedTempId)) focusedTempId = null;
  if (!tempStations.length) tempPopOpen = false;
  Sound.challengeExit();
  refreshAfterTempChange(
    removedCount === 1 ? 'Đã xóa 1 trạm tạm thời' : `Đã xóa ${removedCount} trạm tạm thời`,
    prevList,
    null,
    false
  );
}

function clearAllTempStations() {
  if (!tempStations.length) return;
  const count = tempStations.length;
  const prevList = activePlaced();
  tempStations = [];
  selectedTempIds.clear();
  focusedTempId = null;
  tempPopOpen = false;
  Sound.challengeExit();
  refreshAfterTempChange(`Đã xóa toàn bộ ${count} trạm tạm thời`, prevList, null, false);
}

function renderTempPopover() {
  const pop = $('tempPopover');
  if (!pop) return;
  const showPop = tempPopOpen && tempStations.length > 0 && !(game && !game.done);
  pop.hidden = !showPop;
  if (!showPop) return;

  // Dọn các id đã không còn tồn tại
  const validIds = new Set(tempStations.map(t => t.id));
  for (const id of [...selectedTempIds]) {
    if (!validIds.has(id)) selectedTempIds.delete(id);
  }

  $('tempTotalCount').textContent = String(tempStations.length);
  const chkAll = $('tempCheckAll');
  chkAll.checked = selectedTempIds.size === tempStations.length && tempStations.length > 0;
  chkAll.indeterminate = selectedTempIds.size > 0 && selectedTempIds.size < tempStations.length;

  const delSelBtn = $('bTempDelSel');
  delSelBtn.textContent = `Xóa đã chọn (${selectedTempIds.size})`;
  delSelBtn.disabled = selectedTempIds.size === 0;

  $('tempList').innerHTML = tempStations.map((t, idx) => `
    <div class="temp-row">
      <input type="checkbox" class="temp-check" data-temp-check="${t.id}" ${selectedTempIds.has(t.id) ? 'checked' : ''} aria-label="Chọn trạm tạm T${idx + 1}">
      <span class="temp-badge tnum">T${idx + 1}</span>
      <button type="button" class="temp-info-btn" data-temp-focus="${t.id}" title="Bay tới trạm T${idx + 1}">
        <span class="temp-info-title">${t.districtName}${t.cellIdx >= 0 ? ` · Ô #${t.cellIdx + 1}` : ''}</span>
        <span class="temp-info-meta tnum">Lưới ${t.size} m${t.score !== null ? ` · ${t.score.toFixed(1)} đ` : ''}</span>
      </button>
      <button type="button" class="temp-del-one" data-temp-del="${t.id}" aria-label="Xóa trạm T${idx + 1}" title="Xóa trạm này">&times;</button>
    </div>
  `).join('');
}

function renderTempUi() {
  const anchor = $('tempAnchor');
  const bar = $('tempBar');
  if (!anchor || !bar) return;

  if (game && !game.done) {
    anchor.hidden = true;
    $('tempPopover').hidden = true;
    return;
  }

  const hasValidSel = gridReady && sel !== null && C[sel] && !C[sel].x;
  const hasTemps = tempStations.length > 0;
  let focusedIdx = focusedTempId ? tempStations.findIndex(t => t.id === focusedTempId) : -1;
  if (focusedIdx < 0) focusedTempId = null;

  if (!hasValidSel && !hasTemps) {
    tempPopOpen = false;
    anchor.hidden = true;
    $('tempPopover').hidden = true;
    return;
  }

  anchor.hidden = false;
  const partsHtml = [];

  if (focusedIdx >= 0) {
    partsHtml.push(`<button id="bPlaceTemp" type="button" class="temp-btn danger-soft">${T('tmp_del_this', { n: focusedIdx + 1 })}</button>`);
  } else if (hasValidSel) {
    const existing = findTempAtCoord(C[sel].c);
    if (existing) {
      const exIdx = tempStations.indexOf(existing);
      focusedTempId = existing.id;
      partsHtml.push(`<button id="bPlaceTemp" type="button" class="temp-btn danger-soft">${T('tmp_del_this', { n: exIdx + 1 })}</button>`);
    } else {
      partsHtml.push(`<button id="bPlaceTemp" type="button" class="temp-btn primary">${T('tmp_place_btn')}</button>`);
    }
  }

  if (hasTemps) {
    partsHtml.push(`<button id="bTempTogglePop" type="button" class="temp-btn ghost" aria-expanded="${tempPopOpen}">${T('tmp_list_btn')} (<span class="tnum">${tempStations.length}</span>)</button>`);
    partsHtml.push(`<button id="bTempQuickClear" type="button" class="temp-btn danger-ghost">${T('tmp_clear_all')}</button>`);
  } else {
    tempPopOpen = false;
  }

  bar.innerHTML = partsHtml.join('');

  if ($('bPlaceTemp')) $('bPlaceTemp').onclick = toggleTempAtSelectedCell;
  if ($('bTempTogglePop')) {
    $('bTempTogglePop').onclick = () => {
      tempPopOpen = !tempPopOpen;
      Sound.snapMenuOpen(tempPopOpen);
      renderTempUi();
    };
  }
  if ($('bTempQuickClear')) $('bTempQuickClear').onclick = clearAllTempStations;

  renderTempPopover();
  requestAnimationFrame(syncTempAnchorPosition);
}

function initTempManager() {
  $('tempCheckAll').addEventListener('change', e => {
    if (e.target.checked) tempStations.forEach(t => selectedTempIds.add(t.id));
    else selectedTempIds.clear();
    renderTempPopover();
  });
  $('bCloseTempPop').addEventListener('click', () => {
    tempPopOpen = false;
    Sound.snapMenuOpen(false);
    renderTempUi();
  });
  $('bTempDelSel').addEventListener('click', () => removeTempByIds([...selectedTempIds]));
  $('bTempDelAllPop').addEventListener('click', clearAllTempStations);
  $('tempList').addEventListener('change', e => {
    const chk = e.target.closest('[data-temp-check]');
    if (!chk) return;
    if (chk.checked) selectedTempIds.add(chk.dataset.tempCheck);
    else selectedTempIds.delete(chk.dataset.tempCheck);
    renderTempPopover();
  });
  $('tempList').addEventListener('click', e => {
    const delBtn = e.target.closest('[data-temp-del]');
    if (delBtn) {
      removeTempByIds([delBtn.dataset.tempDel]);
      return;
    }
    const focusBtn = e.target.closest('[data-temp-focus]');
    if (focusBtn) {
      const t = tempStations.find(item => item.id === focusBtn.dataset.tempFocus);
      if (!t) return;
      if (prefersReducedMotion()) map.setView(t.latlng, Math.max(map.getZoom(), 14));
      else map.flyTo(t.latlng, Math.max(map.getZoom(), 14), { duration: 0.5 });
    }
  });
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => syncTempAnchorPosition());
    if ($('drawer')) ro.observe($('drawer'));
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      syncMapOverscan(false);
      syncTempAnchorPosition();
    });
  }
  renderTempLayers();
  renderTempUi();
}

/* ===== GeoFusion 3-Mode Controller (Explore · Analysis · Command) ===== */
const MODE_LABELS = {
  explore: 'Explore Mode — Nền sáng tối giản, dễ quan sát và định vị',
  analysis: 'Analysis Mode — Nền địa hình khoa học (hillshade) & phân tích AHP chuẩn 2D',
  command: 'Command Mode — Nền tối Dark Intelligence, giám sát mật độ & vùng ảnh hưởng 2 km',
  satellite: 'Vệ tinh — Ảnh vệ tinh thực tế Esri World Imagery + nhãn địa danh'
};

function applyGeoMode(mode, opts = {}) {
  const valid = VALID_MODES.includes(mode) ? mode : 'explore';
  geoMode = valid;
  localStorage.setItem(MODE_KEY, valid);
  document.documentElement.setAttribute('data-mode', valid);

  document.querySelectorAll('#modeBar .mode-btn').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.mode === valid));
  });

  if (!tileFallback) {
    const nextUrl = TILE_SOURCES[valid] || TILE_SOURCES.explore;
    if (baseLayer._url !== nextUrl) baseLayer.setUrl(nextUrl);
  }
  const refUrl = valid === 'explore' ? TILE_SOURCES.exploreRef : (valid === 'satellite' ? TILE_SOURCES.satelliteRef : null);
  if (refUrl && !tileFallback) {
    if (refLayer._url !== refUrl) refLayer.setUrl(refUrl);
    if (!map.hasLayer(refLayer)) refLayer.addTo(map);
  } else if (map.hasLayer(refLayer)) {
    map.removeLayer(refLayer);
  }

  applyTheme(valid === 'command' ? 'dark' : 'light');
  if (cur !== null && gridReady) paint(activePlaced());

  if (!opts.silent) {
    Sound.snapApply(valid === 'command' ? 'bottom' : (valid === 'analysis' ? 'left' : 'right'));
    if (valid === 'analysis' && cur !== null && gridReady && stage < 2 && !(game && !game.done)) {
      stage = 2;
      paint(activePlaced());
      renderDock();
    }
    setStatus(T('status_mode_switched', { mode: T(`mode_${valid}`) }));
  }
}

function initGeoModes() {
  const bar = $('modeBar');
  if (bar) {
    bar.addEventListener('click', e => {
      const btn = e.target.closest('[data-mode]');
      if (btn && btn.dataset.mode !== geoMode) applyGeoMode(btn.dataset.mode);
    });
  }
  applyGeoMode(geoMode, { silent: true });
}

function applyGridOpacity2D(alpha) {
  gridOpacityAlpha = alpha;
  if (cellPaneEl) {
    cellPaneEl.style.transition = 'opacity 180ms ease';
    if (gridReady) cellPaneEl.style.opacity = String(alpha);
  }
  const chPane = map.getPane('cityHeatPane');
  if (chPane) {
    chPane.style.transition = 'opacity 180ms ease';
    chPane.style.opacity = String(alpha);
  }
}

function syncDistrictSelectLabels() {
  const sel = $('districtSelect');
  if (!sel) return;
  Array.from(sel.options).forEach(opt => {
    if (!opt.value) opt.textContent = T('all_districts');
    else if (DB[opt.value]) opt.textContent = DN(DB[opt.value].ten);
  });
}

function initI18nAndOpacity() {
  if (window.EV_I18N) {
    window.EV_I18N.applyDom();
    syncDistrictSelectLabels();
    if ($('bLang')) $('bLang').onclick = () => {
      const toEn = window.EV_I18N.getLang() !== 'en';
      Sound.langSwitch(toEn);
      window.EV_I18N.toggleLang();
    };
    window.EV_I18N.onChange(() => {
      syncDistrictSelectLabels();
      renderLegend(lastCounts);
      renderDock();
      renderTempUi();
      if (rankOn) { rankOn = false; toggleDistrictRanking(); }
      else if (cityOn && $('drawer').classList.contains('open')) { toggleCityTop({ refresh: true }); }
      else if (cur !== null && topL.getLayers().length && $('drawer').classList.contains('open') && sel === null && !(window.StationDiscovery && window.StationDiscovery.getActiveId())) {
        toggleDistrictTop({ refresh: true });
      }
      else if (cur !== null && sel !== null && C[sel] && $('drawer').classList.contains('open') && !(window.StationDiscovery && window.StationDiscovery.getActiveId())) {
        selectCell(C[sel], sel, { silent: true });
      }
      setStatus(T('status_ready_2d'));
    });
  }
  if (window.GridOpacityControl && $('gridOpacityMount')) {
    window.GridOpacityControl.init({
      mountTriggerEl: $('gridOpacityMount'),
      onApply: applyGridOpacity2D
    });
  }
}

/* ===== Khởi động giao diện ===== */
initGeoModes();
initCompassWheel();
initSizeSwitcher();
initSnapAndDrag();
initTempManager();
initI18nAndOpacity();
renderDock();
setStatus(T('status_ready_2d'));
