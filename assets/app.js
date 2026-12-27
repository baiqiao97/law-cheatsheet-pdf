/* law-exam-materials — 站点交互脚本 */
(function () {
  'use strict';

  var list = document.getElementById('flist');
  var q = document.getElementById('q');
  var countEl = document.getElementById('count');
  var emptyEl = document.getElementById('empty');
  var catChips = document.getElementById('cat-filters');
  var extChips = document.getElementById('ext-filters');
  var modal = document.getElementById('pv-modal');
  var pvTitle = document.getElementById('pv-title');
  var pvBody = document.getElementById('pv-body');
  var pvDl = document.getElementById('pv-dl');
  var pvOpen = document.getElementById('pv-open');
  var pvClose = document.getElementById('pv-close');

  var isPhone = (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) ||
    /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent);

  var rows = list ? Array.prototype.slice.call(list.querySelectorAll('.frow')) : [];
  var folders = list ? Array.prototype.slice.call(list.querySelectorAll('.is-folder')) : [];
  var state = { cat: '', ext: '', q: '' };
  var userOpen = {};

  function match(r) {
    if (state.cat && r.getAttribute('data-cat') !== state.cat) return false;
    if (state.ext && r.getAttribute('data-ext') !== state.ext) return false;
    if (state.q) {
      var hay = (r.getAttribute('data-name') || '') + ' ' + (r.getAttribute('data-cat') || '');
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }

  function childRows(folder) {
    var sub = folder.querySelector('.sublist');
    return sub ? Array.prototype.slice.call(sub.querySelectorAll('.frow')) : [];
  }

  function apply() {
    var filtering = !!(state.cat || state.ext || state.q);
    var shown = 0;
    folders.forEach(function (f) {
      var key = f.id || f.getAttribute('data-name');
      var kids = childRows(f);
      var anyKid = kids.some(match);
      var visible = match(f) || anyKid;
      f.hidden = !visible;
      var open = !!userOpen[key] || (filtering && anyKid);
      f.classList.toggle('is-open', open);
      kids.forEach(function (r) { r.hidden = !match(r); });
      var sub = f.querySelector('.sublist');
      if (sub) sub.hidden = !open;
      var btn = f.querySelector('.folder-toggle');
      if (btn) {
        btn.textContent = open ? '收起' : '展开';
        btn.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      if (visible) shown++;
    });
    rows.forEach(function (r) {
      if (r.classList.contains('is-folder') || r.closest('.is-folder')) return;
      var ok = match(r);
      r.hidden = !ok;
      if (ok) shown++;
    });
    if (countEl) countEl.textContent = shown;
    if (emptyEl) emptyEl.hidden = shown !== 0;
  }

  function wireChips(host, key) {
    if (!host) return;
    host.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.chip');
      if (!btn) return;
      var val = btn.getAttribute('data-' + key) || '';
      state[key] = (state[key] === val) ? '' : val;
      host.querySelectorAll('.chip').forEach(function (c) {
        c.classList.toggle('is-on', (c.getAttribute('data-' + key) || '') === state[key]);
      });
      apply();
    });
  }
  wireChips(catChips, 'cat');
  wireChips(extChips, 'ext');

  if (q) {
    q.addEventListener('input', function () {
      state.q = q.value.trim().toLowerCase();
      apply();
    });
  }

  /* ---------- preview modal ---------- */
  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    if (pvBody) pvBody.innerHTML = '';
    document.body.style.overflow = '';
  }

  function openModal(url, name) {
    if (!modal) return;
    if (pvTitle) pvTitle.textContent = name;
    if (pvDl) {
      pvDl.href = url;
      pvDl.setAttribute('download', name);
    }
    if (pvOpen) {
      pvOpen.href = url;
      pvOpen.setAttribute('download', name);
    }
    if (pvBody) {
      if (window.SitePreview && window.SitePreview.render) {
        window.SitePreview.render(url, name, pvBody);
      } else {
        /* fallback: iframe works on phones, while <object> is often blocked */
        pvBody.innerHTML = '';
        var frame = document.createElement('iframe');
        frame.src = url;
        frame.title = name;
        frame.setAttribute('allowfullscreen', '');
        frame.setAttribute('loading', 'eager');
        pvBody.appendChild(frame);
      }
    }
    modal.classList.toggle('is-phone', isPhone);
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  if (list) {
    list.addEventListener('click', function (ev) {
      var toggle = ev.target.closest('.folder-toggle');
      if (toggle) {
        var folder = toggle.closest('.is-folder');
        if (!folder) return;
        var key = folder.id || folder.getAttribute('data-name');
        userOpen[key] = !folder.classList.contains('is-open');
        apply();
        return;
      }
      var head = ev.target.closest('.is-folder > .fmain');
      if (head) {
        var f = head.closest('.is-folder');
        var id = f.id || f.getAttribute('data-name');
        userOpen[id] = !f.classList.contains('is-open');
        apply();
        return;
      }
      var btn = ev.target.closest('.pv');
      if (!btn) return;
      ev.preventDefault();
      openModal(btn.getAttribute('data-url'), btn.getAttribute('data-name'));
    });
  }

  /* deep link: ?preview=<file name> opens that PDF preview straight away */
  var wanted = null;
  try {
    var m = /[?&]preview=([^&]+)/.exec(window.location.search);
    if (m) wanted = decodeURIComponent(m[1].replace(/\+/g, ' '));
  } catch (e) { wanted = null; }
  if (wanted && list) {
    rows.forEach(function (r) {
      var btn = r.querySelector('.pv');
      if (btn && (btn.getAttribute('data-name') === wanted || btn.getAttribute('data-legacy-name') === wanted)) {
        var f = r.closest('.is-folder');
        if (f) userOpen[f.id || f.getAttribute('data-name')] = true;
        apply();
        btn.click();
      }
    });
  }
  if (pvClose) pvClose.addEventListener('click', closeModal);
  if (modal) {
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) closeModal();
    });
  }
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && modal && !modal.hidden) {
      closeModal();
      document.body.style.overflow = '';
    }
  });
  if (modal) {
    modal.addEventListener('transitionend', function () {
      document.body.style.overflow = '';
    });
  }

  apply();
})();
