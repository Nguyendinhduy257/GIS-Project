/* Module: tro_choi_hn/station/photo_service.js
 * Trách nhiệm duy nhất: Truy vấn ảnh từ các nguồn (Mapillary v4, OpenChargeMap v3,
 * Wikimedia Commons, kho curated/default cục bộ), nén ảnh upload và lọc theo tab.
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});
  const CFG = ns.Config;
  const Store = ns.Store;
  const Enrich = ns.Enrichment;

  const wikiCache = new Map();
  const mapillaryCache = new Map();
  const ocmCache = new Map();

  async function fetchMapillaryPhotos(st) {
    const token = Store.getApiTokens().mapillary;
    if (!token) return [];
    const key = `${st.station_id}:${token.slice(-6)}`;
    if (mapillaryCache.has(key)) return mapillaryCache.get(key);

    const bbox = `${(st.lon - 0.0013).toFixed(6)},${(st.lat - 0.0012).toFixed(6)},${(st.lon + 0.0013).toFixed(6)},${(st.lat + 0.0012).toFixed(6)}`;
    const url = `${CFG.ENDPOINTS.MAPILLARY_IMAGES}?access_token=${encodeURIComponent(token)}&fields=id,thumb_1024_url,captured_at,geometry&bbox=${bbox}&limit=6`;
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('http');
      const rows = (await resp.json()).data || [];
      const out = rows
        .filter(r => r.thumb_1024_url)
        .map(r => {
          const c = r.geometry && r.geometry.coordinates;
          const dM = c ? Math.round(Enrich.haversineM(st.lat, st.lon, c[1], c[0])) : null;
          return {
            id: `mly_${r.id}`,
            url: r.thumb_1024_url,
            category: 'entrance',
            is_real_station: false,
            source_type: 'mapillary',
            source_label: `Ảnh đường phố${dM != null ? ` (~${dM} m)` : ''} · Mapillary`,
            captured_date: r.captured_at ? new Date(r.captured_at).toISOString().slice(0, 10) : null,
            base_helpful: 3,
            _dist: dM != null ? dM : 999
          };
        })
        .sort((a, b) => a._dist - b._dist)
        .slice(0, 4);
      mapillaryCache.set(key, out);
      return out;
    } catch {
      mapillaryCache.set(key, []);
      return [];
    }
  }

  async function fetchOcmPhotos(st) {
    const apiKey = Store.getApiTokens().openChargeMap;
    if (!apiKey) return [];
    const key = `${st.station_id}:${apiKey.slice(-6)}`;
    if (ocmCache.has(key)) return ocmCache.get(key);

    const url = `${CFG.ENDPOINTS.OPEN_CHARGE_MAP}?output=json&latitude=${st.lat}&longitude=${st.lon}&distance=0.25&distanceunit=KM&maxresults=3&compact=false&key=${encodeURIComponent(apiKey)}`;
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('http');
      const pois = await resp.json();
      const out = [];
      for (const poi of (Array.isArray(pois) ? pois : [])) {
        for (const m of (poi.MediaItems || [])) {
          const imgUrl = m.ItemURL || m.ItemThumbnailURL;
          if (!imgUrl || m.IsEnabled === false) continue;
          out.push({
            id: `ocm_${m.ID || out.length}`,
            url: imgUrl,
            category: 'charger',
            is_real_station: true,
            source_type: 'openchargemap',
            source_label: 'Ảnh trụ sạc · OpenChargeMap',
            captured_date: m.DateCreated ? String(m.DateCreated).slice(0, 10) : null,
            base_helpful: 5
          });
        }
      }
      ocmCache.set(key, out);
      return out;
    } catch {
      ocmCache.set(key, []);
      return [];
    }
  }

  async function fetchWikimediaPhotos(st) {
    if (wikiCache.has(st.station_id)) return wikiCache.get(st.station_id);
    const url = `${CFG.ENDPOINTS.WIKIMEDIA_GEO}?action=query&generator=geosearch&ggscoord=${st.lat}|${st.lon}&ggsradius=250&ggsnamespace=6&ggslimit=6&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiurlwidth=760&format=json&origin=*`;
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('http');
      const pages = Object.values(((await resp.json()).query || {}).pages || {});
      const out = [];
      for (const p of pages) {
        const ii = p.imageinfo && p.imageinfo[0];
        if (!ii) continue;
        const thumb = ii.thumburl || ii.url;
        if (!thumb || !/\.(jpe?g|png|webp)(\?|$)/i.test(thumb)) continue;
        const coord = p.coordinates && p.coordinates[0];
        const dM = coord ? Math.round(Enrich.haversineM(st.lat, st.lon, coord.lat, coord.lon)) : null;
        const dtRaw = ii.extmetadata && ii.extmetadata.DateTimeOriginal && ii.extmetadata.DateTimeOriginal.value;
        const dtMatch = dtRaw ? String(dtRaw).match(/\d{4}-\d{2}-\d{2}/) : null;
        const looksLikeEv = /(charg|vinfast|trạm sạc|ev_station|electric_vehicle)/i.test(String(p.title || ''));
        out.push({
          id: `wiki_${p.pageid || out.length}`,
          url: thumb,
          category: looksLikeEv ? 'charger' : 'overview',
          is_real_station: looksLikeEv,
          source_type: 'real_commons_nearby',
          source_label: looksLikeEv
            ? 'Ảnh trạm sạc · Wikimedia'
            : `Ảnh khu vực${dM != null ? ` (~${dM} m)` : ''} · Wikimedia`,
          captured_date: dtMatch ? dtMatch[0] : null,
          base_helpful: 2
        });
      }
      wikiCache.set(st.station_id, out);
      return out;
    } catch {
      wikiCache.set(st.station_id, []);
      return [];
    }
  }

  function fetchExternalForStation(st) {
    return Promise.all([
      fetchOcmPhotos(st),
      fetchMapillaryPhotos(st),
      fetchWikimediaPhotos(st)
    ]).then(([ocm, mly, wiki]) => (ocm.length + mly.length + wiki.length) > 0);
  }

  function collectAllPhotos(st) {
    const tokens = Store.getApiTokens();
    const curatedMap = window.HN_STATION_PHOTOS_CURATED || {};
    const curated = (Array.isArray(curatedMap[st.station_id]) ? curatedMap[st.station_id] : []).map((p, i) => Object.assign({
      id: p.id || `cur_${st.station_id}_${i}`,
      is_real_station: true,
      source_type: 'curated',
      source_label: p.source_label || 'Ảnh trạm xác minh · Dự án',
      base_helpful: p.helpful != null ? p.helpful : CFG.HELPFUL_LOCK_THRESHOLD
    }, p));

    const osm = (Array.isArray(st.photos) ? st.photos : []).map((p, i) => Object.assign({
      id: p.id || `osm_${st.station_id}_${i}`,
      is_real_station: true,
      source_type: 'real_osm',
      base_helpful: CFG.HELPFUL_LOCK_THRESHOLD
    }, p));

    const user = Store.getUserPhotos(st.station_id).map((p, i) => Object.assign({
      id: p.id || `usr_${st.station_id}_${i}`,
      is_real_station: true,
      source_type: 'user_contributed',
      base_helpful: p.helpful || 0
    }, p));

    const ocm = ocmCache.get(`${st.station_id}:${tokens.openChargeMap.slice(-6)}`) || [];
    const mly = mapillaryCache.get(`${st.station_id}:${tokens.mapillary.slice(-6)}`) || [];
    const wiki = wikiCache.get(st.station_id) || [];

    // Điền ảnh thực tế từ bộ sưu tập image/ (HN_REAL_PHOTO_POOL) vào các mục góc chụp đang trống
    const existingReal = [...user, ...curated, ...osm, ...ocm];
    const coveredCats = new Set(existingReal.map(p => p.category));
    const pool = Array.isArray(window.HN_REAL_PHOTO_POOL) ? window.HN_REAL_PHOTO_POOL : [];
    const fillPhotos = [];
    if (pool.length) {
      const cats = ['charger', 'parking', 'overview', 'entrance'];
      const shift = Enrich.hashId(st.station_id) % cats.length;
      const orderedCats = [...cats.slice(shift), ...cats.slice(0, shift)];
      orderedCats.forEach(cat => {
        if (coveredCats.has(cat)) return;
        const candidates = pool.filter(p => p.category === cat);
        if (!candidates.length) return;
        const pick = candidates[Enrich.hashId(`${st.station_id}:${cat}`) % candidates.length];
        fillPhotos.push(Object.assign({}, pick, { id: `real_${st.station_id}_${pick.key}` }));
      });
    }

    return [...existingReal, ...fillPhotos, ...mly, ...wiki].map((p, idx) => {
      const pid = Store.getPhotoId(st.station_id, p, idx);
      const v = Store.getHelpfulState(pid, p.base_helpful);
      const isUser = p.source_type === 'user_contributed';
      const lockedByVotes = v.total >= CFG.HELPFUL_LOCK_THRESHOLD;
      return Object.assign({}, p, {
        _pid: pid,
        _helpful: v.total,
        _voted: v.voted,
        _canDelete: isUser && !lockedByVotes,
        _lockedByVotes: isUser && lockedByVotes
      });
    });
  }

  function filterByTab(allPhotos, tabKey) {
    if (tabKey === 'all') return allPhotos;
    if (tabKey === 'real_station') return allPhotos.filter(p => p.is_real_station);
    return allPhotos.filter(p => p.category === tabKey);
  }

  function compressImageToDataUrl(file) {
    return new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onerror = rej;
      reader.onload = () => {
        const img = new Image();
        img.onerror = rej;
        img.onload = () => {
          const maxW = 760;
          const scale = Math.min(1, maxW / img.width);
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          res(cv.toDataURL('image/jpeg', 0.78));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  ns.PhotoService = {
    fetchExternalForStation,
    collectAllPhotos,
    filterByTab,
    compressImageToDataUrl
  };
})();
