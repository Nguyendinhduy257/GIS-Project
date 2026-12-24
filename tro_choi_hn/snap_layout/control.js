/* Module: tro_choi_hn/snap_layout/control.js
 * Trách nhiệm duy nhất: Bố cục Snap (Phải–Trái · Trái–Phải) và kéo thả tự do cho
 * #drawer & #legendStrip (giữ khóa chiều cao #drawer để không mất scrollbar, lưu localStorage).
 */
(function () {
  const KEY_SNAP = 'evgis3d_snap_preset_v1';
  const KEY_POS = 'evgis3d_panel_pos_v1';
  const VALID = ['right', 'left'];

  function loadJson(k, fb) {
    try { return JSON.parse(localStorage.getItem(k) || 'null') || fb; } catch { return fb; }
  }
  function saveJson(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
  }

  function init(opts = {}) {
    const trigger = document.getElementById('bSnap');
    const menu = document.getElementById('snapMenu');
    const drawer = document.getElementById('drawer');
    const legend = document.getElementById('legendStrip');
    const onMove = typeof opts.onMove === 'function' ? opts.onMove : () => {};
    const onMenuToggle = typeof opts.onMenuToggle === 'function' ? opts.onMenuToggle : () => {};
    const onSnapApply = typeof opts.onSnapApply === 'function' ? opts.onSnapApply : () => {};
    const onDragDrop = typeof opts.onDragDrop === 'function' ? opts.onDragDrop : () => {};
    if (!trigger || !menu || !drawer || !legend) return;

    let preset = VALID.includes(localStorage.getItem(KEY_SNAP)) ? localStorage.getItem(KEY_SNAP) : 'right';
    let posMap = loadJson(KEY_POS, {});

    function isMobile() { return window.innerWidth <= 720; }

    function clearFree(el) {
      el.classList.remove('is-free');
      el.style.left = '';
      el.style.top = '';
      el.style.height = '';
    }

    function applyFreePos(el, key, lockHeight) {
      if (isMobile() || !posMap[key]) return;
      const { x, y, h } = posMap[key];
      const maxH = Math.max(260, window.innerHeight - 92);
      const effH = lockHeight ? Math.min(h || maxH, maxH) : (el.offsetHeight || 160);
      const maxX = Math.max(12, window.innerWidth - (el.offsetWidth || 280) - 12);
      const maxY = Math.max(12, window.innerHeight - effH - 12);
      el.classList.add('is-free');
      el.style.left = `${Math.max(12, Math.min(x, maxX))}px`;
      el.style.top = `${Math.max(12, Math.min(y, maxY))}px`;
      if (lockHeight) el.style.height = `${Math.round(effH)}px`;
    }

    function applySnap(next, optsSnap = {}) {
      preset = VALID.includes(next) ? next : 'right';
      try { localStorage.setItem(KEY_SNAP, preset); } catch { /* ignore */ }
      document.body.classList.remove('snap-right', 'snap-left', 'snap-bottom');
      document.body.classList.add(`snap-${preset}`);

      if (!optsSnap.keepFree) {
        clearFree(drawer);
        clearFree(legend);
        posMap = {};
        saveJson(KEY_POS, posMap);
      }

      menu.querySelectorAll('.snap-card').forEach(c => {
        c.setAttribute('aria-pressed', String(c.dataset.snap === preset));
      });
      requestAnimationFrame(onMove);
      setTimeout(onMove, 220);
    }

    function makeDraggable(el, handleSel, storeKey, lockHeight) {
      const handle = el.querySelector(handleSel);
      if (!handle) return;
      let active = false, dragging = false, pid = null;
      let sx = 0, sy = 0, ox = 0, oy = 0, lockedH = null;

      handle.addEventListener('pointerdown', e => {
        if (isMobile() || e.button !== 0) return;
        if (e.target.closest('button, a, input, select')) return;
        const r = el.getBoundingClientRect();
        active = true;
        dragging = false;
        pid = e.pointerId;
        sx = e.clientX;
        sy = e.clientY;
        ox = r.left;
        oy = r.top;
        lockedH = lockHeight ? Math.min(Math.round(r.height), window.innerHeight - 92) : null;
        e.stopPropagation();
        e.preventDefault();
      });

      window.addEventListener('pointermove', e => {
        if (!active || (pid != null && e.pointerId !== pid)) return;
        const dx = e.clientX - sx;
        const dy = e.clientY - sy;
        if (!dragging) {
          if (Math.hypot(dx, dy) < 4) return;
          dragging = true;
          el.classList.add('is-free', 'is-dragging');
          el.style.left = `${Math.round(ox)}px`;
          el.style.top = `${Math.round(oy)}px`;
          if (lockedH) el.style.height = `${lockedH}px`;
        }
        const effH = lockedH || el.offsetHeight || 160;
        const nx = Math.max(12, Math.min(ox + dx, window.innerWidth - el.offsetWidth - 12));
        const ny = Math.max(12, Math.min(oy + dy, window.innerHeight - Math.min(effH, window.innerHeight - 24) - 12));
        el.style.left = `${Math.round(nx)}px`;
        el.style.top = `${Math.round(ny)}px`;
        onMove();
      });

      const endDrag = e => {
        if (!active || (e && e.pointerId != null && pid != null && e.pointerId !== pid)) return;
        active = false;
        pid = null;
        if (!dragging) return;
        dragging = false;
        el.classList.remove('is-dragging');
        const entry = {
          x: parseFloat(el.style.left) || 16,
          y: parseFloat(el.style.top) || 76
        };
        if (lockedH) entry.h = lockedH;
        posMap[storeKey] = entry;
        saveJson(KEY_POS, posMap);
        onDragDrop();
        onMove();
      };
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    }

    function positionMenu() {
      const r = trigger.getBoundingClientRect();
      const mw = 228;
      const left = Math.max(12, Math.min(r.left, window.innerWidth - mw - 12));
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(r.bottom + 8)}px`;
    }

    trigger.addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = menu.hidden;
      if (willOpen) positionMenu();
      menu.hidden = !willOpen;
      trigger.setAttribute('aria-expanded', String(willOpen));
      onMenuToggle(willOpen);
    });

    menu.addEventListener('click', e => {
      e.stopPropagation();
      const card = e.target.closest('.snap-card');
      if (!card) return;
      applySnap(card.dataset.snap);
      onSnapApply(card.dataset.snap);
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    });

    document.addEventListener('click', e => {
      if (!menu.hidden && !menu.contains(e.target) && !trigger.contains(e.target)) {
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        onMenuToggle(false);
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !menu.hidden) {
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        onMenuToggle(false);
      }
    });

    makeDraggable(drawer, '.drawer-head', 'drawer', true);
    makeDraggable(legend, '.legend-head', 'legend', false);

    applySnap(preset, { keepFree: true });
    applyFreePos(drawer, 'drawer', true);
    applyFreePos(legend, 'legend', false);
  }

  window.SnapLayoutControl = { init };
})();
