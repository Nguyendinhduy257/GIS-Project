/* Module: tro_choi_hn/station/index.js
 * Trách nhiệm duy nhất: Facade lắp ráp các module con và xuất giao diện ổn định
 * window.StationDiscovery cho cả bản 2D (Leaflet) và bản 3D (MapLibre).
 */
(function () {
  const ns = window.StationModules || {};
  const Enrich = ns.Enrichment;
  const Photos = ns.PhotoService;
  const Overlay = ns.OverlayUI;
  const Detail = ns.DetailView;

  let activeStation = null;
  let activeGetScreenPoint = null;
  let activeOnClose = null;

  function openStation(rawSt, opts = {}) {
    const st = Enrich.enrichStation(rawSt);
    Overlay.hidePreview();
    activeStation = st;
    activeGetScreenPoint = opts.getScreenPoint || null;
    activeOnClose = opts.onClose || null;

    const drawer = document.getElementById('drawer');
    const titleEl = document.getElementById('drawerTitle');
    const subEl = document.getElementById('drawerSub');
    if (titleEl) titleEl.textContent = Enrich.displayName(st);
    if (subEl) subEl.textContent = `${window.EV_I18N ? window.EV_I18N.districtName(st.district_name) : (st.district_name || 'Hà Nội')} · ${st.station_id}`;

    Detail.resetForStation(st);
    Detail.render(st);

    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
      document.body.classList.add('drawer-open');
    }
    requestAnimationFrame(() => Overlay.updateConnector(activeStation, activeGetScreenPoint));
    setTimeout(() => Overlay.updateConnector(activeStation, activeGetScreenPoint), 260);

    Photos.fetchExternalForStation(st).then(hasNew => {
      if (hasNew && activeStation && activeStation.station_id === st.station_id) {
        Detail.render(st);
      }
    });
  }

  function clearSelection() {
    const prev = activeStation;
    activeStation = null;
    Detail.clear();
    Overlay.updateConnector(null, null);
    if (prev && typeof activeOnClose === 'function') activeOnClose();
  }

  window.StationDiscovery = {
    getStations: Enrich.getStations,
    enrichStation: Enrich.enrichStation,
    displayName: Enrich.displayName,
    statusInfo: Enrich.statusInfo,
    showPreview: Overlay.showPreview,
    hidePreview: Overlay.hidePreview,
    openStation,
    clearSelection,
    updateConnector: () => Overlay.updateConnector(activeStation, activeGetScreenPoint),
    getActiveId: () => (activeStation ? activeStation.station_id : null)
  };
})();
