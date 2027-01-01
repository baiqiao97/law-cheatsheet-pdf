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
  // The matching versioned URL lives on the ordinary script tag.
  var previewScriptUrl = document.currentScript && document.currentScript.getAttribute('data-preview-src') || 'assets/preview.js';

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
    var vb=document.getElementById('view-control');if(vb)vb.hidden=ordinarySection.hidden;
    document.querySelectorAll('[data-quick]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.quick===state.q))});
    var fc=document.getElementById('filter-caption');if(fc)fc.textContent=[state.cat,state.ext].filter(Boolean).join(' · ');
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
  var previewEngine = null, enginePending = null, activePreviewEngine = null, previewRevision = 0, engineAttempts = 0;

  function engineReady(engine) {
    return engine && typeof engine.render === 'function' && typeof engine.close === 'function';
  }

  // One on-demand request at a time. A failed/slow request can be retried
  // without making the catalogue or original download links depend on it.
  function loadPreviewEngine() {
    if (previewEngine) return Promise.resolve(previewEngine);
    if (enginePending) return enginePending;
    if (engineReady(window.SitePreview)) {
      previewEngine = window.SitePreview;
      return Promise.resolve(previewEngine);
    }
    enginePending = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var settled = false;
      function finish(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (error) { script.remove(); reject(error); }
        else resolve(window.SitePreview);
      }
      var timer = setTimeout(function () { finish(new Error('加载预览功能超时')); }, 18000);
      script.async = true;
      engineAttempts++;
      script.src = previewScriptUrl + (engineAttempts === 1 ? '' :
        (previewScriptUrl.indexOf('?') === -1 ? '?' : '&') + 'retry=' + engineAttempts);
      script.onload = function () {
        finish(engineReady(window.SitePreview) ? null : new Error('预览功能未能启动'));
      };
      script.onerror = function () { finish(new Error('预览功能暂时无法加载')); };
      document.head.appendChild(script);
    }).then(function (engine) {
      previewEngine = engine; enginePending = null; return engine;
    }, function (error) {
      enginePending = null; throw error;
    });
    return enginePending;
  }

  function stillOpen(revision) {
    return modal && !modal.hidden && revision === previewRevision;
  }

  function stopPreview() {
    previewRevision++;
    if (activePreviewEngine) activePreviewEngine.close();
    activePreviewEngine = null;
  }

  function renderPreview(url, name) {
    if (!pvBody) return;
    stopPreview();
    var revision = previewRevision;
    var loading = document.createElement('p');
    loading.className = 'pv-loading';
    loading.setAttribute('role', 'status');
    loading.textContent = '正在加载预览功能，您也可以直接下载原文件…';
    pvBody.replaceChildren(loading);
    var slow = setTimeout(function () {
      if (stillOpen(revision)) loading.textContent = '网络可能较慢，仍在加载预览功能。可以关闭当前窗口，或者直接下载原文件。';
    }, 6000);

    loadPreviewEngine().then(function (engine) {
      clearTimeout(slow);
      if (!stillOpen(revision)) return;
      // Keep this particular engine even if an old timed-out script
      // subsequently completes and sets window.SitePreview again.
      activePreviewEngine = engine;
      return engine.render(url, name, pvBody);
    }).catch(function (error) {
      clearTimeout(slow);
      if (!stillOpen(revision)) return;
      var box = document.createElement('div');
      box.className = 'pv-note';
      box.setAttribute('role', 'status');
      var title = document.createElement('div');
      title.className = 'pv-note-title';
      title.textContent = error && error.message ? error.message : '预览功能暂时不可用';
      var detail = document.createElement('p');
      detail.className = 'pv-note-detail';
      detail.textContent = '您仍可使用上方按钮打开或下载原文件，也可以重新加载预览。';
      var retry = document.createElement('button');
      retry.className = 'btn btn-mini';
      retry.type = 'button';
      retry.textContent = '重新加载预览';
      retry.addEventListener('click', function () {
        if (stillOpen(revision)) {
          renderPreview(url, name);
          if (pvClose) pvClose.focus();
        }
      });
      box.append(title, detail, retry);
      pvBody.replaceChildren(box);
    });
  }
  function closeModal() {
    if (!modal || modal.hidden) return;
    stopPreview();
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
    modal.classList.toggle('is-phone', isPhone);
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    if (pvClose) pvClose.focus();
    renderPreview(url, name);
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

  // Reading desk v2: opt-in interaction; direct PDF links and the full catalogue survive without scripts.
  var panel=document.getElementById('filters'), keyHint=document.getElementById('search-key');
  if(panel && window.matchMedia){var wide=matchMedia('(min-width:881px)');
    function syncWidth(){panel.open=wide.matches;if(keyHint)keyHint.hidden=!wide.matches}
    syncWidth();if(wide.addEventListener)wide.addEventListener('change',syncWidth);else if(wide.addListener)wide.addListener(syncWidth);
  }
  document.addEventListener('keydown',function(e){if(e.key!=='/'||e.metaKey||e.ctrlKey||e.altKey||!q||!modal.hidden||e.target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;e.preventDefault();q.focus()});
  var viewBox=document.getElementById('view-control');
  if(viewBox && list){var mode='cards';try{if(localStorage.getItem('law-room.view')==='list')mode='list'}catch(e){}
    function setView(v){list.dataset.view=v;viewBox.dataset.view=v;viewBox.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.view===v))})}
    setView(mode);viewBox.hidden=false;viewBox.addEventListener('click',function(e){var b=e.target.closest('button[data-view]');if(!b)return;setView(b.dataset.view);try{localStorage.setItem('law-room.view',b.dataset.view)}catch(err){}});
  }
  document.querySelectorAll('[data-quick]').forEach(function(b){b.hidden=false;b.addEventListener('click',function(){
    if(!q)return;clearFilters();q.value=b.dataset.quick;q.dispatchEvent(new Event('input',{bubbles:true}));
    var t=ordinarySection&&!ordinarySection.hidden?ordinarySection:releaseSection;if(t){t.tabIndex=-1;t.focus({preventScroll:true});t.scrollIntoView({block:'start'})}
  })});
  if(q){q.addEventListener('keydown',function(e){if(e.key!=='Enter')return;
    var t=ordinarySection&&!ordinarySection.hidden?ordinarySection:releaseSection;if(t){e.preventDefault();t.tabIndex=-1;t.focus({preventScroll:true});t.scrollIntoView({block:'start'})}
  })}
  apply();
})();
