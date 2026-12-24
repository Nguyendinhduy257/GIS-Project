/* Module: tro_choi_hn/grid_opacity/control.js
 * Trách nhiệm duy nhất: Bộ điều khiển độ mờ lớp ô lưới (Smart Opacity Control)
 * - Continuous slider 0-100% (bước 1%, click trực tiếp trên thanh)
 * - Quick presets 1 hàng (0%, 15%, 25%, 40%, 65%, 85%, 100%)
 * - Scroll-to-adjust (lăn chuột +/-3%, Shift+lăn +/-1%, chặn zoom bản đồ)
 * - Toggle Bật/Tắt + Opacity Memory (ghi nhớ mức gần nhất + Reset 85%)
 * - Hoàn toàn tách biệt với Leaflet/MapLibre qua callback onApply(effectiveAlpha, state)
 */
(function () {
  const STORAGE_KEY = 'evgis_grid_opacity_v1';
  const DEFAULT_VAL = 85;
  const PRESETS = [0, 15, 25, 40, 65, 85, 100];

  const t = (k, p) => (window.EV_I18N ? window.EV_I18N.t(k, p) : k);

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (raw && typeof raw.value === 'number') {
        return {
          enabled: raw.enabled !== false,
          value: Math.max(0, Math.min(100, Math.round(raw.value))),
          lastNonZero: Math.max(5, Math.min(100, Math.round(raw.lastNonZero || DEFAULT_VAL)))
        };
      }
    } catch { /* ignore */ }
    return { enabled: true, value: DEFAULT_VAL, lastNonZero: DEFAULT_VAL };
  }

  function saveState(st) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch { /* ignore */ }
  }

  function init(opts = {}) {
    const mountEl = opts.mountTriggerEl;
    const onApply = typeof opts.onApply === 'function' ? opts.onApply : () => {};
    if (!mountEl) return null;

    const state = loadState();
    let panelOpen = false;

    // 1. Nút trigger gọn gắn trên #modeBar
    const triggerBtn = document.createElement('button');
    triggerBtn.id = 'bGridOpacity';
    triggerBtn.type = 'button';
    triggerBtn.className = 'gop-trigger';
    triggerBtn.setAttribute('aria-expanded', 'false');
    mountEl.appendChild(triggerBtn);

    // 2. Popover Smart Opacity Control nổi ngay dưới #modeBar
    const panel = document.createElement('section');
    panel.id = 'gridOpacityPanel';
    panel.className = 'glass gop-panel';
    panel.setAttribute('role', 'dialog');
    panel.hidden = true;
    document.body.appendChild(panel);

    function effectiveValue() {
      return state.enabled ? state.value : 0;
    }

    function notify() {
      saveState(state);
      renderTrigger();
      if (panelOpen) renderPanel();
      onApply(effectiveValue() / 100, Object.assign({}, state));
    }

    function setValue(val) {
      const clean = Math.max(0, Math.min(100, Math.round(val)));
      state.value = clean;
      if (clean > 0) {
        state.enabled = true;
        state.lastNonZero = clean;
      } else {
        state.enabled = false;
      }
      notify();
    }

    function toggleEnabled() {
      if (state.enabled && state.value > 0) {
        state.lastNonZero = state.value;
        state.enabled = false;
      } else {
        state.enabled = true;
        state.value = state.lastNonZero || DEFAULT_VAL;
      }
      notify();
    }

    function resetDefault() {
      state.enabled = true;
      state.value = DEFAULT_VAL;
      state.lastNonZero = DEFAULT_VAL;
      notify();
    }

    function renderTrigger() {
      const eff = effectiveValue();
      triggerBtn.classList.toggle('is-off', eff === 0);
      triggerBtn.classList.toggle('is-dim', eff > 0 && eff < 60);
      triggerBtn.title = t('op_trigger_title');
      triggerBtn.setAttribute('aria-expanded', String(panelOpen));
      triggerBtn.innerHTML = `
        <svg class="gop-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1"/>
          <rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <rect x="14" y="14" width="7" height="7" rx="1"/>
        </svg>
        <span class="gop-tr-txt">${t('op_trigger_label')}</span>
        <span class="gop-tr-pct tnum">${eff}%</span>
      `;
    }

    function positionPanel() {
      const r = triggerBtn.getBoundingClientRect();
      const pw = 276;
      const left = Math.max(12, Math.min(r.left, window.innerWidth - pw - 12));
      panel.style.left = `${Math.round(left)}px`;
      panel.style.top = `${Math.round(r.bottom + 8)}px`;
    }

    function renderPanel() {
      const eff = effectiveValue();
      const presetsHtml = PRESETS.map(p =>
        `<button type="button" class="gop-preset${eff === p ? ' active' : ''}" data-gop-preset="${p}">${p}%</button>`
      ).join('');

      panel.setAttribute('aria-label', t('op_panel_title'));
      panel.innerHTML = `
        <div class="gop-head">
          <span class="gop-title">${t('op_panel_title')}</span>
          <button type="button" class="gop-switch${state.enabled && eff > 0 ? ' on' : ''}" id="bGopToggle" role="switch" aria-checked="${state.enabled && eff > 0}">
            <span>${state.enabled && eff > 0 ? t('op_on') : t('op_off')}</span>
          </button>
        </div>

        <div class="gop-slider-row">
          <input id="gopRange" class="gop-range" type="range" min="0" max="100" step="1" value="${eff}" aria-label="${t('op_panel_title')}">
          <span id="gopVal" class="gop-val tnum">${eff}%</span>
        </div>
        <div class="gop-hint">${t('op_hint')}</div>

        <div class="gop-presets-label">${t('op_presets')}</div>
        <div class="gop-presets">${presetsHtml}</div>

        <div class="gop-foot">
          <span class="gop-mem tnum">${t('op_last_used')}: ${state.lastNonZero}%</span>
          <button type="button" class="gop-reset" id="bGopReset">${t('op_reset')}</button>
        </div>
      `;

      const range = panel.querySelector('#gopRange');
      if (range) {
        range.style.setProperty('--gop-pct', `${eff}%`);
        range.addEventListener('input', () => {
          const v = Number(range.value);
          state.value = v;
          if (v > 0) { state.enabled = true; state.lastNonZero = v; }
          else { state.enabled = false; }
          range.style.setProperty('--gop-pct', `${v}%`);
          const valEl = panel.querySelector('#gopVal');
          if (valEl) valEl.textContent = `${v}%`;
          panel.querySelectorAll('.gop-preset').forEach(b => b.classList.toggle('active', Number(b.dataset.gopPreset) === v));
          const sw = panel.querySelector('#bGopToggle');
          if (sw) {
            sw.classList.toggle('on', v > 0);
            sw.setAttribute('aria-checked', String(v > 0));
            sw.querySelector('span').textContent = v > 0 ? t('op_on') : t('op_off');
          }
          saveState(state);
          renderTrigger();
          onApply(v / 100, Object.assign({}, state));
        });
      }
    }

    function openPanel() {
      panelOpen = true;
      renderPanel();
      positionPanel();
      panel.hidden = false;
      renderTrigger();
    }

    function closePanel() {
      if (!panelOpen) return;
      panelOpen = false;
      panel.hidden = true;
      renderTrigger();
    }

    triggerBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (panelOpen) closePanel();
      else openPanel();
    });

    // Scroll-to-adjust ngay trên nút trigger hoặc bên trong popover (chặn zoom bản đồ)
    function handleWheel(e) {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 1 : 3;
      const dir = e.deltaY < 0 ? 1 : -1;
      setValue(effectiveValue() + dir * step);
    }
    triggerBtn.addEventListener('wheel', handleWheel, { passive: false });
    panel.addEventListener('wheel', handleWheel, { passive: false });

    panel.addEventListener('click', e => {
      e.stopPropagation();
      const pBtn = e.target.closest('[data-gop-preset]');
      if (pBtn) { setValue(Number(pBtn.dataset.gopPreset)); return; }
      if (e.target.closest('#bGopToggle')) { toggleEnabled(); return; }
      if (e.target.closest('#bGopReset')) { resetDefault(); }
    });

    document.addEventListener('click', e => {
      if (panelOpen && !panel.contains(e.target) && !triggerBtn.contains(e.target)) {
        closePanel();
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panelOpen) closePanel();
    });

    if (window.EV_I18N) {
      window.EV_I18N.onChange(() => {
        renderTrigger();
        if (panelOpen) renderPanel();
      });
    }

    // Khởi tạo lần đầu
    renderTrigger();
    onApply(effectiveValue() / 100, Object.assign({}, state));

    return {
      getAlpha: () => effectiveValue() / 100,
      setValue,
      toggleEnabled,
      resetDefault,
      closePanel
    };
  }

  window.GridOpacityControl = { init };
})();
