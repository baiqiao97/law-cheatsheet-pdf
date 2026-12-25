/* law-cheatsheet-pdf — 站点交互脚本 */
(function () {
  'use strict';

  var PDF_FILE = 'files/property-law-econ-law-cheatsheet.pdf';
  var RAW_URL = 'https://raw.githubusercontent.com/baiqiao97/law-cheatsheet-pdf/main/files/property-law-econ-law-cheatsheet.pdf';

  /* ---------- 复制原始文件直链 ---------- */
  var copyBtn = document.getElementById('copy-btn');
  var rawEl = document.getElementById('raw-url');
  if (copyBtn && rawEl) {
    rawEl.textContent = RAW_URL;
    copyBtn.addEventListener('click', function () {
      var done = function (ok) {
        var old = copyBtn.textContent;
        copyBtn.textContent = ok ? '已复制' : '复制失败';
        setTimeout(function () { copyBtn.textContent = old; }, 1800);
      };
      var fallback = function () {
        var ta = document.createElement('textarea');
        ta.value = RAW_URL;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        done(ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(RAW_URL).then(function () { done(true); }, fallback);
      } else {
        fallback();
      }
    });
  }

  /* ---------- 按需载入 PDF 预览 ---------- */
  var btn = document.getElementById('preview-btn');
  var load = document.getElementById('preview-load');
  var holder = document.getElementById('preview-holder');
  var empty = document.getElementById('preview-empty');

  function mountPreview() {
    if (!holder || holder.dataset.mounted === '1') { return; }
    var obj = document.createElement('object');
    obj.type = 'application/pdf';
    obj.data = PDF_FILE;
    obj.setAttribute('aria-label', '期末背诵册 PDF 预览');
    holder.appendChild(obj);
    holder.dataset.mounted = '1';
    if (empty) { empty.hidden = true; }
    holder.hidden = false;
  }

  if (btn) {
    btn.addEventListener('click', function () {
      mountPreview();
      document.getElementById('preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  if (load) {
    load.addEventListener('click', mountPreview);
  }
})();
