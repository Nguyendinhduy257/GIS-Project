/* Module: tro_choi_hn/station/store.js
 * Trách nhiệm duy nhất: Lưu trữ localStorage (ảnh người dùng, vote Hữu ích,
 * API tokens, kiểm tra khóa xóa ảnh >= ngưỡng vote, xuất/nhập JSON).
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});
  const CFG = ns.Config;
  const KEYS = CFG.STORAGE_KEYS;

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* đầy storage */ }
  }

  const userPhotosMap = loadJson(KEYS.USER_PHOTOS, {});
  const votesMap = loadJson(KEYS.PHOTO_VOTES, {});
  let apiTokens = Object.assign({}, CFG.DEFAULT_API_TOKENS, loadJson(KEYS.API_TOKENS, {}));

  function getPhotoId(stationId, photo, idx) {
    return photo.id || `${stationId}_${photo.source_type || 'p'}_${idx}`;
  }

  function getHelpfulState(photoId, baseHelpful) {
    const rec = votesMap[photoId] || { voted: false, extra: 0 };
    return {
      voted: Boolean(rec.voted),
      total: (Number(baseHelpful) || 0) + (Number(rec.extra) || 0)
    };
  }

  function toggleHelpfulVote(photoId) {
    const rec = votesMap[photoId] || { voted: false, extra: 0 };
    if (rec.voted) {
      rec.voted = false;
      rec.extra = Math.max(0, (rec.extra || 0) - 1);
    } else {
      rec.voted = true;
      rec.extra = (rec.extra || 0) + 1;
    }
    votesMap[photoId] = rec;
    saveJson(KEYS.PHOTO_VOTES, votesMap);
  }

  function getUserPhotos(stationId) {
    return Array.isArray(userPhotosMap[stationId]) ? userPhotosMap[stationId] : [];
  }

  function addUserPhoto(stationId, photoRecord) {
    const list = (userPhotosMap[stationId] = userPhotosMap[stationId] || []);
    list.unshift(photoRecord);
    saveJson(KEYS.USER_PHOTOS, userPhotosMap);
  }

  function removeUserPhoto(stationId, targetPhotoId) {
    const list = getUserPhotos(stationId);
    const next = list.filter((p, i) => getPhotoId(stationId, p, i) !== targetPhotoId);
    userPhotosMap[stationId] = next;
    saveJson(KEYS.USER_PHOTOS, userPhotosMap);
  }

  function getApiTokens() {
    return Object.assign({}, apiTokens);
  }

  function setApiTokens(next) {
    apiTokens = {
      mapillary: String((next && next.mapillary) || '').trim(),
      openChargeMap: String((next && next.openChargeMap) || '').trim()
    };
    saveJson(KEYS.API_TOKENS, apiTokens);
  }

  function exportCuratedJson() {
    const out = {};
    const curatedMap = window.HN_STATION_PHOTOS_CURATED || {};
    Object.keys(curatedMap).forEach(k => { out[k] = curatedMap[k].slice(); });
    Object.keys(userPhotosMap).forEach(sid => {
      const list = userPhotosMap[sid] || [];
      if (!list.length) return;
      out[sid] = (out[sid] || []).concat(list.map((p, i) => {
        const pid = getPhotoId(sid, p, i);
        const v = getHelpfulState(pid, p.helpful || 0);
        return {
          id: pid,
          url: p.url,
          category: p.category || 'charger',
          is_real_station: true,
          source_type: 'curated',
          source_label: p.source_label || 'Ảnh trạm xác minh · Dự án',
          captured_date: p.captured_date || new Date().toISOString().slice(0, 10),
          helpful: v.total
        };
      }));
    });
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'station_photos_curated.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  function importCuratedJsonText(jsonText) {
    const parsed = JSON.parse(String(jsonText || '{}'));
    if (!parsed || typeof parsed !== 'object') return false;
    Object.keys(parsed).forEach(sid => {
      if (!Array.isArray(parsed[sid])) return;
      const curList = userPhotosMap[sid] || [];
      const seen = new Set(curList.map(x => x.id));
      parsed[sid].forEach(item => {
        if (item && item.url && !seen.has(item.id)) {
          curList.push(Object.assign({
            id: item.id || `imp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            category: item.category || 'charger',
            is_real_station: true,
            source_type: 'user_contributed',
            source_label: item.source_label || 'Ảnh nhập JSON',
            captured_date: item.captured_date || null,
            helpful: item.helpful || 0
          }, item));
        }
      });
      userPhotosMap[sid] = curList;
    });
    saveJson(KEYS.USER_PHOTOS, userPhotosMap);
    return true;
  }

  ns.Store = {
    getPhotoId,
    getHelpfulState,
    toggleHelpfulVote,
    getUserPhotos,
    addUserPhoto,
    removeUserPhoto,
    getApiTokens,
    setApiTokens,
    exportCuratedJson,
    importCuratedJsonText
  };
})();
