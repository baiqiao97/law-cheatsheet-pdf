/* 通用资料预览器：ZIP 目录浏览 + PPTX / DOCX / XLSX / PDF / 图片 / 文本内联预览 */
(function () {
  'use strict';

  var decoder = new TextDecoder('utf-8');
  var parser = new DOMParser();
  var blobUrls = [];
  var zipCache = {};

  function ext(name) {
    var m = /\.([^.\/]+)$/.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  }

  function baseName(path) {
    return (path || '').split('/').pop();
  }

  function fmtSize(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function clearBlobUrls() {
    blobUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    blobUrls = [];
  }

  function makeBlobUrl(data, type) {
    var url = URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' }));
    blobUrls.push(url);
    return url;
  }

  function note(container, title, detail, action) {
    var box = el('div', 'pv-note');
    box.appendChild(el('div', 'pv-note-title', title));
    if (detail) box.appendChild(el('p', 'pv-note-detail', detail));
    if (action) box.appendChild(action);
    container.appendChild(box);
  }

  /* ---------- 零依赖 ZIP 读取（中央目录 + STORE / DEFLATE） ---------- */

  async function readZip(buffer) {
    var bytes = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var eocd = -1;
    var min = Math.max(0, bytes.length - 65557);
    for (var i = bytes.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
    var cdSize = dv.getUint32(eocd + 12, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    var entries = [];
    var p = cdOff;
    while (p + 46 <= cdOff + cdSize && dv.getUint32(p, true) === 0x02014b50) {
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var usize = dv.getUint32(p + 24, true);
      var nlen = dv.getUint16(p + 28, true);
      var elen = dv.getUint16(p + 30, true);
      var clen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var name = decoder.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + clen;
      if (name.charAt(name.length - 1) === '/') continue;
      entries.push({ name: name, method: method, csize: csize, usize: usize, localOff: localOff });
    }
    return { bytes: bytes, dv: dv, entries: entries };
  }

  async function readEntry(zip, entry) {
    var off = entry.localOff;
    if (zip.dv.getUint32(off, true) !== 0x04034b50) throw new Error('ZIP 条目损坏');
    var nlen = zip.dv.getUint16(off + 26, true);
    var elen = zip.dv.getUint16(off + 28, true);
    var start = off + 30 + nlen + elen;
    var raw = zip.bytes.subarray(start, start + entry.csize);
    if (entry.method === 0) return raw;
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持解压此压缩包，请升级到新版 Chrome / Edge / Firefox / Safari');
      }
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([raw]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('不支持的 ZIP 压缩方式：' + entry.method);
  }

  function toArrayBuffer(data) {
    if (data instanceof ArrayBuffer) return data;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  }

  function xmlOf(data) {
    return parser.parseFromString(decoder.decode(data), 'application/xml');
  }

  /* ---------- Office Open XML 解析 ---------- */

  function paraText(node) {
    var out = '';
    var ts = node.getElementsByTagName('a:t');
    for (var i = 0; i < ts.length; i++) out += ts[i].textContent || '';
    return out.trim();
  }

  async function parsePptx(data) {
    var zip = await readZip(toArrayBuffer(data));
    var byName = {};
    zip.entries.forEach(function (e) { byName[e.name] = e; });
    var slides = zip.entries.filter(function (e) {
      return /^ppt\/slides\/slide\d+\.xml$/.test(e.name);
    }).sort(function (a, b) {
      var na = parseInt(/slide(\d+)\.xml$/.exec(a.name)[1], 10);
      var nb = parseInt(/slide(\d+)\.xml$/.exec(b.name)[1], 10);
      return na - nb;
    });
    var out = [];
    for (var i = 0; i < slides.length; i++) {
      var s = slides[i];
      var num = /slide(\d+)\.xml$/.exec(s.name)[1];
      var xml = xmlOf(await readEntry(zip, s));
      var paras = [];
      var ps = xml.getElementsByTagName('a:p');
      for (var j = 0; j < ps.length; j++) {
        var t = paraText(ps[j]);
        if (t) paras.push(t);
      }
      var relsName = 'ppt/slides/_rels/slide' + num + '.xml.rels';
      var images = [];
      if (byName[relsName]) {
        var relsXml = xmlOf(await readEntry(zip, byName[relsName]));
        var rels = relsXml.getElementsByTagName('Relationship');
        var map = {};
        for (var r = 0; r < rels.length; r++) {
          var type = rels[r].getAttribute('Type') || '';
          var target = rels[r].getAttribute('Target') || '';
          if (type.indexOf('/image') !== -1) {
            var clean = target.replace(/^\.\.\//, 'ppt/');
            map[rels[r].getAttribute('Id')] = clean.charAt(0) === '/' ? clean.slice(1) : clean;
          }
        }
        var blips = xml.getElementsByTagName('a:blip');
        for (var b = 0; b < blips.length; b++) {
          var rid = blips[b].getAttribute('r:embed') || blips[b].getAttribute('embed');
          var path = map[rid];
          if (path && byName[path]) {
            var imgData = await readEntry(zip, byName[path]);
            var mime = 'image/' + (ext(path) === 'jpg' ? 'jpeg' : ext(path));
            images.push(makeBlobUrl(imgData, mime));
          }
        }
      }
      out.push({ num: num, paras: paras, images: images });
    }
    return out;
  }

  async function parseDocx(data) {
    var zip = await readZip(toArrayBuffer(data));
    var entry = null;
    zip.entries.forEach(function (e) { if (e.name === 'word/document.xml') entry = e; });
    if (!entry) throw new Error('DOCX 结构不完整');
    var xml = xmlOf(await readEntry(zip, entry));
    var body = xml.getElementsByTagName('w:body')[0] || xml.documentElement;
    var blocks = [];
    var nodes = body.childNodes;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType !== 1) continue;
      var tag = n.localName || n.nodeName.split(':').pop();
      if (tag === 'p') {
        var txt = '';
        var ts = n.getElementsByTagName('w:t');
        for (var j = 0; j < ts.length; j++) txt += ts[j].textContent || '';
        var style = '';
        var pStyle = n.getElementsByTagName('w:pStyle');
        if (pStyle.length) style = pStyle[0].getAttribute('w:val') || '';
        if (txt.trim()) blocks.push({ type: 'p', text: txt, style: style });
      } else if (tag === 'tbl') {
        var rows = [];
        var trs = n.getElementsByTagName('w:tr');
        for (var r = 0; r < trs.length; r++) {
          var cells = [];
          var tcs = trs[r].getElementsByTagName('w:tc');
          for (var c = 0; c < tcs.length; c++) {
            var ct = '';
            var cts = tcs[c].getElementsByTagName('w:t');
            for (var k = 0; k < cts.length; k++) ct += cts[k].textContent || '';
            cells.push(ct.trim());
          }
          rows.push(cells);
        }
        blocks.push({ type: 'table', rows: rows });
      }
    }
    return blocks;
  }

  async function parseXlsx(data) {
    var zip = await readZip(toArrayBuffer(data));
    var byName = {};
    zip.entries.forEach(function (e) { byName[e.name] = e; });
    var shared = [];
    if (byName['xl/sharedStrings.xml']) {
      var sx = xmlOf(await readEntry(zip, byName['xl/sharedStrings.xml']));
      var sis = sx.getElementsByTagName('si');
      for (var i = 0; i < sis.length; i++) {
        var t = '';
        var ts = sis[i].getElementsByTagName('t');
        for (var j = 0; j < ts.length; j++) t += ts[j].textContent || '';
        shared.push(t);
      }
    }
    var sheets = zip.entries.filter(function (e) {
      return /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name);
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var out = [];
    for (var s = 0; s < sheets.length; s++) {
      var xml = xmlOf(await readEntry(zip, sheets[s]));
      var rows = [];
      var rs = xml.getElementsByTagName('row');
      for (var r = 0; r < rs.length; r++) {
        var cells = [];
        var cs = rs[r].getElementsByTagName('c');
        for (var c = 0; c < cs.length; c++) {
          var v = cs[c].getElementsByTagName('v');
          var val = v.length ? v[0].textContent || '' : '';
          if (cs[c].getAttribute('t') === 's') val = shared[parseInt(val, 10)] || '';
          cells.push(val);
        }
        rows.push(cells);
      }
      out.push({ name: baseName(sheets[s].name), rows: rows });
    }
    return out;
  }

  /* ---------- 渲染各类内容 ---------- */

  function renderPptx(container, slides, title) {
    var head = el('div', 'pv-subhead', title + ' · 共 ' + slides.length + ' 页幻灯片');
    container.appendChild(head);
    var wrap = el('div', 'pv-slides');
    slides.forEach(function (s) {
      var card = el('div', 'pv-slide');
      card.appendChild(el('div', 'pv-slide-no', '第 ' + s.num + ' 页'));
      var body = el('div', 'pv-slide-body');
      s.paras.forEach(function (t) { body.appendChild(el('p', '', t)); });
      card.appendChild(body);
      if (s.images.length) {
        var imgs = el('div', 'pv-slide-imgs');
        s.images.forEach(function (u) {
          var img = document.createElement('img');
          img.src = u;
          img.alt = '幻灯片图片';
          imgs.appendChild(img);
        });
        card.appendChild(imgs);
      }
      wrap.appendChild(card);
    });
    container.appendChild(wrap);
  }

  function renderDocx(container, blocks, title) {
    container.appendChild(el('div', 'pv-subhead', title + ' · 文本文档'));
    var doc = el('div', 'pv-document');
    blocks.forEach(function (b) {
      if (b.type === 'p') {
        var tag = /Heading1|Title/.test(b.style) ? 'h2' : (/Heading/.test(b.style) ? 'h3' : 'p');
        doc.appendChild(el(tag, '', b.text));
      } else if (b.type === 'table') {
        var tbl = document.createElement('table');
        tbl.className = 'pv-table';
        b.rows.forEach(function (row) {
          var tr = document.createElement('tr');
          row.forEach(function (cell) { tr.appendChild(el('td', '', cell)); });
          tbl.appendChild(tr);
        });
        doc.appendChild(tbl);
      }
    });
    container.appendChild(doc);
  }

  function renderXlsx(container, sheets, title) {
    container.appendChild(el('div', 'pv-subhead', title + ' · ' + sheets.length + ' 个工作表'));
    sheets.forEach(function (sh) {
      container.appendChild(el('h4', 'pv-sheet-name', sh.name));
      var tbl = document.createElement('table');
      tbl.className = 'pv-table';
      sh.rows.forEach(function (row) {
        var tr = document.createElement('tr');
        row.forEach(function (cell) { tr.appendChild(el('td', '', cell)); });
        tbl.appendChild(tr);
      });
      container.appendChild(tbl);
    });
  }

  function renderText(container, text, title, isCsv) {
    container.appendChild(el('div', 'pv-subhead', title));
    if (isCsv) {
      var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
      var tbl = document.createElement('table');
      tbl.className = 'pv-table';
      lines.slice(0, 500).forEach(function (line, idx) {
        var tr = document.createElement('tr');
        line.split(/[,;\t]/).forEach(function (cell) {
          tr.appendChild(el(idx === 0 ? 'th' : 'td', '', cell.trim()));
        });
        tbl.appendChild(tr);
      });
      container.appendChild(tbl);
    } else {
      container.appendChild(el('pre', 'pv-text', text.slice(0, 400000)));
    }
  }

  function renderImage(container, data, title) {
    container.appendChild(el('div', 'pv-subhead', title));
    var img = document.createElement('img');
    img.className = 'pv-image';
    img.src = makeBlobUrl(data, mimeOf(title));
    img.alt = title;
    container.appendChild(img);
  }

  function renderPdf(container, data, title) {
    var frame = document.createElement('iframe');
    frame.className = 'pv-frame';
    frame.src = makeBlobUrl(data, 'application/pdf');
    frame.title = title;
    frame.setAttribute('allowfullscreen', '');
    container.appendChild(frame);
  }

  function mimeOf(name) {
    var e = ext(name);
    var map = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
      webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
      txt: 'text/plain;charset=utf-8', md: 'text/plain;charset=utf-8',
      csv: 'text/csv;charset=utf-8', json: 'application/json',
      xml: 'application/xml', html: 'text/html;charset=utf-8',
      pdf: 'application/pdf'
    };
    return map[e] || 'application/octet-stream';
  }

  var TEXT_EXT = { txt: 1, md: 1, csv: 1, json: 1, xml: 1, log: 1, ini: 1, html: 1, htm: 1 };
  var IMG_EXT = { png: 1, jpg: 1, jpeg: 1, gif: 1, webp: 1, bmp: 1, svg: 1 };

  async function renderEntry(container, zip, entry) {
    clearBlobUrls();
    container.innerHTML = '';
    var name = baseName(entry.name);
    var e = ext(name);
    container.appendChild(el('div', 'pv-entry-title', name + ' · ' + fmtSize(entry.usize)));
    try {
      var data = await readEntry(zip, entry);
      if (e === 'pdf') return renderPdf(container, data, name);
      if (IMG_EXT[e]) return renderImage(container, data, name);
      if (TEXT_EXT[e]) return renderText(container, decoder.decode(data), name, e === 'csv');
      if (e === 'docx') return renderDocx(container, await parseDocx(data), name);
      if (e === 'pptx') return renderPptx(container, await parsePptx(data), name);
      if (e === 'xlsx') return renderXlsx(container, await parseXlsx(data), name);
      var action = el('button', 'btn btn-mini pv-extract', '提取并下载此文件');
      action.type = 'button';
      action.addEventListener('click', function () {
        var a = document.createElement('a');
        a.href = makeBlobUrl(data, mimeOf(name));
        a.download = name;
        a.click();
      });
      note(container,
        '此格式暂不支持浏览器内预览（.' + e + '）',
        '可点击上方按钮单独提取该文件或下载原压缩包，再用本地 Office / WPS 打开。',
        action);
    } catch (err) {
      note(container, '预览失败', err && err.message ? err.message : String(err));
    }
  }

  function buildTreeInto(container, entries, onPick) {
    var root = { dirs: {}, files: [] };
    entries.forEach(function (entry) {
      var parts = entry.name.split('/');
      var cur = root;
      for (var i = 0; i < parts.length - 1; i++) {
        if (!cur.dirs[parts[i]]) cur.dirs[parts[i]] = { dirs: {}, files: [] };
        cur = cur.dirs[parts[i]];
      }
      cur.files.push(entry);
    });
    function walk(node, host, depth) {
      Object.keys(node.dirs).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); }).forEach(function (d) {
        var det = el('details', 'pv-dir');
        if (depth < 1) det.open = true;
        det.appendChild(el('summary', '', d));
        var children = el('div', 'pv-dir-children');
        walk(node.dirs[d], children, depth + 1);
        det.appendChild(children);
        host.appendChild(det);
      });
      node.files.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); }).forEach(function (f) {
        var row = el('button', 'pv-file');
        row.type = 'button';
        row.appendChild(el('span', 'pv-file-name', baseName(f.name)));
        row.appendChild(el('span', 'pv-file-meta', (ext(f.name).toUpperCase() || 'FILE') + ' · ' + fmtSize(f.usize)));
        row.addEventListener('click', function () {
          container.querySelectorAll('.pv-file.is-active').forEach(function (n) { n.classList.remove('is-active'); });
          row.classList.add('is-active');
          onPick(f);
        });
        host.appendChild(row);
      });
    }
    walk(root, container, 0);
  }

  async function showZip(container, url, name) {
    container.innerHTML = '';
    var bar = el('div', 'pv-zip-bar');
    var status = el('span', 'pv-zip-status', '正在加载压缩包…');
    bar.appendChild(status);
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'pv-zip-search';
    search.placeholder = '筛选压缩包内文件…';
    bar.appendChild(search);
    container.appendChild(bar);

    var layout = el('div', 'pv-zip-layout');
    var side = el('div', 'pv-zip-side');
    var stage = el('div', 'pv-zip-stage');
    layout.appendChild(side);
    layout.appendChild(stage);
    container.appendChild(layout);

    try {
      var zip = zipCache[url];
      if (!zip) {
        var resp = await fetch(url);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        var total = parseInt(resp.headers.get('Content-Length') || '0', 10);
        var buf;
        if (resp.body && total) {
          var reader = resp.body.getReader();
          var chunks = [];
          var gotten = 0;
          while (true) {
            var step = await reader.read();
            if (step.done) break;
            chunks.push(step.value);
            gotten += step.value.length;
            status.textContent = '正在下载 ' + fmtSize(gotten) + ' / ' + fmtSize(total) + '…';
          }
          var merged = new Uint8Array(gotten);
          var pos = 0;
          chunks.forEach(function (c) { merged.set(c, pos); pos += c.length; });
          buf = merged.buffer;
        } else {
          buf = await resp.arrayBuffer();
        }
        status.textContent = '正在解析目录…';
        zip = await readZip(buf);
        zipCache[url] = zip;
      }
      status.textContent = name + ' · ' + zip.entries.length + ' 个文件 · ' + fmtSize(zip.bytes.length);
      function fillTree(list) {
        side.innerHTML = '';
        if (!list.length) {
          side.appendChild(el('div', 'pv-empty', '没有匹配的文件'));
          return;
        }
        buildTreeInto(side, list, function (entry) { renderEntry(stage, zip, entry); });
      }
      fillTree(zip.entries);
      search.addEventListener('input', function () {
        var q = search.value.trim().toLowerCase();
        fillTree(q ? zip.entries.filter(function (e) { return e.name.toLowerCase().indexOf(q) !== -1; }) : zip.entries);
      });
      note(stage, '选择左侧文件以预览',
        '支持 PPTX（幻灯片文字与图片）、DOCX（正文与表格）、XLSX、PDF、图片与文本；老式 .ppt / .doc 可单独提取下载。');
    } catch (err) {
      status.textContent = '加载失败';
      note(stage, '压缩包加载失败', err && err.message ? err.message : String(err));
    }
  }

  async function renderDirect(container, url, name) {
    var e = ext(name);
    if (e === 'zip') return showZip(container, url, name);
    if (e === 'pdf') {
      var frame = document.createElement('iframe');
      frame.className = 'pv-frame';
      frame.src = url;
      frame.title = name;
      frame.setAttribute('allowfullscreen', '');
      frame.setAttribute('loading', 'eager');
      container.appendChild(frame);
      return;
    }
    if (IMG_EXT[e] || TEXT_EXT[e]) {
      var resp = await fetch(url);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var data = await resp.arrayBuffer();
      if (IMG_EXT[e]) return renderImage(container, data, name);
      return renderText(container, decoder.decode(data), name, e === 'csv');
    }
    if (e === 'docx' || e === 'pptx' || e === 'xlsx') {
      var r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var buf = await r.arrayBuffer();
      if (e === 'docx') return renderDocx(container, await parseDocx(buf), name);
      if (e === 'pptx') return renderPptx(container, await parsePptx(buf), name);
      return renderXlsx(container, await parseXlsx(buf), name);
    }
    note(container,
      '此格式暂不支持浏览器内预览（.' + (e || '未知') + '）',
      '请点击上方「下载原文件」后用本地软件打开。');
  }

  window.SitePreview = {
    render: async function (url, name, container) {
      clearBlobUrls();
      container.innerHTML = '';
      var loading = el('div', 'pv-loading', '正在加载预览…');
      container.appendChild(loading);
      try {
        await renderDirect(container, url, name);
      } catch (err) {
        container.innerHTML = '';
        note(container, '预览失败', err && err.message ? err.message : String(err));
      }
    }
  };
})();
