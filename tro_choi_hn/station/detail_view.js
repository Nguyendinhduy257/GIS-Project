/* Module: tro_choi_hn/station/detail_view.js
 * Trách nhiệm duy nhất: Render bảng Chi tiết Trạm (#drawerBody), xử lý điều hướng
 * ảnh trước/sau ổn định (không clobber drawerBody.onclick), bố cục các hàng nút
 * 1 dòng duy nhất (không wrap), vote Hữu ích, xóa ảnh rác và cấu hình API/JSON.
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});
  const CFG = ns.Config;
  const Store = ns.Store;
  const Enrich = ns.Enrichment;
  const Photos = ns.PhotoService;

  const TAB_I18N = {
    all: 'stn_tab_all',
    real_station: 'stn_tab_real',
    overview: 'stn_tab_overview',
    parking: 'stn_tab_parking',
    charger: 'stn_tab_charger',
    entrance: 'stn_tab_entrance'
  };
  const t = k => (window.EV_I18N ? window.EV_I18N.t(k) : k);
  const loc = s => (window.EV_I18N ? window.EV_I18N.localizeGeoText(s) : s);

  let state = {
    station: null,
    tab: 'all',
    photoIdx: 0,
    apiPanelOpen: false
  };

  function getFilteredPhotos(st) {
    const all = Photos.collectAllPhotos(st);
    const list = Photos.filterByTab(all, state.tab);
    return { all, list };
  }

  function stepPhoto(delta) {
    if (!state.station) return;
    const { list } = getFilteredPhotos(state.station);
    if (list.length <= 1) return;
    state.photoIdx = (state.photoIdx + delta + list.length) % list.length;
    render(state.station);
  }

  function render(rawSt) {
    const st = Enrich.enrichStation(rawSt);
    state.station = st;
    const body = document.getElementById('drawerBody');
    if (!body) return;

    const { all, list } = getFilteredPhotos(st);
    const realCount = all.filter(p => p.is_real_station).length;
    const areaCount = all.length - realCount;
    if (state.photoIdx >= list.length || state.photoIdx < 0) state.photoIdx = 0;
    const curPhoto = list[state.photoIdx] || null;

    const stInfo = Enrich.statusInfo(st);
    const tokens = Store.getApiTokens();
    const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${st.lat},${st.lon}`;
    const mapillaryUrl = `https://www.mapillary.com/app/?lat=${st.lat}&lng=${st.lon}&z=17`;
    const dirUrl = Enrich.buildDirectionsUrl(st);

    const kindTag = curPhoto
      ? (curPhoto.is_real_station
        ? `<span class="stn-kind-tag real">${t('stn_kind_real')}</span>`
        : `<span class="stn-kind-tag area">${t('stn_kind_area')}</span>`)
      : '';

    const navBtns = list.length > 1
      ? `<button type="button" class="stn-photo-nav prev" data-pnav="-1" aria-label="Previous">&#8249;</button>
         <button type="button" class="stn-photo-nav next" data-pnav="1" aria-label="Next">&#8250;</button>`
      : '';

    const heroContent = curPhoto
      ? `<img class="stn-hero-img" src="${Enrich.escHtml(curPhoto.url)}" alt="${Enrich.escHtml(Enrich.displayName(st))}" decoding="async">
         ${kindTag}
         <span class="stn-photo-badge">${Enrich.escHtml(loc(curPhoto.source_label))}${curPhoto.captured_date ? ` · ${Enrich.escHtml(curPhoto.captured_date)}` : ''}</span>
         ${navBtns}`
      : `<div class="stn-hero-empty">
           <strong>${t('stn_empty_title')}</strong>
           <span>${t('stn_empty_sub')}</span>
         </div>`;

    const photoBarHtml = curPhoto ? `
      <div class="stn-photo-bar">
        <span class="stn-photo-count tnum">${state.photoIdx + 1}/${list.length}</span>
        <button type="button" class="stn-pbar-btn${curPhoto._voted ? ' voted' : ''}" data-vote="${Enrich.escHtml(curPhoto._pid)}">
          👍 ${t('stn_helpful')} <span class="tnum">(${curPhoto._helpful})</span>
        </button>
        ${curPhoto._canDelete
          ? `<button type="button" class="stn-pbar-btn danger" data-del-photo="${Enrich.escHtml(curPhoto._pid)}">🗑 ${t('stn_delete')}</button>`
          : (curPhoto._lockedByVotes
            ? `<span class="stn-lock-tag">${t('stn_protected')}</span>`
            : `<span class="stn-lock-tag">${t('stn_sys_photo')}</span>`)}
      </div>` : '';

    const tabsHtml = CFG.PHOTO_TABS.map(tb =>
      `<button type="button" class="stn-ptab${state.tab === tb.key ? ' active' : ''}" data-pcat="${tb.key}" title="${Enrich.escHtml(t(TAB_I18N[tb.key] || tb.label))}">${Enrich.escHtml(t(TAB_I18N[tb.key] || tb.label))}</button>`
    ).join('');

    const apiPanelHtml = state.apiPanelOpen ? `
      <div class="stn-api-panel">
        <div class="stn-api-title">${t('stn_api_title')}</div>
        <label class="stn-api-row">
          <span>Mapillary Token</span>
          <input id="inpMapillaryToken" type="password" placeholder="MLY|..." value="${Enrich.escHtml(tokens.mapillary)}">
        </label>
        <label class="stn-api-row">
          <span>OpenChargeMap Key</span>
          <input id="inpOcmKey" type="password" placeholder="API Key..." value="${Enrich.escHtml(tokens.openChargeMap)}">
        </label>
        <div class="stn-api-btns">
          <button type="button" id="bSaveApiTokens" class="stn-act-btn primary">${t('stn_save_load')}</button>
          <button type="button" id="bExportPhotosJson" class="stn-act-btn">${t('stn_export_json')}</button>
          <label class="stn-act-btn">
            ${t('stn_import_json')}
            <input id="inpImportPhotosJson" type="file" accept="application/json" hidden>
          </label>
        </div>
      </div>` : '';

    const field = (label, val, full = false) => `
      <div class="stn-field${full ? ' full' : ''}">
        <span class="stn-flbl">${label}</span>
        <span class="stn-fval">${Enrich.escHtml(val)}</span>
      </div>`;

    const socketsHtml = `<div class="stn-sockets-list">${st.sockets.map(sk =>
      `<span class="stn-socket-tag">${Enrich.escHtml(loc(sk.type))}${sk.count ? ` ×${sk.count}` : ''}${sk.power_kw ? ` · ${sk.power_kw} kW` : ''}</span>`
    ).join('')}</div>`;

    body.innerHTML = `
      <div class="stn-detail" id="stnDetailRoot">
        <div class="stn-hero">
          <div class="stn-hero-img-wrap">${heroContent}</div>
          ${photoBarHtml}
          <div class="stn-photo-tabs" role="tablist" aria-label="Phân loại góc chụp">${tabsHtml}</div>
        </div>

        <div class="stn-photo-summary">
          <span class="stn-sum-item">${t('stn_sum_real')}: <strong class="tnum">${realCount}</strong></span>
          <span class="stn-sum-sep">·</span>
          <span class="stn-sum-item">${t('stn_sum_area')}: <strong class="tnum">${areaCount}</strong></span>
          <button type="button" class="stn-cfg-toggle" id="bToggleApiPanel" aria-expanded="${state.apiPanelOpen}">${t('stn_api_btn')}</button>
        </div>
        ${apiPanelHtml}

        <div class="stn-actions-row">
          <a class="stn-act-btn primary" href="${svUrl}" target="_blank" rel="noopener">${t('stn_act_sv')}</a>
          <a class="stn-act-btn" href="${mapillaryUrl}" target="_blank" rel="noopener">${t('stn_act_mly')}</a>
          <a class="stn-act-btn" href="${dirUrl}" target="_blank" rel="noopener">${t('stn_act_dir')}</a>
          <button type="button" class="stn-act-btn" id="bCopyStnCoord">${t('stn_act_coord')}</button>
        </div>

        <div class="stn-head-badges">
          <span class="stn-status ${stInfo.cls}">${stInfo.text}</span>
          <span class="stn-chip tnum">${Enrich.escHtml(st.station_id)}</span>
          <span class="stn-chip">${Enrich.escHtml(st.source || 'GIS')}</span>
        </div>

        <div class="stn-grid">
          ${field(t('stn_fld_name'), loc(st.name), true)}
          ${field(t('stn_fld_addr'), loc(st.address), true)}
          ${field(t('stn_fld_op'), loc(st.operator))}
          ${field(t('stn_fld_type'), loc(st.station_type))}
          ${field(t('stn_fld_power'), `${st.power_kw} kW`)}
          ${field(t('stn_fld_hours'), st.opening_hours)}
          <div class="stn-field full">
            <span class="stn-flbl">${t('stn_fld_sockets')}</span>
            ${socketsHtml}
          </div>
          ${field(t('stn_fld_coord'), `${st.lat.toFixed(6)}, ${st.lon.toFixed(6)}`, true)}
        </div>

        <div class="stn-upload-box">
          <select id="stnUploadCat" aria-label="Category">
            <option value="charger">${t('stn_tab_charger')}</option>
            <option value="parking">${t('stn_tab_parking')}</option>
            <option value="entrance">${t('stn_tab_entrance')}</option>
            <option value="overview">${t('stn_tab_overview')}</option>
          </select>
          <label class="stn-act-btn stn-upload-btn">
            ${t('stn_upload_btn')}
            <input id="stnUploadInput" type="file" accept="image/*" hidden>
          </label>
        </div>
      </div>
    `;

    bindEvents(st);
  }

  function bindEvents(st) {
    const root = document.getElementById('stnDetailRoot');
    if (!root) return;

    // Fallback tự động nếu ảnh ngoài (Wikimedia/Mapillary) tải lỗi
    const imgEl = root.querySelector('.stn-hero-img');
    if (imgEl) {
      imgEl.addEventListener('error', () => {
        const { list } = getFilteredPhotos(st);
        if (list.length > 1) stepPhoto(1);
      }, { once: true });
    }

    root.addEventListener('click', e => {
      const nav = e.target.closest('[data-pnav]');
      if (nav) {
        e.preventDefault();
        e.stopPropagation();
        stepPhoto(Number(nav.dataset.pnav));
        return;
      }
      const tab = e.target.closest('[data-pcat]');
      if (tab) {
        e.preventDefault();
        state.tab = tab.dataset.pcat;
        state.photoIdx = 0;
        render(st);
        return;
      }
      const voteBtn = e.target.closest('[data-vote]');
      if (voteBtn) {
        e.preventDefault();
        Store.toggleHelpfulVote(voteBtn.dataset.vote);
        render(st);
        return;
      }
      const delBtn = e.target.closest('[data-del-photo]');
      if (delBtn) {
        e.preventDefault();
        Store.removeUserPhoto(st.station_id, delBtn.dataset.delPhoto);
        state.photoIdx = Math.max(0, state.photoIdx - 1);
        render(st);
        return;
      }
      if (e.target.closest('#bToggleApiPanel')) {
        state.apiPanelOpen = !state.apiPanelOpen;
        render(st);
        return;
      }
      if (e.target.closest('#bSaveApiTokens')) {
        Store.setApiTokens({
          mapillary: (document.getElementById('inpMapillaryToken') || {}).value || '',
          openChargeMap: (document.getElementById('inpOcmKey') || {}).value || ''
        });
        state.apiPanelOpen = false;
        render(st);
        Photos.fetchExternalForStation(st).then(hasNew => {
          if (hasNew && state.station && state.station.station_id === st.station_id) render(st);
        });
        return;
      }
      if (e.target.closest('#bExportPhotosJson')) {
        Store.exportCuratedJson();
        return;
      }
      if (e.target.closest('#bCopyStnCoord')) {
        const txt = `${st.lat.toFixed(6)}, ${st.lon.toFixed(6)}`;
        if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
        const btn = document.getElementById('bCopyStnCoord');
        if (btn) {
          btn.textContent = t('stn_copied');
          setTimeout(() => { if (btn.isConnected) btn.textContent = t('stn_act_coord'); }, 1400);
        }
      }
    });

    const up = document.getElementById('stnUploadInput');
    if (up) {
      up.addEventListener('change', async () => {
        const file = up.files && up.files[0];
        if (!file) return;
        try {
          const dataUrl = await Photos.compressImageToDataUrl(file);
          const cat = (document.getElementById('stnUploadCat') || {}).value || 'charger';
          Store.addUserPhoto(st.station_id, {
            id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            url: dataUrl,
            category: cat,
            is_real_station: true,
            source_type: 'user_contributed',
            source_label: `Ảnh người dùng (${t(TAB_I18N[cat] || 'stn_tab_real')})`,
            captured_date: new Date().toISOString().slice(0, 10),
            helpful: 0
          });
          state.tab = 'real_station';
          state.photoIdx = 0;
          render(st);
        } catch { /* bỏ qua ảnh lỗi */ }
      });
    }

    const imp = document.getElementById('inpImportPhotosJson');
    if (imp) {
      imp.addEventListener('change', () => {
        const file = imp.files && imp.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            if (Store.importCuratedJsonText(reader.result)) render(st);
          } catch { /* JSON lỗi */ }
        };
        reader.readAsText(file);
      });
    }
  }

  function resetForStation(st) {
    state = {
      station: Enrich.enrichStation(st),
      tab: 'all',
      photoIdx: 0,
      apiPanelOpen: false
    };
  }

  function clear() {
    state.station = null;
  }

  // Hỗ trợ phím mũi tên trái/phải chuyển ảnh khi đang mở chi tiết trạm
  document.addEventListener('keydown', e => {
    if (!state.station) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepPhoto(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepPhoto(1); }
  });

  if (window.EV_I18N) {
    window.EV_I18N.onChange(() => {
      if (state.station) {
        const titleEl = document.getElementById('drawerTitle');
        const subEl = document.getElementById('drawerSub');
        if (titleEl) titleEl.textContent = Enrich.displayName(state.station);
        if (subEl) subEl.textContent = `${window.EV_I18N.districtName(state.station.district_name)} · ${state.station.station_id}`;
        render(state.station);
      }
    });
  }

  ns.DetailView = {
    resetForStation,
    render,
    stepPhoto,
    clear,
    getActiveStation: () => state.station
  };
})();
