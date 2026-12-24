/* Module: tro_choi_hn/station/overlay_ui.js
 * Trách nhiệm duy nhất: Floating Preview Card (hover 120ms) và đường nối SVG Bezier
 * từ marker đang chọn tới bảng #drawer (Immersive Focus).
 */
(function () {
  const ns = (window.StationModules = window.StationModules || {});
  const Enrich = ns.Enrichment;

  let userPos = null;
  let hoverTimer = null;
  let previewEl = null;
  let connectorSvg = null;

  if (navigator.geolocation && navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(p => {
      if (p.state === 'granted') {
        navigator.geolocation.getCurrentPosition(pos => {
          userPos = [pos.coords.latitude, pos.coords.longitude];
        }, () => {}, { maximumAge: 600000, timeout: 4000 });
      }
    }).catch(() => {});
  }

  function ensurePreviewEl() {
    if (previewEl) return previewEl;
    previewEl = document.createElement('div');
    previewEl.id = 'stationPreview';
    previewEl.className = 'glass stn-preview';
    previewEl.hidden = true;
    document.body.appendChild(previewEl);
    return previewEl;
  }

  function ensureConnectorSvg() {
    if (connectorSvg) return connectorSvg;
    const svgNs = 'http://www.w3.org/2000/svg';
    connectorSvg = document.createElementNS(svgNs, 'svg');
    connectorSvg.id = 'stationConnector';
    connectorSvg.setAttribute('class', 'stn-connector');
    connectorSvg.setAttribute('aria-hidden', 'true');
    connectorSvg.innerHTML = '<path class="stn-conn-path" d=""></path><circle class="stn-conn-dot" r="4.5" cx="-20" cy="-20"></circle><circle class="stn-conn-dot" r="4" cx="-20" cy="-20"></circle>';
    document.body.appendChild(connectorSvg);
    return connectorSvg;
  }

  function showPreview(st, screenX, screenY) {
    const e = Enrich.enrichStation(st);
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      const el = ensurePreviewEl();
      const t = k => (window.EV_I18N ? window.EV_I18N.t(k) : k);
      const stInfo = Enrich.statusInfo(e);
      const refPt = userPos || [21.0285, 105.8542];
      const distLabel = `${userPos ? t('stn_dist_you') : t('stn_dist_center')} ${Enrich.fmtDist(Enrich.haversineM(refPt[0], refPt[1], e.lat, e.lon))}`;

      el.innerHTML = `
        <div class="stn-pv-top">
          <div class="stn-pv-name">${Enrich.escHtml(Enrich.displayName(e))}</div>
          <span class="stn-pv-id tnum">${Enrich.escHtml(e.station_id)}</span>
        </div>
        <div class="stn-pv-addr">${Enrich.escHtml(window.EV_I18N ? window.EV_I18N.localizeGeoText(e.address) : e.address)}</div>
        <div class="stn-pv-meta">
          <span class="stn-status ${stInfo.cls}">${stInfo.text}</span>
          <span class="tnum" style="color:var(--ink-muted)">${Enrich.escHtml(distLabel)}</span>
        </div>
        <div class="stn-pv-hint">${e.power_kw ? `${e.power_kw} kW · ` : ''}${Enrich.escHtml(t('stn_pv_hint'))}</div>
      `;
      el.hidden = false;
      const w = 264;
      const h = el.offsetHeight || 118;
      const left = (screenX + 18 + w > window.innerWidth - 12) ? Math.max(12, screenX - w - 18) : (screenX + 18);
      const top = Math.max(12, Math.min(screenY - h / 2, window.innerHeight - h - 12));
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
      requestAnimationFrame(() => el.classList.add('show'));
    }, 120);
  }

  function hidePreview() {
    clearTimeout(hoverTimer);
    if (!previewEl) return;
    previewEl.classList.remove('show');
    previewEl.hidden = true;
  }

  function updateConnector(activeStation, getScreenPoint) {
    const svg = ensureConnectorSvg();
    const path = svg.querySelector('.stn-conn-path');
    const dots = svg.querySelectorAll('.stn-conn-dot');
    const drawer = document.getElementById('drawer');
    if (!activeStation || !getScreenPoint || !drawer || !drawer.classList.contains('open')) {
      path.setAttribute('d', '');
      dots.forEach(d => { d.setAttribute('cx', '-20'); d.setAttribute('cy', '-20'); });
      return;
    }
    const pt = getScreenPoint(activeStation);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
    const dr = drawer.getBoundingClientRect();
    let tx, ty;
    if (window.innerWidth <= 720) {
      tx = dr.left + dr.width / 2;
      ty = dr.top + 4;
    } else if (dr.left > window.innerWidth / 2) {
      tx = dr.left;
      ty = Math.max(dr.top + 40, Math.min(pt.y, dr.bottom - 40));
    } else {
      tx = dr.right;
      ty = Math.max(dr.top + 40, Math.min(pt.y, dr.bottom - 40));
    }
    const mx = (pt.x + tx) / 2;
    path.setAttribute('d', `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)} C ${mx.toFixed(1)} ${pt.y.toFixed(1)}, ${mx.toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`);
    dots[0].setAttribute('cx', pt.x.toFixed(1));
    dots[0].setAttribute('cy', pt.y.toFixed(1));
    dots[1].setAttribute('cx', tx.toFixed(1));
    dots[1].setAttribute('cy', ty.toFixed(1));
  }

  ns.OverlayUI = {
    showPreview,
    hidePreview,
    updateConnector
  };
})();
