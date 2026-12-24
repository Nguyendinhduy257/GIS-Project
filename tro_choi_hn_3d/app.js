/* ===== GeoFusion 3D — MapLibre GL JS WebGL 3D (dùng chung dữ liệu ../tro_choi_hn/data/) ===== */
const $ = id => document.getElementById(id);

if (!window.HN_DATA) {
  $('statusTip').textContent = 'Không tìm thấy ../tro_choi_hn/data/hn.js.';
  throw new Error('thiếu data/hn.js');
}
if (!window.maplibregl) {
  $('statusTip').textContent = 'Không tải được thư viện MapLibre GL JS (cần kết nối mạng để nạp WebGL).';
  throw new Error('thiếu maplibregl');
}

const DATA_BASE = '../tro_choi_hn/data';
const H = window.HN_DATA;
const W = H.weights;
const DB = Object.fromEntries(H.districts.map(d => [d.slug, d]));

const KEYS = ['pop', 'apt', 'poi', 'road', 'charger'];
const NAME = ['Dân số trong ô', 'Chung cư (500 m)', 'Điểm đến (500 m)', 'Cách đường trục chính', 'Cách trạm sạc gần nhất'];
const UNIT = ['người', '', '', 'm', 'm'];
const LV = [
  ['Thấp', '#94a3b8', '#0f172a'],
  ['TB thấp', '#38bdf8', '#082f49'],
  ['Trung bình', '#2dd4bf', '#042f2e'],
  ['TB tốt', '#10b981', '#022c22'],
  ['Tốt', '#059669', '#ffffff'],
  ['Rất tốt', '#f59e0b', '#1c1917']
];
const CUT = [20, 35, 50, 65, 80];

const W_POP = 100 * W.pop;
const W_APT = 100 * W.apt;
const W_POI = 100 * W.poi;
const W_ROAD = 100 * W.road;
const W_CHG = 100 * W.charger;

let C = [];
let LH = [];

const clamp = x => Math.max(0, Math.min(1, x));
const tf = (j, x) => (H.log && j < 3) ? Math.log1p(x) : x;
const fmtInt = n => Math.round(n).toLocaleString('vi-VN');
const level = s => { let i = 0; while (i < 5 && s >= CUT[i]) i++; return i; };
const prefersReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const dist = (a, b) => Math.hypot(
  (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180),
  (a[0] - b[0]) * 110540
);

function nrm(j, x) {
  if (j === 4) return Math.min(x, 2000) / 2000;
  const [lo, hi] = LH[j];
  const n = hi === lo ? 0 : clamp((tf(j, x) - lo) / (hi - lo));
  return j === 3 ? 1 - n : n;
}

function parts(c, placedList) {
  let d = c.v[4];
  for (const p of placedList) d = Math.min(d, dist(c.c, p));
  return [...c.v.slice(0, 4), d].map((x, j) => {
    const n = nrm(j, x);
    return { x, n, pt: 100 * W[KEYS[j]] * n };
  });
}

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

/* ===== Âm thanh Web Audio API ===== */
const Sound = (() => {
  let ctx = null;
  let enabled = localStorage.getItem('evgis3d_sound') !== '0';
  function ac() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(f, dur = 0.08, type = 'sine', gain = 0.05, delay = 0) {
    const a = ac();
    if (!a) return;
    const t0 = a.currentTime + delay;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(a.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  function sweep(f0, f1, dur = 0.07, type = 'sine', gain = 0.045, delay = 0) {
    const a = ac();
    if (!a) return;
    const t0 = a.currentTime + delay;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(a.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  return {
    isOn: () => enabled,
    toggle() {
      enabled = !enabled;
      localStorage.setItem('evgis3d_sound', enabled ? '1' : '0');
      if (enabled) tone(587.33, 0.09);
      return enabled;
    },
    click(s) { tone(s == null ? 180 : 330 + clamp(s / 100) * 480, 0.08); },
    place(k) { tone([440, 554.37, 659.25][Math.min(k, 2)], 0.13, 'triangle', 0.06); },
    remove() { tone(330, 0.1, 'triangle', 0.045); },
    detent(kind) {
      if (kind === 0) { tone(880, 0.06); tone(1318.5, 0.08, 'sine', 0.035, 0.035); }
      else if (kind === 90) tone(523.25, 0.055, 'triangle', 0.05);
      else if (kind === 45) tone(659.25, 0.04, 'sine', 0.035);
      else if (kind === 15) tone(783.99, 0.025, 'sine', 0.02);
    },
    mode() { tone(493.88, 0.07, 'triangle', 0.045); tone(740, 0.08, 'sine', 0.04, 0.04); },
    langSwitch(toEn) {
      if (toEn) {
        tone(587.33, 0.07, 'triangle', 0.048);
        tone(880, 0.09, 'sine', 0.045, 0.045);
      } else {
        tone(783.99, 0.07, 'triangle', 0.048);
        tone(523.25, 0.09, 'sine', 0.045, 0.045);
      }
    },
    snapMenuOpen(isOpen) {
      if (isOpen) { tone(440, 0.055, 'sine', 0.04); tone(659.25, 0.07, 'sine', 0.04, 0.035); }
      else { tone(587.33, 0.055, 'sine', 0.035); tone(392, 0.07, 'sine', 0.035, 0.035); }
    },
    snapApply(preset) {
      const mul = preset === 'left' ? 1.08 : 1;
      tone(196 * mul, 0.065, 'triangle', 0.055);
      tone(783.99 * mul, 0.08, 'sine', 0.045, 0.04);
    },
    dragDrop() { tone(220, 0.06, 'sine', 0.055); tone(146.83, 0.07, 'triangle', 0.04, 0.03); },
    snapMenuOpen(isOpen) {
      if (isOpen) sweep(420, 840, 0.065, 'sine', 0.045);
      else sweep(680, 390, 0.055, 'sine', 0.038);
    },
    snapApply(preset) {
      const mul = preset === 'left' ? 1.06 : 1;
      tone(164.81 * mul, 0.065, 'triangle', 0.06);
      sweep(783.99 * mul, 1046.5 * mul, 0.07, 'sine', 0.045, 0.045);
    },
    dragDrop() {
      sweep(185, 78, 0.08, 'sine', 0.07);
    }
  };
})();

/* ===== State chính ===== */
const VALID_SIZES = [200, 250, 500];
const SIZE_KEY = 'evgis3d_grid_size';
const MODE_KEY = 'evgis3d_mode';
const TEMP_KEY = 'evgis3d_temp_stations';
const VALID_MODES = ['explore', 'analysis', 'command', 'satellite'];

let curSize = VALID_SIZES.includes(+localStorage.getItem(SIZE_KEY)) ? +localStorage.getItem(SIZE_KEY) : 250;
let geoMode = VALID_MODES.includes(localStorage.getItem(MODE_KEY)) ? localStorage.getItem(MODE_KEY) : 'command';
let cur = null;
let sel = null;
let hoverIdx = null;
let focus = null;
let cellBoxes3D = []; // Cache AABB 3D trong không gian Web Mercator để ray-picking chuẩn xác 100%
let heatmapOn = true;
let cityHeatOn = false;
let cityOn = false;
let rankOn = false;
let topOn = false;
let gridReady = false;
let token = 0;
let cityHeatToken = 0;
let cityHeatData = null;
let cityHeatDataSize = null;
let cityHeatCounts = null;
let lastCounts = null;

let tempStations = [];
const selectedTempIds = new Set();
let tempPopOpen = false;
let focusedTempId = null;
let tempSeq = 1;
const tempMarkers = [];
const topMarkers = [];

function loadTempStations() {
  try {
    const arr = JSON.parse(localStorage.getItem(TEMP_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr.filter(t => t && Array.isArray(t.latlng) && t.latlng.length === 2).map(t => ({
      id: String(t.id || `ts3d_${tempSeq++}`),
      latlng: [Number(t.latlng[0]), Number(t.latlng[1])],
      slug: String(t.slug || ''),
      districtName: String(t.districtName || 'Hà Nội'),
      cellIdx: Number.isInteger(t.cellIdx) ? t.cellIdx : -1,
      size: VALID_SIZES.includes(+t.size) ? +t.size : 250,
      score: Number.isFinite(+t.score) ? +t.score : null
    }));
  } catch { return []; }
}
function saveTempStations() {
  try { localStorage.setItem(TEMP_KEY, JSON.stringify(tempStations)); } catch {}
}
tempStations = loadTempStations();
if (tempStations.length) tempSeq = tempStations.length + 1;
const activePlaced = () => tempStations.map(t => t.latlng);

function syncScaleData(size) {
  const sc = window.HN_SCALES && window.HN_SCALES[String(size)];
  if (!sc) return;
  H.districts.forEach(d => {
    if (sc.districts && sc.districts[d.slug]) d.st = sc.districts[d.slug];
  });
  if (sc.top_city) H.top_city = sc.top_city;
}
syncScaleData(curSize);

/* ===== Khởi tạo MapLibre GL JS (WebGL 3D) ===== */
const BASE_TILES = {
  explore: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'
  ],
  exploreRef: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
  ],
  analysis: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'
  ],
  command: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
  ],
  commandRef: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
  ],
  satellite: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
  ],
  satelliteRef: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
  ]
};

const is3dMode = () => (geoMode === 'command' || geoMode === 'satellite');

const map = new maplibregl.Map({
  container: 'map',
  center: [105.78, 21.02],
  zoom: 10.1,
  pitch: is3dMode() ? 50 : (geoMode === 'explore' ? 22 : 0),
  bearing: 0,
  antialias: true,
  maxPitch: 68,
  style: {
    version: 8,
    sources: {
      'base-explore': { type: 'raster', tiles: BASE_TILES.explore, tileSize: 256, attribution: 'Tiles &copy; Esri' },
      'ref-explore': { type: 'raster', tiles: BASE_TILES.exploreRef, tileSize: 256 },
      'base-analysis': { type: 'raster', tiles: BASE_TILES.analysis, tileSize: 256 },
      'base-command': { type: 'raster', tiles: BASE_TILES.command, tileSize: 256 },
      'ref-command': { type: 'raster', tiles: BASE_TILES.commandRef, tileSize: 256 },
      'base-satellite': { type: 'raster', tiles: BASE_TILES.satellite, tileSize: 256, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics' },
      'ref-satellite': { type: 'raster', tiles: BASE_TILES.satelliteRef, tileSize: 256 }
    },
    layers: [
      { id: 'base-explore', type: 'raster', source: 'base-explore', layout: { visibility: 'none' } },
      { id: 'ref-explore', type: 'raster', source: 'ref-explore', layout: { visibility: 'none' } },
      { id: 'base-analysis', type: 'raster', source: 'base-analysis', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.25 } },
      { id: 'base-command', type: 'raster', source: 'base-command', layout: { visibility: 'visible' } },
      { id: 'ref-command', type: 'raster', source: 'ref-command', layout: { visibility: 'visible' }, paint: { 'raster-opacity': 0.85 } },
      { id: 'base-satellite', type: 'raster', source: 'base-satellite', layout: { visibility: 'none' } },
      { id: 'ref-satellite', type: 'raster', source: 'ref-satellite', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.9 } }
    ]
  }
});

map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

const hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });

/* ===== Tiện ích GeoJSON ===== */
function districtsGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: H.districts.map(d => ({
      type: 'Feature',
      properties: {
        slug: d.slug,
        ten: d.ten,
        n: d.st.n,
        mean: d.st.mean,
        stations: d.st.stations,
        color: LV[level(d.st.mean)][1],
        isCur: cur === d.slug ? 1 : 0
      },
      geometry: d.geom
    }))
  };
}

const STATIONS_LIST = window.StationDiscovery ? window.StationDiscovery.getStations() : [];
const STN_BOLT_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6.5L9.5 22 20 10h-6.5L13 2z"/></svg>';
let selectedStationId = null;
let stationDomMarkers = [];

function clearStationDomMarkers() {
  stationDomMarkers.forEach(m => m.remove());
  stationDomMarkers = [];
}

function selectStation3D(st) {
  selectedStationId = st.station_id;
  renderStationMarkers3D();
  const targetZoom = Math.max(map.getZoom(), 14.2);
  map.easeTo({
    center: [st.lon, st.lat],
    zoom: targetZoom,
    duration: prefersReducedMotion() ? 0 : 480
  });
  if (window.StationDiscovery) {
    window.StationDiscovery.openStation(st, {
      getScreenPoint: s => map.project([s.lon, s.lat]),
      onClose: () => {
        selectedStationId = null;
        renderStationMarkers3D();
      }
    });
  }
  if (Sound && Sound.click) Sound.click(82);
}

function addStationDomMarker3D(st) {
  const isSel = selectedStationId === st.station_id;
  const isDim = selectedStationId !== null && !isSel;
  const opCls = st.operator && st.operator.toLowerCase().includes('vinfast') ? 'op-vinfast' : 'op-other';
  const offCls = st.status === 'Ngừng hoạt động' ? 'st-off' : '';

  const wrap = document.createElement('div');
  wrap.className = 'stn-mk-wrap';
  const el = document.createElement('div');
  el.className = `stn-mk ${opCls} ${offCls}${isSel ? ' is-selected' : ''}${isDim ? ' is-dimmed' : ''}`;
  el.dataset.stnId = st.station_id;
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-label', window.StationDiscovery ? window.StationDiscovery.displayName(st) : st.station_id);
  el.innerHTML = STN_BOLT_SVG;
  wrap.appendChild(el);

  el.addEventListener('mouseenter', () => {
    hoverPopup.remove();
    if (!window.StationDiscovery) return;
    const pt = map.project([st.lon, st.lat]);
    window.StationDiscovery.showPreview(st, pt.x, pt.y);
  });
  el.addEventListener('mouseleave', () => {
    if (window.StationDiscovery) window.StationDiscovery.hidePreview();
  });
  el.addEventListener('click', e => {
    e.stopPropagation();
    hoverPopup.remove();
    selectStation3D(st);
  });

  const mk = new maplibregl.Marker({ element: wrap, anchor: 'center' })
    .setLngLat([st.lon, st.lat])
    .addTo(map);
  if (isSel) mk.getElement().style.zIndex = '25';
  stationDomMarkers.push(mk);
}

function renderStationMarkers3D() {
  if (!mapLoaded) return;
  clearStationDomMarkers();
  if (!STATIONS_LIST.length) return;

  const z = map.getZoom();
  const canvas = map.getCanvas();
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const pad = 60;

  const visible = [];
  for (const st of STATIONS_LIST) {
    const pt = map.project([st.lon, st.lat]);
    const inView = pt.x >= -pad && pt.x <= w + pad && pt.y >= -pad && pt.y <= h + pad;
    if (inView || st.station_id === selectedStationId) {
      visible.push({ st, pt });
    }
  }

  if (z >= 13) {
    visible.forEach(({ st }) => addStationDomMarker3D(st));
    if (window.StationDiscovery) window.StationDiscovery.updateConnector();
    return;
  }

  // Smart Marker Clustering theo lưới pixel màn hình 3D khi zoom < 13
  const gridPx = z <= 10 ? 54 : 46;
  const buckets = new Map();
  let selectedItem = null;

  for (const item of visible) {
    if (item.st.station_id === selectedStationId) {
      selectedItem = item;
      continue;
    }
    const key = `${Math.floor(item.pt.x / gridPx)},${Math.floor(item.pt.y / gridPx)}`;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(item.st);
  }

  buckets.forEach(group => {
    if (group.length === 1) {
      addStationDomMarker3D(group[0]);
      return;
    }
    let latSum = 0, lonSum = 0;
    for (const s of group) { latSum += s.lat; lonSum += s.lon; }
    const cLat = latSum / group.length;
    const cLon = lonSum / group.length;
    const sz = group.length >= 25 ? 40 : (group.length >= 10 ? 35 : 30);

    const wrap = document.createElement('div');
    wrap.className = 'stn-cluster-wrap';
    const el = document.createElement('div');
    el.className = `stn-cluster${selectedStationId !== null ? ' is-dimmed' : ''}`;
    el.style.width = `${sz}px`;
    el.style.height = `${sz}px`;
    el.title = `${group.length} trạm sạc — Bấm để phóng to tách cụm`;
    el.textContent = String(group.length);
    wrap.appendChild(el);

    el.addEventListener('click', e => {
      e.stopPropagation();
      hoverPopup.remove();
      if (window.StationDiscovery) window.StationDiscovery.hidePreview();
      map.easeTo({
        center: [cLon, cLat],
        zoom: Math.min(15, z + 2.5),
        duration: prefersReducedMotion() ? 0 : 450
      });
    });

    const mk = new maplibregl.Marker({ element: wrap, anchor: 'center' })
      .setLngLat([cLon, cLat])
      .addTo(map);
    stationDomMarkers.push(mk);
  });

  if (selectedItem) {
    addStationDomMarker3D(selectedItem.st);
  }
  if (window.StationDiscovery) window.StationDiscovery.updateConnector();
}

function stationsGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: STATIONS_LIST.map(s => ({
      type: 'Feature',
      properties: { station_id: s.station_id },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] }
    }))
  };
}

function circlePolygon(lat, lon, radiusM, steps = 56) {
  const coords = [];
  const dLat = radiusM / 110540;
  const dLon = radiusM / (111320 * Math.cos(lat * Math.PI / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}

function tempCirclesGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: tempStations.map((t, idx) => ({
      type: 'Feature',
      properties: { idx: idx + 1 },
      geometry: circlePolygon(t.latlng[0], t.latlng[1], 2000)
    }))
  };
}

function cellPolygonCoords(p) {
  return [[
    [p[1], p[0]], [p[3], p[2]], [p[5], p[4]], [p[7], p[6]], [p[1], p[0]]
  ]];
}

function boundsOfGeom(geom) {
  const b = new maplibregl.LngLatBounds();
  const addRing = ring => ring.forEach(pt => b.extend(pt));
  if (geom.type === 'Polygon') geom.coordinates.forEach(addRing);
  else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(poly => poly.forEach(addRing));
  return b;
}

function allDistrictsBounds() {
  const b = new maplibregl.LngLatBounds();
  H.districts.forEach(d => b.extend(boundsOfGeom(d.geom)));
  return b;
}

/* ===== Nạp dữ liệu script cục bộ (tương thích ../tro_choi_hn/data/) ===== */
const scriptPromises = {};
function loadScript(src) {
  if (scriptPromises[src]) return scriptPromises[src];
  scriptPromises[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => { delete scriptPromises[src]; rej(new Error('thiếu file')); };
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
    if (window.HN_CELLS_BY_SIZE[key][slug]) return window.HN_CELLS_BY_SIZE[key][slug];
    throw new Error('rỗng');
  });
}

/* ===== Xây dựng các lớp WebGL 2D & 3D khi bản đồ sẵn sàng ===== */
let mapLoaded = false;

/* ===== 3D Ray-Box Picking chuẩn xác từng pixel (khắc phục lỗi hit-test 2D footprint của fill-extrusion) ===== */
function invertMat4(m) {
  const out = new Float64Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

function unprojectNDC(invM, nx, ny, nz) {
  const w = invM[3] * nx + invM[7] * ny + invM[11] * nz + invM[15];
  if (!w) return null;
  return [
    (invM[0] * nx + invM[4] * ny + invM[8] * nz + invM[12]) / w,
    (invM[1] * nx + invM[5] * ny + invM[9] * nz + invM[13]) / w,
    (invM[2] * nx + invM[6] * ny + invM[10] * nz + invM[14]) / w
  ];
}

function pickCellAtPoint(pt) {
  if (!gridReady || !cellBoxes3D.length || !map.transform) return null;
  const extrudeActive = heatmapOn && is3dMode() && map.getPitch() > 8;
  const mat = map.transform.mercatorMatrix;
  if (!extrudeActive || !mat) {
    const hit = map.queryRenderedFeatures(pt, { layers: ['cells-fill'] });
    if (!hit.length) return null;
    const idx = hit[0].properties.idx;
    return cellBoxes3D[idx] || null;
  }

  const invM = invertMat4(mat);
  if (!invM) return null;
  const canvas = map.getCanvas();
  const nx = (pt.x / canvas.clientWidth) * 2 - 1;
  const ny = 1 - (pt.y / canvas.clientHeight) * 2;
  const p0 = unprojectNDC(invM, nx, ny, -1);
  const p1 = unprojectNDC(invM, nx, ny, 1);
  if (!p0 || !p1) return null;

  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const invX = dx !== 0 ? 1 / dx : 1e18;
  const invY = dy !== 0 ? 1 / dy : 1e18;
  const invZ = dz !== 0 ? 1 / dz : 1e18;

  let bestT = Infinity;
  let bestBox = null;

  for (let i = 0; i < cellBoxes3D.length; i++) {
    const b = cellBoxes3D[i];
    // Kiểm tra giao cắt tia 3D với AABB (slab method)
    let tx1 = (b.minX - p0[0]) * invX;
    let tx2 = (b.maxX - p0[0]) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    let ty1 = (b.minY - p0[1]) * invY;
    let ty2 = (b.maxY - p0[1]) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));
    if (tmax < tmin) continue;

    let tz1 = (0 - p0[2]) * invZ;
    let tz2 = (b.maxZ - p0[2]) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0, tmin) && tmin < bestT) {
      bestT = tmin;
      bestBox = b;
    }
  }
  return bestBox;
}

function setHoverCell(idx) {
  if (hoverIdx === idx) return;
  hoverIdx = idx;
  if (!mapLoaded) return;
  const f = idx == null ? ['==', ['get', 'idx'], -1] : ['==', ['get', 'idx'], idx];
  const is3d = heatmapOn && is3dMode() && map.getPitch() > 8;
  map.setFilter('cells-hover-extrude', f);
  map.setFilter('cells-hover-fill', f);
  map.setFilter('cells-hover-line', f);
  map.setLayoutProperty('cells-hover-extrude', 'visibility', (idx != null && is3d) ? 'visible' : 'none');
  map.setLayoutProperty('cells-hover-fill', 'visibility', (idx != null && !is3d) ? 'visible' : 'none');
  map.setLayoutProperty('cells-hover-line', 'visibility', idx != null ? 'visible' : 'none');
}

function buildDistrictCellsGeoJSON(placedList) {
  const cnt = [0, 0, 0, 0, 0, 0];
  const features = [];
  const boxes = new Array(C.length);
  const meterScale = maplibregl.MercatorCoordinate.fromLngLat([105.85, 21.02], 0).meterInMercatorCoordinateUnits();

  for (let i = 0; i < C.length; i++) {
    const c = C[i];
    const p = c.p;
    const m0 = maplibregl.MercatorCoordinate.fromLngLat([p[1], p[0]], 0);
    const m1 = maplibregl.MercatorCoordinate.fromLngLat([p[3], p[2]], 0);
    const m2 = maplibregl.MercatorCoordinate.fromLngLat([p[5], p[4]], 0);
    const m3 = maplibregl.MercatorCoordinate.fromLngLat([p[7], p[6]], 0);
    const minX = Math.min(m0.x, m1.x, m2.x, m3.x);
    const maxX = Math.max(m0.x, m1.x, m2.x, m3.x);
    const minY = Math.min(m0.y, m1.y, m2.y, m3.y);
    const maxY = Math.max(m0.y, m1.y, m2.y, m3.y);

    if (c.x) {
      boxes[i] = { idx: i, lv: 6, score: null, minX, maxX, minY, maxY, maxZ: 12 * meterScale };
      features.push({
        type: 'Feature',
        properties: { idx: i, lv: 6, color: '#64748b', h: 12, op: focus === null ? 0.35 : 0.07, sel: sel === i ? 1 : 0 },
        geometry: { type: 'Polygon', coordinates: cellPolygonCoords(p) }
      });
      continue;
    }
    const s = scoreFast(c, placedList);
    const l = level(s);
    cnt[l]++;
    const active = focus === null || focus === l;
    const h = active ? Math.round(28 + Math.pow(s / 100, 2.2) * 520) : 14;
    boxes[i] = { idx: i, lv: l, score: +s.toFixed(1), minX, maxX, minY, maxY, maxZ: h * meterScale };
    features.push({
      type: 'Feature',
      properties: {
        idx: i,
        lv: l,
        score: +s.toFixed(1),
        color: LV[l][1],
        h,
        op: active ? 0.84 : 0.08,
        sel: sel === i ? 1 : 0
      },
      geometry: { type: 'Polygon', coordinates: cellPolygonCoords(p) }
    });
  }
  cellBoxes3D = boxes;
  return { fc: { type: 'FeatureCollection', features }, cnt };
}

function updateCellsLayers() {
  if (!mapLoaded) return;
  const cellsSrc = map.getSource('cells');
  if (!cellsSrc) return;
  if (!gridReady || !C.length) {
    cellsSrc.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const { fc, cnt } = buildDistrictCellsGeoJSON(activePlaced());
  cellsSrc.setData(fc);
  renderLegend(heatmapOn ? cnt : null);
  syncCellsLayerVisibility();
}

const T = (k, p) => (window.EV_I18N ? window.EV_I18N.t(k, p) : k);
const DN = name => (window.EV_I18N ? window.EV_I18N.districtName(name) : name);
let gridOpacityAlpha = 0.85;

const GRID_THEMES_3D = {
  explore:   { plainLine: '#1e293b', plainLineOp: 0.72, plainFill: '#334155', plainFillOp: 0.10, heatLine: '#0f172a', heatLineOp: 0.45, hoverLine: '#0284c7', hoverFill: '#38bdf8', hoverExtrude: '#38bdf8', selLine: '#0f172a' },
  analysis:  { plainLine: '#0f172a', plainLineOp: 0.78, plainFill: '#1e293b', plainFillOp: 0.10, heatLine: '#0f172a', heatLineOp: 0.50, hoverLine: '#d97706', hoverFill: '#fbbf24', hoverExtrude: '#fbbf24', selLine: '#0f172a' },
  command:   { plainLine: '#38bdf8', plainLineOp: 0.75, plainFill: '#38bdf8', plainFillOp: 0.12, heatLine: '#ffffff', heatLineOp: 0.52, hoverLine: '#fde047', hoverFill: '#fde047', hoverExtrude: '#fef08a', selLine: '#ffffff' },
  satellite: { plainLine: '#f8fafc', plainLineOp: 0.88, plainFill: '#ffffff', plainFillOp: 0.14, heatLine: '#ffffff', heatLineOp: 0.65, hoverLine: '#fde047', hoverFill: '#fde047', hoverExtrude: '#fef08a', selLine: '#ffffff' }
};
const curGridTheme3D = () => GRID_THEMES_3D[geoMode] || GRID_THEMES_3D.command;

function applyGridOpacity3D(alpha) {
  gridOpacityAlpha = alpha;
  if (!mapLoaded) return;
  const th = curGridTheme3D();
  const is3d = is3dMode() && map.getPitch() > 8;
  const showCells = cur !== null && gridReady;
  const showCity = cur === null && cityHeatOn && cityHeatData !== null;
  const visibleByAlpha = alpha > 0.005;

  map.setLayoutProperty('cells-extrude', 'visibility', (showCells && heatmapOn && is3d && visibleByAlpha) ? 'visible' : 'none');
  map.setLayoutProperty('city-heat-extrude', 'visibility', (showCity && is3d && visibleByAlpha) ? 'visible' : 'none');
  map.setLayoutProperty('cells-fill', 'visibility', (showCells && (!heatmapOn || !is3d) && visibleByAlpha) ? 'visible' : 'none');
  map.setLayoutProperty('city-heat-fill', 'visibility', (showCity && !is3d && visibleByAlpha) ? 'visible' : 'none');
  map.setLayoutProperty('cells-line', 'visibility', (showCells && visibleByAlpha) ? 'visible' : 'none');

  map.setPaintProperty('cells-extrude', 'fill-extrusion-opacity', Math.max(0.01, alpha * 0.92));
  map.setPaintProperty('city-heat-extrude', 'fill-extrusion-opacity', Math.max(0.01, alpha * 0.88));
  map.setPaintProperty('cells-line', 'line-color', heatmapOn ? th.heatLine : th.plainLine);
  map.setPaintProperty('cells-line', 'line-width', heatmapOn ? 0.65 : 1.15);
  map.setPaintProperty('cells-line', 'line-opacity', Math.min(0.95, (heatmapOn ? th.heatLineOp : th.plainLineOp) * Math.max(0.35, alpha)));
  map.setPaintProperty('city-heat-fill', 'fill-opacity', ['*', ['get', 'op'], alpha]);
  if (showCells && !heatmapOn) {
    map.setPaintProperty('cells-fill', 'fill-color', ['case', ['==', ['get', 'lv'], 6], '#64748b', th.plainFill]);
    map.setPaintProperty('cells-fill', 'fill-opacity', ['case', ['==', ['get', 'lv'], 6], 0.42 * alpha, th.plainFillOp * Math.max(0.45, alpha)]);
  } else {
    map.setPaintProperty('cells-fill', 'fill-color', ['get', 'color']);
    map.setPaintProperty('cells-fill', 'fill-opacity', ['*', ['get', 'op'], alpha]);
  }
  if (map.getLayer('cells-hover-fill')) {
    map.setPaintProperty('cells-hover-fill', 'fill-color', th.hoverFill);
    map.setPaintProperty('cells-hover-line', 'line-color', th.hoverLine);
    map.setPaintProperty('cells-hover-extrude', 'fill-extrusion-color', th.hoverExtrude);
    map.setPaintProperty('cells-selected', 'line-color', th.selLine);
  }
}

function syncCellsLayerVisibility() {
  if (!mapLoaded) return;
  const is3d = is3dMode() && map.getPitch() > 8;
  const showCells = cur !== null && gridReady;

  map.setLayoutProperty('cells-selected', 'visibility', (showCells && sel !== null) ? 'visible' : 'none');
  map.setLayoutProperty('cells-selected-extrude', 'visibility', (showCells && sel !== null && heatmapOn && is3d && gridOpacityAlpha > 0.005) ? 'visible' : 'none');
  map.setLayoutProperty('cells-hover-extrude', 'visibility', (showCells && hoverIdx !== null && heatmapOn && is3d && gridOpacityAlpha > 0.005) ? 'visible' : 'none');
  if (map.getLayer('cells-hover-fill')) {
    map.setLayoutProperty('cells-hover-fill', 'visibility', (showCells && hoverIdx !== null && (!heatmapOn || !is3d)) ? 'visible' : 'none');
  }
  map.setLayoutProperty('cells-hover-line', 'visibility', (showCells && hoverIdx !== null) ? 'visible' : 'none');

  applyGridOpacity3D(gridOpacityAlpha);

  map.setPaintProperty('districts-fill', 'fill-opacity',
    cur === null ? (cityHeatOn ? 0.02 : (geoMode === 'satellite' ? 0.18 : 0.34)) : ['case', ['==', ['get', 'isCur'], 1], 0, 0.06]
  );
}

function setStatus(msg) { $('statusTip').textContent = msg || ''; }

function openDrawer(title, sub, html) {
  if (selectedStationId) {
    selectedStationId = null;
    if (window.StationDiscovery) window.StationDiscovery.clearSelection();
    renderStationMarkers3D();
  }
  $('drawerTitle').textContent = title;
  $('drawerSub').textContent = sub || '';
  $('drawerBody').innerHTML = html;
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  requestAnimationFrame(syncTempAnchorPosition);
}

function closeDrawer() {
  if (selectedStationId) {
    selectedStationId = null;
    if (window.StationDiscovery) window.StationDiscovery.clearSelection();
    renderStationMarkers3D();
  }
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
  if (cur === null) {
    rankOn = false;
    if (cityOn) { cityOn = false; clearTopMarkers(); }
    renderDock();
  }
  requestAnimationFrame(syncTempAnchorPosition);
}

$('bCloseDrawer').onclick = closeDrawer;

function renderLegend(cnt) {
  lastCounts = cnt || null;
  const interactive = (cur !== null && gridReady && heatmapOn) || (cur === null && cityHeatOn);
  const items = LV.map((l, i) => {
    const active = focus === i ? 'active' : '';
    const staticCls = interactive ? '' : 'static';
    const num = cnt ? `<span class="lg-cnt tnum">${fmtInt(cnt[i])}</span>` : '';
    return `<button type="button" class="lg-item ${active} ${staticCls}" data-l="${i}" ${interactive ? '' : 'tabindex="-1"'}>
      <span class="lg-swatch" style="background:${l[1]}"></span>
      <span>${T(`lv_${i}`)}</span>${num}
    </button>`;
  }).join('');
  const tempLeg = tempStations.length
    ? `<span class="legend-foot-item"><span class="dot-temp"></span>${T('legend_temp')} (${tempStations.length})</span>`
    : '';
  $('legendBody').innerHTML = `<div class="legend-grid">${items}</div>
    <div class="legend-foot">
      <span class="legend-foot-item"><span class="lg-swatch" style="background:#64748b"></span>${T('legend_nan_short')}</span>
      <span class="legend-foot-item"><span class="dot-stn"></span>${T('legend_stn')}</span>${tempLeg}
    </div>`;
}

$('legendBody').onclick = e => {
  const btn = e.target.closest('[data-l]');
  if (!btn) return;
  const interactive = (cur !== null && gridReady && heatmapOn) || (cur === null && cityHeatOn);
  if (!interactive) return;
  const l = +btn.dataset.l;
  focus = focus === l ? null : l;
  Sound.click(focus === null ? 40 : 80);
  if (cur === null && cityHeatOn) {
    rebuildCityHeatGeoJSON();
  } else {
    updateCellsLayers();
  }
};

if (window.innerWidth <= 720) {
  $('legendStrip').classList.add('collapsed');
  $('bToggleLegend').setAttribute('aria-expanded', 'false');
}
$('bToggleLegend').onclick = () => {
  const col = $('legendStrip').classList.toggle('collapsed');
  $('bToggleLegend').setAttribute('aria-expanded', String(!col));
};

function clearTopMarkers() {
  while (topMarkers.length) topMarkers.pop().remove();
  topOn = false;
}

function renderDock() {
  const dock = $('dock');
  if (cur === null) {
    dock.innerHTML = `
      <button id="bCityHeat" type="button" class="dock-btn" aria-pressed="${cityHeatOn}">${T('dock_city_heat')}</button>
      <button id="bCity" type="button" class="dock-btn ${cityOn ? '' : 'primary'}" aria-pressed="${cityOn}">${T('dock_top10_city')}</button>
      <button id="bRank" type="button" class="dock-btn ghost" aria-pressed="${rankOn}">${T('dock_rank')}</button>
    `;
    $('bCityHeat').onclick = toggleCityHeatmap;
    $('bCity').onclick = toggleCityTop;
    $('bRank').onclick = toggleDistrictRanking;
    return;
  }
  dock.innerHTML = `
    <button id="bAll" type="button" class="dock-btn" aria-pressed="${heatmapOn}">${T('dock_heatmap')}</button>
    <button id="bTop" type="button" class="dock-btn ghost" aria-pressed="${topOn}">${T('dock_top10_dist')}</button>
    <button id="bCam3d" type="button" class="dock-btn primary">${map.getPitch() > 8 ? T('dock_flat_2d') : T('dock_tilt_3d')}</button>
  `;
  $('bAll').onclick = () => {
    heatmapOn = !heatmapOn;
    if (!heatmapOn) focus = null;
    updateCellsLayers();
    renderDock();
  };
  $('bTop').onclick = toggleDistrictTop;
  $('bCam3d').onclick = togglePitchMode;
}

/* ===== Mở Quận & Chọn Ô ===== */
function openDistrict(slug, cellIdx, opts = {}) {
  const my = ++token;
  const d = DB[slug];
  cur = slug;
  sel = null;
  focus = null;
  gridReady = false;
  clearTopMarkers();
  $('districtSelect').value = slug;
  closeDrawer();
  if (mapLoaded) {
    map.getSource('districts').setData(districtsGeoJSON());
    syncCellsLayerVisibility();
  }
  renderDock();
  renderTempUi();
  setStatus(`Đang tải lưới ${curSize} m của ${d.ten}...`);

  if (!opts.keepView && cellIdx == null) {
    map.fitBounds(boundsOfGeom(d.geom), {
      padding: { top: 90, bottom: 130, left: 60, right: window.innerWidth > 960 ? 400 : 40 },
      pitch: is3dMode() ? 52 : (geoMode === 'analysis' ? 0 : 24),
      duration: prefersReducedMotion() ? 0 : 700
    });
  }

  loadCells(slug, curSize).then(data => {
    if (my !== token) return;
    C = data.cells;
    LH = data.lh;
    gridReady = true;
    heatmapOn = opts.keepHeatmap !== undefined ? opts.keepHeatmap : (geoMode !== 'explore');
    updateCellsLayers();
    renderDock();
    renderTempUi();
    setStatus(geoMode === 'command'
      ? `Command 3D (${d.ten} · lưới ${curSize} m): bấm ô để xem điểm & thử đặt trạm làm tụt cột 3D vùng 2 km.`
      : `Đã nạp lưới ${curSize} m của ${d.ten}. Bấm một ô để xem 5 tiêu chí.`);
    if (cellIdx != null && C[cellIdx]) {
      selectCell(cellIdx);
      map.flyTo({ center: [C[cellIdx].c[1], C[cellIdx].c[0]], zoom: 14.8, pitch: geoMode === 'command' ? 56 : 0, duration: 600 });
    }
  }).catch(() => {
    if (my !== token) return;
    setStatus(`Không nạp được dữ liệu lưới ${curSize} m của ${d.ten}.`);
  });
}

function goOverview() {
  token++;
  cur = null;
  sel = null;
  focus = null;
  gridReady = false;
  setHoverCell(null);
  cellBoxes3D = [];
  C = [];
  clearTopMarkers();
  $('districtSelect').value = '';
  closeDrawer();
  if (mapLoaded) {
    map.getSource('districts').setData(districtsGeoJSON());
    map.getSource('cells').setData({ type: 'FeatureCollection', features: [] });
    syncCellsLayerVisibility();
  }
  renderLegend(cityHeatOn ? cityHeatCounts : null);
  renderDock();
  renderTempUi();
  map.fitBounds(allDistrictsBounds(), {
    padding: { top: 80, bottom: 110, left: 40, right: 40 },
    pitch: geoMode === 'command' ? 46 : (geoMode === 'analysis' ? 0 : 20),
    duration: prefersReducedMotion() ? 0 : 650
  });
  setStatus(`Toàn Hà Nội (lưới ${curSize} m). Chọn một quận hoặc bật Bản đồ nhiệt toàn thành phố.`);
}

function selectCell(i, opts = {}) {
  if (!gridReady || !C[i]) return;
  sel = i;
  const c = C[i];
  if (mapLoaded) {
    map.setFilter('cells-selected', ['==', ['get', 'idx'], i]);
    map.setFilter('cells-selected-extrude', ['==', ['get', 'idx'], i]);
    syncCellsLayerVisibility();
  }
  if (c.x) {
    focusedTempId = null;
    renderTempUi();
    openDrawer(T('drw_cell_nan_title'), `${DN(DB[cur].ten)} · #${i + 1}`, `<p>${T('drw_cell_nan_desc')}</p>`);
    return;
  }
  const placedNow = activePlaced();
  const ps = parts(c, placedNow);
  const s = ps.reduce((a, p) => a + p.pt, 0);
  const base = scoreFast(c, []);
  const delta = tempStations.length ? (s - base) : 0;
  const deltaHtml = Math.abs(delta) >= 0.05
    ? `<span class="delta-chip tnum">${delta > 0 ? '+' : ''}${delta.toFixed(1)} ${T('pts')}</span>`
    : '';
  const l = level(s);
  const all = C.filter(k => !k.x).map(k => scoreFast(k, placedNow));
  const r = 1 + all.filter(v => v > s).length;
  if (!opts.silent) Sound.click(s);

  const matched = findTempAtCoord(c.c);
  focusedTempId = matched ? matched.id : null;
  renderTempMarkers();
  renderTempUi();

  const unitOf = j => (j === 0 ? T('unit_pop') : UNIT[j]);
  const html = `
    <div class="score-hero">
      <div class="score-big tnum">${s.toFixed(1)}<span class="score-denom">/ 100</span></div>
      <span class="level-chip" style="background:${LV[l][1]};color:${LV[l][2]}">${T(`lv_${l}`)}</span>${deltaHtml}
    </div>
    <p class="rank-meta tnum">#<strong>${fmtInt(r)}</strong> / ${fmtInt(all.length)} ${T('cells_unit')} · Top ${Math.max(1, Math.round(100 * r / all.length))}%</p>
    ${ps.map((p, j) => `
      <div class="crit">
        <div class="crit-row"><b>${T(`crit_${j}`)}</b><span class="crit-val tnum">${fmtInt(p.x)}${unitOf(j) ? ' ' + unitOf(j) : ''} · +${p.pt.toFixed(1)}</span></div>
        <div class="bar"><i style="width:${(p.n * 100).toFixed(0)}%"></i></div>
      </div>
    `).join('')}
  `;
  openDrawer(T('drw_cell_title', { dist: DN(DB[cur].ten), idx: i + 1 }), `${curSize} m · ${c.c[0].toFixed(4)}, ${c.c[1].toFixed(4)}`, html);
}

/* ===== Bản đồ nhiệt toàn thành phố (WebGL 2D / 3D) ===== */
function rebuildCityHeatGeoJSON() {
  if (!mapLoaded || !cityHeatData) return;
  const placedNow = activePlaced();
  const cnt = [0, 0, 0, 0, 0, 0];
  const features = [];
  const prevLH = LH;
  for (const entry of cityHeatData) {
    LH = entry.data.lh;
    for (let i = 0; i < entry.data.cells.length; i++) {
      const c = entry.data.cells[i];
      if (c.x) continue;
      const s = scoreFast(c, placedNow);
      const l = level(s);
      cnt[l]++;
      const active = focus === null || focus === l;
      if (focus !== null && !active) continue;
      features.push({
        type: 'Feature',
        properties: {
          color: LV[l][1],
          h: Math.round(30 + Math.pow(s / 100, 2.2) * 560),
          op: 0.78
        },
        geometry: { type: 'Polygon', coordinates: cellPolygonCoords(c.p) }
      });
    }
  }
  LH = prevLH;
  cityHeatCounts = cnt;
  map.getSource('city-heat').setData({ type: 'FeatureCollection', features });
  renderLegend(cnt);
  syncCellsLayerVisibility();
}

async function toggleCityHeatmap() {
  cityHeatOn = !cityHeatOn;
  if (!cityHeatOn) {
    cityHeatToken++;
    focus = null;
    syncCellsLayerVisibility();
    renderLegend();
    renderDock();
    setStatus('Đã tắt bản đồ nhiệt toàn thành phố.');
    return;
  }
  renderDock();
  const myT = ++cityHeatToken;
  const reqSize = curSize;
  if (cityHeatData && cityHeatDataSize === reqSize) {
    rebuildCityHeatGeoJSON();
    setStatus(`Đang hiện bản đồ nhiệt toàn Hà Nội 3D (lưới ${reqSize} m).`);
    return;
  }
  const slugs = H.districts.map(d => d.slug);
  const res = [];
  let loaded = 0;
  setStatus(`Đang nạp bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m: 0/${slugs.length})...`);
  for (let i = 0; i < slugs.length; i += 6) {
    if (myT !== cityHeatToken || !cityHeatOn || cur !== null) return;
    const chunk = await Promise.all(slugs.slice(i, i + 6).map(async slug => {
      const data = await loadCells(slug, reqSize);
      loaded++;
      setStatus(`Đang nạp bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m: ${loaded}/${slugs.length})...`);
      return { slug, data };
    }));
    res.push(...chunk);
  }
  if (myT !== cityHeatToken || !cityHeatOn || cur !== null) return;
  cityHeatDataSize = reqSize;
  cityHeatData = res;
  rebuildCityHeatGeoJSON();
  renderDock();
  setStatus(`Đang hiện bản đồ nhiệt toàn Hà Nội (lưới ${reqSize} m · WebGL ${map.getPitch() > 8 ? '3D' : '2D'}).`);
}

/* ===== Top 10 & Xếp hạng ===== */
function toggleDistrictTop(opts = {}) {
  if (!gridReady) return;
  if (topOn && !opts.refresh) { clearTopMarkers(); renderDock(); return; }
  clearTopMarkers();
  const placedNow = activePlaced();
  const top10 = C.map((c, i) => ({ c, i, s: scoreFast(c, placedNow) }))
    .filter(o => o.s !== null)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10);
  topOn = true;
  top10.forEach((o, k) => {
    const el = document.createElement('div');
    el.className = 'pin t';
    el.textContent = String(k + 1);
    el.onclick = () => selectCell(o.i);
    topMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([o.c.c[1], o.c.c[0]]).addTo(map));
  });
  renderDock();
  const html = `<div class="rank-list">${top10.map((o, k) => `
    <button type="button" class="rank-item" data-cell="${o.i}">
      <span class="rank-num tnum">#${k + 1}</span>
      <span class="rank-name">${T('top_cell_label', { idx: o.i + 1 })}<span class="rank-meta-line tnum">${T('top_cell_meta', { pop: fmtInt(o.c.v[0]), dist: fmtInt(o.c.v[4]) })}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.s)][1]}"></span>${o.s.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;
  openDrawer(T('drw_top_dist_title', { dist: DN(DB[cur].ten) }), T('top_dist_sub_3d'), html);
  $('drawerBody').onclick = e => {
    const row = e.target.closest('[data-cell]');
    if (!row) return;
    const idx = +row.dataset.cell;
    selectCell(idx);
    map.flyTo({ center: [C[idx].c[1], C[idx].c[0]], zoom: 15, pitch: geoMode === 'command' ? 58 : 0, duration: 550 });
  };
}

function toggleCityTop(opts = {}) {
  if (cur !== null) goOverview();
  cityOn = opts.refresh ? true : !cityOn;
  rankOn = false;
  clearTopMarkers();
  if (!cityOn) { closeDrawer(); renderDock(); return; }
  H.top_city.forEach((o, n) => {
    const el = document.createElement('div');
    el.className = 'pin t';
    el.textContent = String(n + 1);
    el.onclick = () => openDistrict(o.slug, o.k);
    topMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([o.lon, o.lat]).addTo(map));
  });
  renderDock();
  const html = `<div class="rank-list">${H.top_city.map((o, n) => `
    <button type="button" class="rank-item" data-s="${o.slug}" data-k="${o.k}">
      <span class="rank-num tnum">#${n + 1}</span>
      <span class="rank-name">${DN(o.ten)}<span class="rank-meta-line">${T('top_open_cell_hint', { size: curSize })}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(o.score)][1]}"></span>${o.score.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;
  openDrawer(T('drw_top_city_title'), T('drw_top_sub', { size: curSize }), html);
  $('drawerBody').onclick = e => {
    const r = e.target.closest('[data-s]');
    if (r) openDistrict(r.dataset.s, +r.dataset.k);
  };
}

function toggleDistrictRanking() {
  if (cur !== null) goOverview();
  rankOn = !rankOn;
  if (cityOn) { cityOn = false; clearTopMarkers(); }
  if (!rankOn) { closeDrawer(); renderDock(); return; }
  renderDock();
  const sorted = [...H.districts].sort((a, b) => b.st.mean - a.st.mean);
  const html = `<div class="rank-list">${sorted.map((d, idx) => `
    <button type="button" class="rank-item" data-open="${d.slug}">
      <span class="rank-num tnum">${idx + 1}</span>
      <span class="rank-name">${DN(d.ten)}<span class="rank-meta-line tnum">${fmtInt(d.st.n)} ${T('cells_unit')} · ${d.st.stations} ${T('stations_unit')}</span></span>
      <span class="rank-score tnum"><span class="swatch-dot" style="background:${LV[level(d.st.mean)][1]}"></span>${d.st.mean.toFixed(1)}</span>
    </button>
  `).join('')}</div>`;
  openDrawer(T('drw_rank_title'), T('drw_rank_sub', { size: curSize }), html);
  $('drawerBody').onclick = e => {
    const r = e.target.closest('[data-open]');
    if (r) openDistrict(r.dataset.open);
  };
}

/* ===== Trạm sạc tạm thời (làm tụt cột 3D vùng 2 km thời gian thực) ===== */
const findTempAtCoord = ll => tempStations.find(t => dist(t.latlng, ll) < 25) || null;

function renderTempMarkers() {
  while (tempMarkers.length) tempMarkers.pop().remove();
  tempStations.forEach((t, idx) => {
    const el = document.createElement('div');
    el.className = `pin temp${focusedTempId === t.id ? ' focused' : ''}`;
    el.textContent = `T${idx + 1}`;
    el.title = `Trạm tạm T${idx + 1} (${t.districtName}) — Bấm để xóa`;
    el.onclick = e => {
      e.stopPropagation();
      focusedTempId = t.id;
      tempPopOpen = false;
      renderTempMarkers();
      renderTempUi();
      setStatus(`Đang chọn trạm tạm T${idx + 1}. Bấm "Xóa trạm này" ở dưới để gỡ.`);
    };
    tempMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([t.latlng[1], t.latlng[0]]).addTo(map));
  });
  if (mapLoaded && map.getSource('temp-circles')) {
    map.getSource('temp-circles').setData(tempCirclesGeoJSON());
  }
}

function measureImpact(prevList, nextList) {
  if (!gridReady || !C.length) return { affected: 0, avgDelta: 0 };
  let affected = 0, sumDelta = 0;
  for (const c of C) {
    if (c.x) continue;
    const d = scoreFast(c, nextList) - scoreFast(c, prevList);
    if (Math.abs(d) >= 0.05) { affected++; sumDelta += d; }
  }
  return { affected, avgDelta: affected ? sumDelta / affected : 0 };
}

function refreshAfterTempChange(label, prevList) {
  saveTempStations();
  renderTempMarkers();
  const nextList = activePlaced();
  const impact = measureImpact(prevList, nextList);
  if (gridReady && C.length) {
    heatmapOn = true;
    updateCellsLayers();
    renderDock();
    if (sel !== null && C[sel] && $('drawer').classList.contains('open')) selectCell(sel, { silent: true });
  } else if (cur === null && cityHeatOn && cityHeatData) {
    rebuildCityHeatGeoJSON();
  } else {
    renderLegend(lastCounts);
  }
  renderTempUi();
  if (impact.affected > 0) {
    const sign = impact.avgDelta > 0 ? '+' : '';
    setStatus(`${label} · Tính lại ${fmtInt(impact.affected)} cột vùng 2 km (TB ${sign}${impact.avgDelta.toFixed(1)} đ).`);
  } else {
    setStatus(label);
  }
}

function toggleTempAction() {
  if (focusedTempId) {
    const target = tempStations.find(t => t.id === focusedTempId);
    if (target) { removeTempByIds([target.id]); return; }
    focusedTempId = null;
  }
  if (!gridReady || sel === null || !C[sel] || C[sel].x) return;
  const c = C[sel];
  const existing = findTempAtCoord(c.c);
  if (existing) { removeTempByIds([existing.id]); return; }
  const prevList = activePlaced();
  const sNow = scoreFast(c, prevList);
  const id = `ts3d_${Date.now()}_${tempSeq++}`;
  tempStations.push({
    id, latlng: [c.c[0], c.c[1]], slug: cur, districtName: DB[cur].ten,
    cellIdx: sel, size: curSize, score: sNow !== null ? +sNow.toFixed(1) : null
  });
  focusedTempId = id;
  Sound.place(tempStations.length - 1);
  refreshAfterTempChange(`Đã đặt trạm tạm T${tempStations.length} (${DB[cur].ten} · Ô #${sel + 1})`, prevList);
}

function removeTempByIds(ids) {
  if (!ids.length) return;
  const idSet = new Set(ids);
  const prevList = activePlaced();
  const n = tempStations.filter(t => idSet.has(t.id)).length;
  if (!n) return;
  tempStations = tempStations.filter(t => !idSet.has(t.id));
  ids.forEach(id => selectedTempIds.delete(id));
  if (focusedTempId && idSet.has(focusedTempId)) focusedTempId = null;
  if (!tempStations.length) tempPopOpen = false;
  Sound.remove();
  refreshAfterTempChange(n === 1 ? 'Đã xóa 1 trạm tạm thời' : `Đã xóa ${n} trạm tạm thời`, prevList);
}

function clearAllTempStations() {
  if (!tempStations.length) return;
  const n = tempStations.length;
  const prevList = activePlaced();
  tempStations = [];
  selectedTempIds.clear();
  focusedTempId = null;
  tempPopOpen = false;
  Sound.remove();
  refreshAfterTempChange(`Đã xóa toàn bộ ${n} trạm tạm thời`, prevList);
}

function syncTempAnchorPosition() {
  const dockAnchor = document.querySelector('.dock-anchor');
  if (!dockAnchor) return;
  if (window.innerWidth > 720) { dockAnchor.style.bottom = ''; return; }
  const dr = $('drawer');
  if (dr && dr.classList.contains('open')) {
    const r = dr.getBoundingClientRect();
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    if (r.height > 0) {
      dockAnchor.style.bottom = `${Math.min(Math.max(18, Math.round(vh - r.top + 10)), vh - 80)}px`;
      return;
    }
  }
  dockAnchor.style.bottom = '';
}

function renderTempPopover() {
  const pop = $('tempPopover');
  const show = tempPopOpen && tempStations.length > 0;
  pop.hidden = !show;
  if (!show) return;
  const valid = new Set(tempStations.map(t => t.id));
  for (const id of [...selectedTempIds]) if (!valid.has(id)) selectedTempIds.delete(id);
  $('tempTotalCount').textContent = String(tempStations.length);
  const chkAll = $('tempCheckAll');
  chkAll.checked = selectedTempIds.size === tempStations.length;
  chkAll.indeterminate = selectedTempIds.size > 0 && selectedTempIds.size < tempStations.length;
  $('bTempDelSel').textContent = `Xóa đã chọn (${selectedTempIds.size})`;
  $('bTempDelSel').disabled = selectedTempIds.size === 0;
  $('tempList').innerHTML = tempStations.map((t, idx) => `
    <div class="temp-row">
      <input type="checkbox" class="temp-check" data-temp-check="${t.id}" ${selectedTempIds.has(t.id) ? 'checked' : ''}>
      <span class="temp-badge tnum">T${idx + 1}</span>
      <button type="button" class="temp-info-btn" data-temp-focus="${t.id}">
        <span class="temp-info-title">${t.districtName}${t.cellIdx >= 0 ? ` · Ô #${t.cellIdx + 1}` : ''}</span>
        <span class="temp-info-meta tnum">Lưới ${t.size} m${t.score !== null ? ` · ${t.score.toFixed(1)} đ` : ''}</span>
      </button>
      <button type="button" class="temp-del-one" data-temp-del="${t.id}" title="Xóa">&times;</button>
    </div>
  `).join('');
}

function renderTempUi() {
  const anchor = $('tempAnchor');
  const bar = $('tempBar');
  const hasValidSel = gridReady && sel !== null && C[sel] && !C[sel].x;
  const hasTemps = tempStations.length > 0;
  let fIdx = focusedTempId ? tempStations.findIndex(t => t.id === focusedTempId) : -1;
  if (fIdx < 0) focusedTempId = null;

  if (!hasValidSel && !hasTemps) {
    tempPopOpen = false;
    anchor.hidden = true;
    $('tempPopover').hidden = true;
    return;
  }
  anchor.hidden = false;
  const btns = [];
  if (fIdx >= 0) {
    btns.push(`<button id="bPlaceTemp" type="button" class="temp-btn danger-soft">${T('tmp_del_this', { n: fIdx + 1 })}</button>`);
  } else if (hasValidSel) {
    const ex = findTempAtCoord(C[sel].c);
    if (ex) {
      focusedTempId = ex.id;
      btns.push(`<button id="bPlaceTemp" type="button" class="temp-btn danger-soft">${T('tmp_del_this', { n: tempStations.indexOf(ex) + 1 })}</button>`);
    } else {
      btns.push(`<button id="bPlaceTemp" type="button" class="temp-btn primary">${T('tmp_place_btn')}</button>`);
    }
  }
  if (hasTemps) {
    btns.push(`<button id="bTempTogglePop" type="button" class="temp-btn ghost" aria-expanded="${tempPopOpen}">${T('tmp_list_btn')} (<span class="tnum">${tempStations.length}</span>)</button>`);
    btns.push(`<button id="bTempQuickClear" type="button" class="temp-btn danger-ghost">${T('tmp_clear_all')}</button>`);
  }
  bar.innerHTML = btns.join('');
  if ($('bPlaceTemp')) $('bPlaceTemp').onclick = toggleTempAction;
  if ($('bTempTogglePop')) $('bTempTogglePop').onclick = () => { tempPopOpen = !tempPopOpen; renderTempUi(); };
  if ($('bTempQuickClear')) $('bTempQuickClear').onclick = clearAllTempStations;
  renderTempPopover();
  requestAnimationFrame(syncTempAnchorPosition);
}

/* ===== GeoFusion 4-Mode Controller (Explore · Analysis · Command 3D · Vệ tinh) ===== */
const MODE_DESC = {
  explore: 'Explore Mode — Nền sáng tối giản, góc nhìn thoáng 2.5D',
  analysis: 'Analysis Mode — Phẳng 2D (0°) chuẩn chiếu GIS + địa hình hillshade',
  command: 'Command 3D — Digital Twin nền tối, cột khối 3D theo điểm tiềm năng AHP',
  satellite: 'Vệ tinh 3D — Ảnh vệ tinh thực tế kết hợp khối cột 3D tiềm năng'
};

function applyGeoMode(mode, opts = {}) {
  const valid = VALID_MODES.includes(mode) ? mode : 'command';
  geoMode = valid;
  localStorage.setItem(MODE_KEY, valid);
  document.documentElement.setAttribute('data-mode', valid);
  document.documentElement.setAttribute('data-theme', (valid === 'command' || valid === 'satellite') ? 'dark' : 'light');

  document.querySelectorAll('#modeBar .mode-btn').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.mode === valid));
  });

  if (mapLoaded) {
    map.setLayoutProperty('base-explore', 'visibility', valid === 'explore' ? 'visible' : 'none');
    map.setLayoutProperty('ref-explore', 'visibility', valid === 'explore' ? 'visible' : 'none');
    map.setLayoutProperty('base-analysis', 'visibility', valid === 'analysis' ? 'visible' : 'none');
    map.setLayoutProperty('base-command', 'visibility', valid === 'command' ? 'visible' : 'none');
    map.setLayoutProperty('ref-command', 'visibility', valid === 'command' ? 'visible' : 'none');
    map.setLayoutProperty('base-satellite', 'visibility', valid === 'satellite' ? 'visible' : 'none');
    map.setLayoutProperty('ref-satellite', 'visibility', valid === 'satellite' ? 'visible' : 'none');

    const targetPitch = (valid === 'command' || valid === 'satellite') ? 54 : (valid === 'analysis' ? 0 : 22);
    if (!opts.keepPitch) {
      map.easeTo({ pitch: targetPitch, duration: prefersReducedMotion() ? 0 : 480 });
    }
    syncPitchBtn(targetPitch);
    syncCellsLayerVisibility();
  }
  if (!opts.silent) {
    Sound.mode();
    setStatus(T('status_mode_switched', { mode: T(`mode_${valid}`) }));
  }
}

function syncPitchBtn(p) {
  const pitch = p != null ? p : map.getPitch();
  const is3d = pitch > 8;
  $('bPitch').textContent = is3d ? '3D' : '2D';
  $('bPitch').setAttribute('aria-pressed', String(is3d));
}

function togglePitchMode() {
  const is3d = map.getPitch() > 8;
  const next = is3d ? 0 : 54;
  map.easeTo({ pitch: next, duration: prefersReducedMotion() ? 0 : 420 });
  syncPitchBtn(next);
  setTimeout(() => { syncCellsLayerVisibility(); renderDock(); }, 120);
}

/* ===== La bàn vô-lăng 3 trạng thái + Smart Magnetic Detents (điều khiển WebGL bearing) ===== */
const DIR_LABELS = [
  ['Bắc', 'N'], ['Đông Bắc', 'NE'], ['Đông', 'E'], ['Đông Nam', 'SE'],
  ['Nam', 'S'], ['Tây Nam', 'SW'], ['Tây', 'W'], ['Tây Bắc', 'NW']
];
const STEER_GAIN = 0.65;
let rawHeading = 0;
let compassExpanded = false;
let lastDetentKey = '0';

const normDeg = d => ((d % 360) + 360) % 360;
const shortestDiff = (a, b) => ((a - b + 540) % 360) - 180;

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

function syncCompassReadout(deg, opts = {}) {
  const clean = normDeg(Math.round(deg));
  $('compassMiniNeedle').style.transform = `rotate(${clean}deg)`;
  $('compassMiniDeg').textContent = `${clean}°`;
  $('compassMiniDeg').hidden = clean === 0;
  $('cwRotor').style.transform = `rotate(${clean}deg)`;
  $('cwDeg').textContent = `${clean}°`;
  const idx = Math.round(clean / 45) % 8;
  $('cwDir').textContent = `${DIR_LABELS[idx][0]} · ${DIR_LABELS[idx][1]}`;
  const dial = $('cwDial');
  dial.setAttribute('aria-valuenow', String(clean));
  if (opts.detent != null) dial.dataset.detent = String(opts.detent);
  else delete dial.dataset.detent;
  $('cwDetent').textContent = opts.detentLabel || (clean === 0 ? 'Hướng Bắc chuẩn' : 'Xoay tự do');
  $('cwDetent').classList.toggle('is-locked', opts.detent === 0 || opts.detent === 90 || opts.detent === 45 || clean === 0);
}

function setHeading(deg, opts = {}) {
  const clean = normDeg(Math.round(deg));
  if (opts.animate) map.easeTo({ bearing: clean, duration: prefersReducedMotion() ? 0 : 320 });
  else map.setBearing(clean);
  syncCompassReadout(clean, opts);
}

function resetNorth() {
  rawHeading = 0;
  lastDetentKey = '0';
  setHeading(0, { animate: true, detent: 0, detentLabel: 'Bắt hướng Bắc (0°)' });
  Sound.detent(0);
}

function setCompassExpanded(open) {
  compassExpanded = Boolean(open);
  $('compassWheel').hidden = !compassExpanded;
  $('compass').setAttribute('aria-expanded', String(compassExpanded));
}

function initCompassWheel() {
  const g = $('cwTicks');
  const ns = 'http://www.w3.org/2000/svg';
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg - 90) * Math.PI / 180;
    const isMajor = deg % 30 === 0;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', (110 + (isMajor ? 73 : 75) * Math.cos(rad)).toFixed(1));
    line.setAttribute('y1', (110 + (isMajor ? 73 : 75) * Math.sin(rad)).toFixed(1));
    line.setAttribute('x2', (110 + 81 * Math.cos(rad)).toFixed(1));
    line.setAttribute('y2', (110 + 81 * Math.sin(rad)).toFixed(1));
    line.setAttribute('class', isMajor ? 'cw-tick major' : 'cw-tick');
    g.appendChild(line);
    if (isMajor) {
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', (110 + 95 * Math.cos(rad)).toFixed(1));
      txt.setAttribute('y', (110 + 95 * Math.sin(rad) + 3.5).toFixed(1));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('class', 'cw-deg-lbl');
      txt.textContent = String(deg);
      g.appendChild(txt);
    }
  }
  syncCompassReadout(0);

  $('bCompassNorth').onclick = e => { e.stopPropagation(); resetNorth(); };
  $('cwNorthBtn').onclick = e => { e.stopPropagation(); resetNorth(); };
  $('bCloseCompass').onclick = () => setCompassExpanded(false);

  let clickT = null;
  $('compass').onclick = () => { clearTimeout(clickT); clickT = setTimeout(() => setCompassExpanded(!compassExpanded), 180); };
  $('compass').ondblclick = e => { e.preventDefault(); clearTimeout(clickT); resetNorth(); };
  document.addEventListener('pointerdown', e => {
    if (compassExpanded && !e.target.closest('#compassWrap')) setCompassExpanded(false);
  });

  const dial = $('cwDial');
  dial.ondblclick = e => { e.preventDefault(); resetNorth(); };
  dial.addEventListener('wheel', e => {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    rawHeading = normDeg(map.getBearing() + (e.deltaY > 0 ? 1 : -1) * step);
    const det = rawHeading === 0 ? 0 : (rawHeading % 90 === 0 ? 90 : (rawHeading % 45 === 0 ? 45 : null));
    setHeading(rawHeading, { detent: det, detentLabel: det === 0 ? 'Bắt hướng Bắc (0°)' : `Tinh chỉnh ${step}°` });
    if (det !== null) Sound.detent(det);
  }, { passive: false });

  let steering = false, pid = null, prevA = 0;
  const ptrAngle = e => {
    const r = dial.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
  };
  dial.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('#cwNorthBtn')) return;
    e.preventDefault();
    steering = true;
    pid = e.pointerId;
    rawHeading = normDeg(map.getBearing());
    prevA = ptrAngle(e);
    dial.classList.add('is-rotating');
    if (dial.setPointerCapture) dial.setPointerCapture(e.pointerId);
  });
  dial.addEventListener('pointermove', e => {
    if (!steering || e.pointerId !== pid) return;
    const curA = ptrAngle(e);
    const d = shortestDiff(curA, prevA);
    prevA = curA;
    if (Math.abs(d) < 0.05) return;
    rawHeading = normDeg(rawHeading + d * STEER_GAIN);
    const sn = applyMagneticDetents(rawHeading);
    const dk = sn.detent !== null ? `${sn.detent}:${sn.deg}` : '';
    if (dk && dk !== lastDetentKey) Sound.detent(sn.detent);
    lastDetentKey = dk;
    setHeading(sn.deg, { detent: sn.detent, detentLabel: sn.label });
  });
  const stop = e => { if (steering && (e.pointerId == null || e.pointerId === pid)) { steering = false; pid = null; dial.classList.remove('is-rotating'); } };
  dial.addEventListener('pointerup', stop);
  dial.addEventListener('pointercancel', stop);

  // Đồng bộ ngược khi người dùng xoay/nghiêng trực tiếp bằng chuột phải trên MapLibre
  map.on('rotate', () => { if (!steering) syncCompassReadout(map.getBearing()); });
  map.on('pitch', () => { syncPitchBtn(); syncCellsLayerVisibility(); });
}

/* ===== Khởi tạo lớp dữ liệu WebGL khi map load ===== */
map.on('load', () => {
  mapLoaded = true;
  map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.45, position: [1.3, 210, 38] });

  map.addSource('districts', { type: 'geojson', data: districtsGeoJSON() });
  map.addSource('city-heat', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('cells', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('stations', { type: 'geojson', data: stationsGeoJSON() });
  map.addSource('temp-circles', { type: 'geojson', data: tempCirclesGeoJSON() });

  // 31 quận
  map.addLayer({
    id: 'districts-fill',
    type: 'fill',
    source: 'districts',
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.34 }
  });
  map.addLayer({
    id: 'districts-line',
    type: 'line',
    source: 'districts',
    paint: {
      'line-color': '#10b981',
      'line-width': ['case', ['==', ['get', 'isCur'], 1], 3, 1.4],
      'line-opacity': 0.85
    }
  });

  // Bản đồ nhiệt toàn thành phố (2D & 3D)
  map.addLayer({
    id: 'city-heat-fill',
    type: 'fill',
    source: 'city-heat',
    layout: { visibility: 'none' },
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'op'] }
  });
  map.addLayer({
    id: 'city-heat-extrude',
    type: 'fill-extrusion',
    source: 'city-heat',
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'h'],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.84
    }
  });

  // Lưới ô trong quận (2D fill + 3D fill-extrusion cột năng lượng theo điểm AHP)
  map.addLayer({
    id: 'cells-fill',
    type: 'fill',
    source: 'cells',
    layout: { visibility: 'none' },
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'op'] }
  });
  map.addLayer({
    id: 'cells-extrude',
    type: 'fill-extrusion',
    source: 'cells',
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'h'],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.88
    }
  });
  map.addLayer({
    id: 'cells-line',
    type: 'line',
    source: 'cells',
    layout: { visibility: 'none' },
    paint: { 'line-color': '#ffffff', 'line-width': 0.5, 'line-opacity': 0.25 }
  });
  map.addLayer({
    id: 'cells-selected',
    type: 'line',
    source: 'cells',
    filter: ['==', ['get', 'idx'], -1],
    layout: { visibility: 'none' },
    paint: { 'line-color': '#ffffff', 'line-width': 3 }
  });
  map.addLayer({
    id: 'cells-selected-extrude',
    type: 'fill-extrusion',
    source: 'cells',
    filter: ['==', ['get', 'idx'], -1],
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': '#38bdf8',
      'fill-extrusion-height': ['+', ['get', 'h'], 14],
      'fill-extrusion-base': ['get', 'h'],
      'fill-extrusion-opacity': 0.96
    }
  });
  // Highlight nổi bật trên khối 3D khi con chuột hover tới
  map.addLayer({
    id: 'cells-hover-extrude',
    type: 'fill-extrusion',
    source: 'cells',
    filter: ['==', ['get', 'idx'], -1],
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': '#fef08a',
      'fill-extrusion-height': ['+', ['get', 'h'], 22],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': 0.92
    }
  });
  map.addLayer({
    id: 'cells-hover-fill',
    type: 'fill',
    source: 'cells',
    filter: ['==', ['get', 'idx'], -1],
    layout: { visibility: 'none' },
    paint: { 'fill-color': '#fde047', 'fill-opacity': 0.38 }
  });
  map.addLayer({
    id: 'cells-hover-line',
    type: 'line',
    source: 'cells',
    filter: ['==', ['get', 'idx'], -1],
    layout: { visibility: 'none' },
    paint: { 'line-color': '#fde047', 'line-width': 3 }
  });

  // Vòng bán kính ảnh hưởng 2 km cho trạm tạm
  map.addLayer({
    id: 'temp-circles-fill',
    type: 'fill',
    source: 'temp-circles',
    paint: { 'fill-color': '#db2777', 'fill-opacity': 0.08 }
  });
  map.addLayer({
    id: 'temp-circles-line',
    type: 'line',
    source: 'temp-circles',
    paint: { 'line-color': '#db2777', 'line-width': 1.8, 'line-dasharray': [3, 3] }
  });

  // Trạm sạc hiện có dùng Interactive Station Discovery + Smart Clustering (HTML Markers nổi trên khối 3D)
  map.on('moveend', renderStationMarkers3D);
  map.on('zoomend', renderStationMarkers3D);
  map.on('move', () => { if (window.StationDiscovery) window.StationDiscovery.updateConnector(); });

  // Tương tác click & hover dùng 3D Ray-Box Picking chuẩn xác từng pixel
  map.on('click', e => {
    if (cur !== null && gridReady) {
      const hitBox = pickCellAtPoint(e.point);
      if (hitBox) {
        selectCell(hitBox.idx);
        return;
      }
    }
    const distHit = map.queryRenderedFeatures(e.point, { layers: ['districts-fill'] });
    if (distHit.length && distHit[0].properties.slug !== cur) {
      openDistrict(distHit[0].properties.slug);
    }
  });

  map.on('mousemove', e => {
    if (cur !== null && gridReady) {
      const hitBox = pickCellAtPoint(e.point);
      if (hitBox) {
        map.getCanvas().style.cursor = 'pointer';
        setHoverCell(hitBox.idx);
        const txt = hitBox.lv === 6
          ? T('tip_nan')
          : T('tip_cell', { idx: hitBox.idx + 1, score: hitBox.score, lv: T(`lv_${hitBox.lv}`) });
        hoverPopup.setLngLat(e.lngLat).setHTML(txt).addTo(map);
        return;
      }
      setHoverCell(null);
    }
    const dHit = map.queryRenderedFeatures(e.point, { layers: ['districts-fill'] });
    if (dHit.length && dHit[0].properties.slug !== cur) {
      map.getCanvas().style.cursor = 'pointer';
      const pr = dHit[0].properties;
      hoverPopup.setLngLat(e.lngLat).setHTML(`<b>${DN(pr.ten)}</b><br>${fmtInt(pr.n)} ${T('cells_unit')} · ${T('avg_prefix')} ${Number(pr.mean).toFixed(1)} ${T('pts')} · ${T('tip_dist_open_3d')}`).addTo(map);
      return;
    }
    map.getCanvas().style.cursor = '';
    hoverPopup.remove();
  });

  map.getCanvas().addEventListener('mouseleave', () => {
    setHoverCell(null);
    hoverPopup.remove();
  });

  applyGeoMode(geoMode, { silent: true });
  renderTempMarkers();
  map.fitBounds(allDistrictsBounds(), { padding: { top: 80, bottom: 110, left: 40, right: 40 }, pitch: geoMode === 'command' ? 46 : 0, duration: 0 });
  renderStationMarkers3D();
  const syncDistrictSelectLabels = () => {
    const sEl = $('districtSelect');
    if (!sEl) return;
    Array.from(sEl.options).forEach(opt => {
      if (!opt.value) opt.textContent = T('all_districts');
      else if (DB[opt.value]) opt.textContent = DN(DB[opt.value].ten);
    });
  };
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
      else if (cur !== null && topOn && $('drawer').classList.contains('open') && sel === null && !(window.StationDiscovery && window.StationDiscovery.getActiveId())) {
        toggleDistrictTop({ refresh: true });
      }
      else if (cur !== null && sel !== null && C[sel] && $('drawer').classList.contains('open') && !(window.StationDiscovery && window.StationDiscovery.getActiveId())) {
        selectCell(sel, { silent: true });
      }
      setStatus(T('status_ready_3d', { size: curSize }));
    });
  }
  if (window.GridOpacityControl && $('gridOpacityMount')) {
    window.GridOpacityControl.init({
      mountTriggerEl: $('gridOpacityMount'),
      onApply: applyGridOpacity3D
    });
  }
  if (window.SnapLayoutControl) {
    window.SnapLayoutControl.init({
      onMove: () => {
        if (window.StationDiscovery) window.StationDiscovery.updateConnector();
      },
      onMenuToggle: isOpen => Sound.snapMenuOpen(isOpen),
      onSnapApply: preset => Sound.snapApply(preset),
      onDragDrop: () => Sound.dragDrop()
    });
  }
});

/* ===== Gắn sự kiện UI ===== */
const selEl = $('districtSelect');
[...H.districts].sort((a, b) => a.ten.localeCompare(b.ten, 'vi')).forEach(d => {
  const opt = document.createElement('option');
  opt.value = d.slug;
  opt.textContent = d.ten;
  selEl.appendChild(opt);
});
selEl.onchange = () => { if (!selEl.value) goOverview(); else openDistrict(selEl.value); };
$('bHome').onclick = goOverview;
$('bPitch').onclick = togglePitchMode;

function syncSoundUi() {
  const on = Sound.isOn();
  $('bSound').setAttribute('aria-pressed', String(on));
  $('icoSoundOn').hidden = !on;
  $('icoSoundOff').hidden = on;
}
syncSoundUi();
$('bSound').onclick = () => { Sound.toggle(); syncSoundUi(); };

$('modeBar').addEventListener('click', e => {
  const btn = e.target.closest('[data-mode]');
  if (btn && btn.dataset.mode !== geoMode) applyGeoMode(btn.dataset.mode);
});

function setGridSize(next) {
  const sz = +next;
  if (!VALID_SIZES.includes(sz) || sz === curSize) return;
  curSize = sz;
  localStorage.setItem(SIZE_KEY, String(curSize));
  syncScaleData(curSize);
  document.querySelectorAll('#sizeSeg .size-btn').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.size === curSize)));
  $('sizeSelect').value = String(curSize);
  if (mapLoaded) map.getSource('districts').setData(districtsGeoJSON());
  if (cur !== null) openDistrict(cur, null, { keepView: true, keepHeatmap: heatmapOn });
  else if (cityHeatOn) { cityHeatData = null; toggleCityHeatmap(); toggleCityHeatmap(); }
}
document.querySelectorAll('#sizeSeg .size-btn').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.size === curSize)));
$('sizeSelect').value = String(curSize);
$('sizeSeg').onclick = e => { const b = e.target.closest('[data-size]'); if (b) setGridSize(+b.dataset.size); };
$('sizeSelect').onchange = () => setGridSize(+$('sizeSelect').value);

$('tempCheckAll').onchange = e => {
  if (e.target.checked) tempStations.forEach(t => selectedTempIds.add(t.id));
  else selectedTempIds.clear();
  renderTempPopover();
};
$('bCloseTempPop').onclick = () => { tempPopOpen = false; renderTempUi(); };
$('bTempDelSel').onclick = () => removeTempByIds([...selectedTempIds]);
$('bTempDelAllPop').onclick = clearAllTempStations;
$('tempList').onchange = e => {
  const c = e.target.closest('[data-temp-check]');
  if (!c) return;
  if (c.checked) selectedTempIds.add(c.dataset.tempCheck);
  else selectedTempIds.delete(c.dataset.tempCheck);
  renderTempPopover();
};
$('tempList').onclick = e => {
  const del = e.target.closest('[data-temp-del]');
  if (del) { removeTempByIds([del.dataset.tempDel]); return; }
  const foc = e.target.closest('[data-temp-focus]');
  if (foc) {
    const t = tempStations.find(item => item.id === foc.dataset.tempFocus);
    if (t) map.flyTo({ center: [t.latlng[1], t.latlng[0]], zoom: Math.max(map.getZoom(), 14), pitch: geoMode === 'command' ? 54 : 0, duration: 500 });
  }
};

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (compassExpanded) { setCompassExpanded(false); return; }
    if (tempPopOpen) { tempPopOpen = false; renderTempUi(); return; }
    if ($('drawer').classList.contains('open')) { closeDrawer(); return; }
    if (cur !== null) goOverview();
  }
});

initCompassWheel();
renderLegend();
renderDock();
renderTempUi();
setStatus(`GeoFusion 3D sẵn sàng (lưới ${curSize} m). Chọn một quận để xem cột 3D theo điểm AHP.`);
