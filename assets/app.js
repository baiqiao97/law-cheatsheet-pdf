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
  // Keep ordinary browsing preferences separate from manual toggles of current results.
  var userOpen = Object.create(null), filteredOpen = Object.create(null);
  function isFiltering() { return !!(state.cat || state.ext || state.q); }
  function resetFilteredOpen() { filteredOpen = Object.create(null); }

  // Index text once. Each entry represents one downloadable file; folders are containers.
  var releaseSection = document.getElementById('big');
  var ordinarySection = document.getElementById('all');
  var releaseCards = releaseSection ? Array.prototype.slice.call(releaseSection.querySelectorAll('.rcard')) : [];
  function lower(value) { return (value || '').toLowerCase(); }
  function searchText(el) {
    var fields = ['data-name', 'data-cat', 'data-ext'].map(function (key) { return el.getAttribute(key) || ''; });
    if (el.classList.contains('rcard')) {
      el.querySelectorAll('.rtitle, .rdesc, .raset').forEach(function (node) { fields.push(node.textContent); });
    }
    return lower(fields.join(' '));
  }
  var searchIndex = new WeakMap();
  rows.concat(releaseCards).forEach(function (el) { searchIndex.set(el, searchText(el)); });
  function queryMatches(text) {
    if (!state.q) return true;
    // Common course-name abbreviations, not fuzzy matches across other subjects.
    var expanded = state.q.replace(/民诉(?:法)?/g, '民事诉讼法').replace(/刑诉(?:法)?/g, '刑事诉讼法');
    return text.indexOf(state.q) !== -1 || text.indexOf(expanded) !== -1;
  }
  function match(el, inheritedQueryMatch) {
    if (state.cat && el.getAttribute('data-cat') !== state.cat) return false;
    if (state.ext && lower(el.getAttribute('data-ext')) !== lower(state.ext)) return false;
    return inheritedQueryMatch === true || queryMatches(searchIndex.get(el));
  }

  function childRows(folder) {
    var sub = folder.querySelector('.sublist');
    return sub ? Array.prototype.slice.call(sub.querySelectorAll('.frow')) : [];
  }

  function apply() {
    var filtering = isFiltering();
    var shown = 0;
    folders.forEach(function (f) {
      var key = f.id || f.getAttribute('data-name');
      var kids = childRows(f);
      // Searching the folder title must reveal its contents, still subject to the active chips.
      var groupQuery = !!state.q && queryMatches(lower(f.getAttribute('data-name')));
      var hits = kids.filter(function (r) { return match(r, groupQuery); });
      var visible = hits.length > 0;
      f.hidden = !visible;
      // During filtering the list auto-expands unless the visitor explicitly
      // collapsed this group. A new filter reveals its newly matching results.
      var open = filtering
        ? (typeof filteredOpen[key] === 'boolean' ? filteredOpen[key] : visible)
        : !!userOpen[key];
      f.classList.toggle('is-open', open);
      kids.forEach(function (r) { r.hidden = hits.indexOf(r) === -1; });
      var sub = f.querySelector('.sublist');
      if (sub) sub.hidden = !open;
      var size = f.querySelector('.fsize');
      if (size) {
        size.textContent = (filtering && hits.length !== kids.length ? hits.length + ' / ' + kids.length : kids.length) + ' 份 PDF';
        size.title = filtering ? '匹配 ' + hits.length + ' 份，共 ' + kids.length + ' 份' : '共 ' + kids.length + ' 份';
      }
      var btn = f.querySelector('.folder-toggle');
      if (btn) {
        btn.textContent = open ? '收起' : '展开';
        btn.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      shown += hits.length;
    });
    rows.forEach(function (r) {
      if (r.classList.contains('is-folder') || r.closest('.is-folder')) return;
      var ok = match(r);
      r.hidden = !ok;
      if (ok) shown++;
    });
    var ordinaryCount = shown;
    var releaseCount = 0;
    releaseCards.forEach(function (card) {
      var ok = match(card);
      card.hidden = !ok;
      if (ok) releaseCount++;
    });
    shown += releaseCount;
    if (ordinarySection) ordinarySection.hidden = filtering && ordinaryCount === 0 && releaseCount > 0;
    if (releaseSection) releaseSection.hidden = releaseCount === 0;
    if (countEl) countEl.textContent = shown + ' 份';
    if (emptyEl) emptyEl.hidden = shown !== 0;
  }

  function syncChips(host, key) {
    if (!host) return;
    host.querySelectorAll('.chip').forEach(function (c) {
      var selected = (c.getAttribute('data-' + key) || '') === state[key];
      c.classList.toggle('is-on', selected);
      c.setAttribute('aria-pressed', String(selected));
    });
  }
  function wireChips(host, key) {
    if (!host) return;
    host.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.chip');
      if (!btn) return;
      var val = btn.getAttribute('data-' + key) || '';
      var next = (state[key] === val) ? '' : val;
      if (next !== state[key]) resetFilteredOpen();
      state[key] = next;
      syncChips(host, key);
      apply();
    });
  }
  wireChips(catChips, 'cat');
  wireChips(extChips, 'ext');

  if (q) {
    q.addEventListener('input', function () {
      var next = q.value.trim().toLowerCase();
      if (next !== state.q) resetFilteredOpen();
      state.q = next;
      apply();
    });
  }
  function clearFilters() {
    state.cat = state.ext = state.q = '';
    if (q) q.value = '';
    resetFilteredOpen();
    syncChips(catChips, 'cat');
    syncChips(extChips, 'ext');
    apply();
  }
  // These anchors represent the complete lists, never hidden search targets.
  document.querySelectorAll('a[href="#all"], a[href="#big"]').forEach(function (a) {
    a.addEventListener('click', function (ev) {
      if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      clearFilters();
    });
  });
  var resetBtn = document.getElementById('reset-filters');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    clearFilters();
    if (q) q.focus();
  });
  // Handle back/forward or a manually entered fragment when a filter hid it.
  window.addEventListener('hashchange', function () {
    var target = (location.hash === '#all') ? ordinarySection : (location.hash === '#big') ? releaseSection : null;
    if (target && target.hidden) {
      clearFilters();
      target.scrollIntoView();
    }
  });
  function toggleFolder(folder) {
    var key = folder.id || folder.getAttribute('data-name');
    var preferences = isFiltering() ? filteredOpen : userOpen;
    preferences[key] = !folder.classList.contains('is-open');
    apply();
  }

  /* ---------- preview modal ---------- */
  var previewTrigger = null, priorOverflow = '', background = [];
  function closeModal() {
    if (!modal || modal.hidden) return;
    if (window.SitePreview && window.SitePreview.close) window.SitePreview.close();
    modal.hidden = true;
    if (pvBody) pvBody.replaceChildren();
    document.body.style.overflow = priorOverflow;
    background.forEach(function (n) { n.removeAttribute('inert'); });
    background = [];
    if (previewTrigger && previewTrigger.isConnected) previewTrigger.focus();
    previewTrigger = null;
  }

  function openModal(url, name, trigger) {
    if (!modal) return;
    if (modal.hidden) {
      priorOverflow = document.body.style.overflow;
      background = Array.from(document.body.children).filter(function (n) {
        return n !== modal && !/^(SCRIPT|STYLE|LINK|META)$/.test(n.tagName) && !n.hasAttribute('inert');
      });
      background.forEach(function (n) { n.setAttribute('inert', ''); });
    }
    previewTrigger = trigger;
    if (pvTitle) pvTitle.textContent = name;
    if (pvDl) {
      pvDl.href = url;
      pvDl.setAttribute('download', name);
    }
    if (pvOpen) {
      pvOpen.href = url;
      pvOpen.removeAttribute('download');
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
    if (pvClose) pvClose.focus();
  }

  if (list) {
    list.addEventListener('click', function (ev) {
      var toggle = ev.target.closest('.folder-toggle');
      if (toggle) {
        var folder = toggle.closest('.is-folder');
        if (!folder) return;
        toggleFolder(folder);
        return;
      }
      var head = ev.target.closest('.is-folder > .fmain');
      if (head) {
        toggleFolder(head.closest('.is-folder'));
        return;
      }
      var btn = ev.target.closest('.pv');
      if (!btn) return;
      ev.preventDefault();
      openModal(btn.getAttribute('data-url'), btn.getAttribute('data-name'), btn);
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
    if (!modal || modal.hidden) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeModal(); return; }
    if (ev.key !== 'Tab') return;
    var items = Array.from(modal.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]),summary,iframe,[tabindex="0"]'
    )).filter(function (n) { return n.getClientRects().length > 0; });
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1], here = document.activeElement;
    if (ev.shiftKey && (here === first || !modal.contains(here))) {
      ev.preventDefault(); last.focus();
    } else if (!ev.shiftKey && (here === last || !modal.contains(here))) {
      ev.preventDefault(); first.focus();
    }
  });

  apply();
})();
