/* Module: tro_choi_hn/station/enrichment.js
 * Trách nhiệm duy nhất: Chuẩn hóa dữ liệu trạm, hàm băm nhất quán (deterministic),
 * giả lập trường chữ bị thiếu theo bối cảnh quận Hà Nội và tiện ích định dạng/khoảng cách.
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});
  const CFG = ns.Config;
  const enrichedCache = new Map();

  function hashId(str) {
    let h = 2166136261;
    const s = String(str || '0');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    return Math.hypot(
      (lon2 - lon1) * 111320 * Math.cos(lat1 * Math.PI / 180),
      (lat2 - lat1) * 110540
    );
  }

  function fmtDist(m) {
    if (!Number.isFinite(m)) return '';
    return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function enrichStation(rawSt) {
    if (!rawSt) return rawSt;
    if (enrichedCache.has(rawSt.station_id)) return enrichedCache.get(rawSt.station_id);

    const sim = CFG.SIMULATION || {};
    const h = hashId(rawSt.station_id);

    const operators = sim.OPERATORS || ['VinFast', 'EVOne', 'Charge+', 'PV Power'];
    const operator = rawSt.operator || operators[h % operators.length];

    const isMoto = Boolean(rawSt.name && /xe máy|moto|scooter/i.test(rawSt.name));
    const prof = (isMoto && sim.MOTO_PROFILE)
      ? sim.MOTO_PROFILE
      : sim.CAR_PROFILES[(h >>> 2) % sim.CAR_PROFILES.length];

    // Chỉ dùng đúng tên đường/phường thật tại tọa độ (lat, lon) — tuyệt đối không bịa đường ngẫu nhiên
    const realLoc = (rawSt.street || rawSt.ward || '').trim();
    const distName = rawSt.district_name || 'Hà Nội';
    const rawName = (rawSt.name || '').trim();
    const isGeneric = !rawName || /^(vinfast|trạm sạc vinfast|tram sac vinfast|trạm sạc|ev charging station)$/i.test(rawName);
    const fullName = isGeneric
      ? (realLoc ? `Trạm sạc ${operator} — ${realLoc}` : `Trạm sạc ${operator} (${distName})`)
      : rawName;

    const address = rawSt.address || [realLoc, distName, 'Hà Nội'].filter(Boolean).join(', ');

    const enriched = Object.assign({}, rawSt, {
      name: fullName,
      operator,
      address,
      status: rawSt.status || ((h % 14 === 0) ? 'Bảo trì nhẹ' : 'Đang hoạt động'),
      station_type: rawSt.station_type || prof.station_type,
      power_kw: rawSt.power_kw != null ? rawSt.power_kw : prof.power_kw,
      sockets: (Array.isArray(rawSt.sockets) && rawSt.sockets.length) ? rawSt.sockets : prof.sockets,
      opening_hours: rawSt.opening_hours || prof.opening_hours
    });

    enrichedCache.set(rawSt.station_id, enriched);
    return enriched;
  }

  function getStations() {
    if (Array.isArray(window.HN_STATIONS_DETAIL) && window.HN_STATIONS_DETAIL.length) {
      return window.HN_STATIONS_DETAIL.map(enrichStation);
    }
    const raw = (window.HN_DATA && window.HN_DATA.stations) || [];
    return raw.map((s, idx) => enrichStation({
      station_id: `HN_STN_${String(idx + 1).padStart(3, '0')}`,
      name: null, lat: s[0], lon: s[1],
      district_slug: '', district_name: 'Hà Nội',
      address: null, status: null, station_type: null,
      power_kw: null, sockets: [], capacity: null,
      operator: null, opening_hours: null, source: 'Local', photos: []
    }));
  }

  function displayName(st) {
    const e = enrichStation(st);
    const raw = e.name || `Trạm sạc ${e.district_name || 'Hà Nội'} #${e.station_id.slice(-3)}`;
    return window.EV_I18N ? window.EV_I18N.localizeGeoText(raw) : raw;
  }

  function statusInfo(st) {
    const e = enrichStation(st);
    const t = k => (window.EV_I18N ? window.EV_I18N.t(k) : k);
    if (e.status === 'Đang hoạt động') return { cls: 'ok', text: t('stn_status_ok') };
    if (e.status === 'Ngừng hoạt động') return { cls: 'off', text: t('stn_status_off') };
    if (e.status === 'Bảo trì nhẹ') return { cls: 'warn', text: t('stn_status_warn') };
    return { cls: 'unk', text: t('stn_status_unk') };
  }

  function buildDirectionsUrl(st) {
    const e = enrichStation(st);
    const rawName = (e.name || e.operator || 'xe điện').trim();
    const cleanName = rawName.replace(/\s*—\s*.+$/, '').trim();
    const label = /trạm sạc/i.test(cleanName) ? cleanName : `Trạm sạc ${cleanName}`;
    const addr = e.address || `${e.district_name || 'Hà Nội'}, Hà Nội`;
    const dest = `${label}, ${addr}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  }

  ns.Enrichment = {
    hashId,
    haversineM,
    fmtDist,
    escHtml,
    enrichStation,
    getStations,
    displayName,
    statusInfo,
    buildDirectionsUrl
  };
})();
