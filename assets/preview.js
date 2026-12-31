/* 通用资料预览器：ZIP 目录浏览 + PPTX / DOCX / XLSX / PDF / 图片 / 文本内联预览 */
(function () {
  'use strict';

  var decoder = new TextDecoder('utf-8');
  var parser = new DOMParser();
  var active = null;
  var archiveLimit = 64 * 1024 * 1024, entryLimit = 32 * 1024 * 1024;
  function scope() { return { controller: new AbortController(), urls: [], child: null, expanded: 0 }; }
  function check(s) { if (s.controller.signal.aborted) throw new DOMException('已取消', 'AbortError'); }
  function dispose(s) {
    if (!s || s.controller.signal.aborted) return;
    s.controller.abort();
    dispose(s.child); s.child = null;
    s.urls.forEach(function (u) { URL.revokeObjectURL(u); }); s.urls = [];
  }
  function close() { dispose(active); active = null; }
  // Check the actual stream, not just the declared (possibly compressed) length.
  async function readBytes(resp, limit, s, progress) {
    check(s);
    var expected = resp.headers.has('Content-Encoding') ? 0 : Number(resp.headers.get('Content-Length') || 0);
    var msg = '文件超过在线预览上限（' + fmtSize(limit) + '）；请下载原文件。';
    if (expected > limit) { if (resp.body) resp.body.cancel().catch(function () {}); throw new Error(msg); }
    if (!resp.body || !resp.body.getReader) throw new Error('此浏览器不支持限量读取；请下载原文件。');
    var reader = resp.body.getReader(), pieces = [], got = 0;
    var out = expected > 0 && Number.isSafeInteger(expected) ? new Uint8Array(expected) : null;
    function cancel() { reader.cancel().catch(function () {}); }
    s.controller.signal.addEventListener('abort', cancel, { once: true });
    try {
      while (true) {
        var item = await reader.read(); check(s);
        if (item.done) break;
        if (got + item.value.byteLength > limit) { cancel(); throw new Error(msg); }
        if (out && got + item.value.byteLength > out.length) { pieces.push(out.subarray(0, got)); out = null; }
        if (out) out.set(item.value, got); else pieces.push(item.value);
        got += item.value.byteLength;
        if (progress) progress(got, expected);
      }
    } finally { s.controller.signal.removeEventListener('abort', cancel); reader.releaseLock(); }
    if (out) return got === out.length ? out.buffer : out.buffer.slice(0, got);
    out = new Uint8Array(got);
    var pos = 0; pieces.forEach(function (piece) { out.set(piece, pos); pos += piece.byteLength; });
    return out.buffer;
  }
  async function fetchBytes(url, max, s, progress) {
    var resp = await fetch(url, { signal: s.controller.signal });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return readBytes(resp, max, s, progress);
  }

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
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KiB';
    return (n / 1048576).toFixed(2) + ' MiB';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function makeBlobUrl(data, type, s) {
    check(s);
    var url = URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' }));
    s.urls.push(url);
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

  var crcTable = new Uint32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var bit = 0; bit < 8; bit++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  function verifyCRC(bytes, expected) {
    var crc = 0xffffffff;
    for (var n = 0; n < bytes.length; n++) crc = crcTable[(crc ^ bytes[n]) & 255] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== expected) throw new Error('ZIP 条目 CRC32 校验失败，文件可能损坏；请重新下载原压缩包。');
  }

  async function readZip(buffer, owner) {
    check(owner);
    var bytes = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var eocd = -1;
    var min = Math.max(0, bytes.length - 65557);
    for (var i = bytes.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
    var cdSize = dv.getUint32(eocd + 12, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    var declared = dv.getUint16(eocd + 10, true);
    if (dv.getUint16(eocd + 4, true) !== 0 || dv.getUint16(eocd + 6, true) !== 0 ||
        dv.getUint16(eocd + 8, true) !== declared || declared === 65535 || cdOff + cdSize > eocd) {
      throw new Error('ZIP 中央目录不完整，或采用不支持的分卷/ZIP64 格式；请下载原文件。');
    }
    var entries = [], parsed = 0;
    var p = cdOff, end = cdOff + cdSize;
    while (p < end) {
      if (p + 46 > end || dv.getUint32(p, true) !== 0x02014b50 || parsed >= declared)
        throw new Error('ZIP 中央目录损坏，请下载原文件。');
      parsed++;
      var method = dv.getUint16(p + 10, true);
      var crc = dv.getUint32(p + 16, true);
      var csize = dv.getUint32(p + 20, true);
      var usize = dv.getUint32(p + 24, true);
      var nlen = dv.getUint16(p + 28, true);
      var elen = dv.getUint16(p + 30, true);
      var clen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      if (p + 46 + nlen + elen + clen > end) throw new Error('ZIP 中央目录条目不完整，请下载原文件。');
      var name = decoder.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + clen;
      if (name.charAt(name.length - 1) === '/') continue;
      if (entries.length >= 6000 || name.split('/').length > 50) throw new Error('目录过大，请下载原文件。');
      entries.push({ name: name, method: method, csize: csize, usize: usize, crc: crc, localOff: localOff });
    }
    if (parsed !== declared) throw new Error('ZIP 中央目录文件数量不匹配，请下载原文件。');
    return { bytes: bytes, dv: dv, entries: entries, owner: owner };
  }

  async function readEntry(zip, entry, owner) {
    owner = owner || zip.owner; check(owner);
    var budget = Math.min(entryLimit, archiveLimit - owner.expanded);
    if (entry.usize > budget) throw new Error('条目太大，请下载原文件。');
    var off = entry.localOff;
    if (zip.dv.getUint32(off, true) !== 0x04034b50) throw new Error('ZIP 条目损坏');
    var nlen = zip.dv.getUint16(off + 26, true);
    var elen = zip.dv.getUint16(off + 28, true);
    var start = off + 30 + nlen + elen;
    var raw = zip.bytes.subarray(start, start + entry.csize);
    if (entry.method === 0) {
      if (raw.length !== entry.usize) throw new Error('ZIP 条目长度不匹配。');
      verifyCRC(raw, entry.crc);
      owner.expanded += raw.length; return raw;
    }
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持解压此压缩包，请升级到新版 Chrome / Edge / Firefox / Safari');
      }
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([raw]).stream().pipeThrough(ds);
      var bytes = new Uint8Array(await readBytes(new Response(stream), Math.min(budget, entry.usize), owner));
      if (bytes.length !== entry.usize) throw new Error('ZIP 条目长度不匹配。');
      verifyCRC(bytes, entry.crc);
      owner.expanded += bytes.length; return bytes;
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

  /* ---------- OLE2 / CFB 容器（老式 .doc / .ppt） ---------- */

  var decUtf16 = new TextDecoder('utf-16le');
  var decGbk;
  try { decGbk = new TextDecoder('gbk'); } catch (e) { decGbk = new TextDecoder('windows-1252'); }

  function readCfb(data) {
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var sig = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
    for (var i = 0; i < 8; i++) if (bytes[i] !== sig[i]) throw new Error('不是有效的 OLE2 文档');
    var sectorSize = 1 << dv.getUint16(30, true);
    var miniSize = 1 << dv.getUint16(32, true);
    var numFat = dv.getUint32(44, true);
    var firstDir = dv.getUint32(48, true);
    var cutoff = dv.getUint32(56, true);
    var firstMiniFat = dv.getUint32(60, true);
    var numMiniFat = dv.getUint32(64, true);
    var firstDifat = dv.getUint32(68, true);
    var numDifat = dv.getUint32(72, true);
    var secOff = function (s) { return (s + 1) * sectorSize; };
    var difat = [];
    for (var d = 0; d < 109; d++) {
      var v = dv.getUint32(76 + d * 4, true);
      if (v !== 0xFFFFFFFF) difat.push(v);
    }
    var s = firstDifat;
    for (var di = 0; di < numDifat && s < 0xFFFFFFFA; di++) {
      var off = secOff(s);
      var cnt = sectorSize / 4 - 1;
      for (var k = 0; k < cnt; k++) difat.push(dv.getUint32(off + k * 4, true));
      s = dv.getUint32(off + cnt * 4, true);
    }
    var fat = [];
    for (var f = 0; f < Math.min(numFat, difat.length); f++) {
      var fo = secOff(difat[f]);
      for (var fj = 0; fj < sectorSize / 4; fj++) fat.push(dv.getUint32(fo + fj * 4, true));
    }
    function chain(start) {
      var out = [];
      var cur = start;
      for (var n = 0; cur < 0xFFFFFFFA && n < fat.length + 1; n++) {
        out.push(cur);
        cur = fat[cur];
        if (cur === undefined) break;
      }
      return out;
    }
    function readChain(start, size) {
      var secs = chain(start);
      var out = new Uint8Array(secs.length * sectorSize);
      secs.forEach(function (sec, idx) {
        var o = secOff(sec);
        if (o + sectorSize <= bytes.length) out.set(bytes.subarray(o, o + sectorSize), idx * sectorSize);
      });
      return size != null ? out.subarray(0, Math.min(size, out.length)) : out;
    }
    var dirBytes = readChain(firstDir);
    var dirs = [];
    for (var p = 0; p + 128 <= dirBytes.length; p += 128) {
      var nlen = dirBytes[p + 64] | (dirBytes[p + 65] << 8);
      var name = nlen >= 2 ? decUtf16.decode(dirBytes.subarray(p, p + nlen - 2)) : '';
      var type = dirBytes[p + 66];
      var start = dirBytes[p + 116] | (dirBytes[p + 117] << 8) | (dirBytes[p + 118] << 16) | (dirBytes[p + 119] << 24);
      var size = dirBytes[p + 120] | (dirBytes[p + 121] << 8) | (dirBytes[p + 122] << 16) | (dirBytes[p + 123] << 24);
      dirs.push({ name: name, type: type, start: start, size: size });
    }
    var root = dirs.filter(function (x) { return x.type === 5; })[0];
    var miniStream = root ? readChain(root.start, root.size) : new Uint8Array(0);
    var miniFat = [];
    for (var m = 0; m < numMiniFat; m++) {
      var mo = secOff(firstMiniFat + m);
      if (mo + sectorSize > bytes.length) break;
      for (var mj = 0; mj < sectorSize / 4; mj++) miniFat.push(dv.getUint32(mo + mj * 4, true));
    }
    function readMini(start, size) {
      var out = new Uint8Array(size);
      var cur = start;
      for (var pos = 0; pos < size && cur < 0xFFFFFFFA; pos += miniSize) {
        var from = cur * miniSize;
        if (from < miniStream.length) {
          out.set(miniStream.subarray(from, from + Math.min(miniSize, size - pos)), pos);
        }
        cur = miniFat[cur];
        if (cur === undefined) break;
      }
      return out;
    }
    var streams = {};
    dirs.filter(function (x) { return x.type === 2; }).forEach(function (x) {
      streams[x.name] = x.size < cutoff ? readMini(x.start, x.size) : readChain(x.start, x.size);
    });
    return streams;
  }

  function parseLegacyDoc(data) {
    var streams = readCfb(data);
    var wd = streams['WordDocument'];
    if (!wd) throw new Error('DOC 结构不完整（缺少 WordDocument）');
    var dv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
    var table = streams[dv.getUint16(0x0A, true) & 0x0200 ? '1Table' : '0Table'];
    if (!table) throw new Error('DOC 结构不完整（缺少 Table 流）');
    var csw = dv.getUint16(0x20, true);
    var pos = 0x22 + csw * 2;
    var cslw = dv.getUint16(pos, true);
    var fcClx = dv.getUint32(pos + 2 + cslw * 4 + 266, true);
    var lcbClx = dv.getUint32(pos + 2 + cslw * 4 + 270, true);
    var clx = table.subarray(fcClx, fcClx + lcbClx);
    var p = 0;
    while (p + 3 <= clx.length && clx[p] === 0x01) {
      var cb = clx[p + 1] | (clx[p + 2] << 8);
      p += 3 + cb;
    }
    if (clx[p] !== 0x02) throw new Error('DOC 文本索引不可读');
    var lcb = clx[p + 1] | (clx[p + 2] << 8) | (clx[p + 3] << 16) | (clx[p + 4] << 24);
    var plc = clx.subarray(p + 5, p + 5 + lcb);
    var tdv = new DataView(plc.buffer, plc.byteOffset, plc.byteLength);
    var n = Math.floor((lcb - 4) / 12);
    var out = '';
    for (var i = 0; i < n; i++) {
      var cp0 = tdv.getUint32(i * 4, true);
      var cp1 = tdv.getUint32((i + 1) * 4, true);
      var fc = tdv.getUint32(4 * (n + 1) + i * 8 + 2, true);
      var count = cp1 - cp0;
      if (count <= 0) continue;
      if (fc & 0x40000000) {
        var off = (fc & 0x3FFFFFFF) / 2;
        out += decGbk.decode(wd.subarray(off, off + count));
      } else {
        var uoff = fc & 0x3FFFFFFF;
        out += decUtf16.decode(wd.subarray(uoff, uoff + count * 2));
      }
    }
    return out.replace(/\r/g, '\n').replace(/\x07/g, '\t').replace(/\0/g, '');
  }

  function parseLegacyPpt(data) {
    var streams = readCfb(data);
    var pd = streams['PowerPoint Document'];
    if (!pd) throw new Error('PPT 结构不完整（缺少 PowerPoint Document）');
    var dv = new DataView(pd.buffer, pd.byteOffset, pd.byteLength);
    var slides = [];
    var slideNo = 0;
    var dummy = /单击此处编辑母版|第二级|第三级|第四级|第五级|^\s*\*\s*$|^\s*$/;
    function addText(txt, ctx) {
      var clean = txt.replace(/\r/g, '\n').replace(/\x0b/g, '\n').replace(/\0/g, '').trim();
      if (!clean || dummy.test(clean)) return;
      var no = ctx || slideNo || 1;
      var slide = slides.filter(function (x) { return x.no === no; })[0];
      if (!slide) { slide = { no: no, lines: [] }; slides.push(slide); }
      slide.lines.push(clean);
    }
    function walk(start, end, ctx, depth) {
      if (depth > 24) return;
      var p = start;
      while (p + 8 <= end) {
        var vi = dv.getUint16(p, true);
        var inst = vi >> 4;
        var type = dv.getUint16(p + 2, true);
        var len = dv.getUint32(p + 4, true);
        var body = p + 8;
        var next = body + len;
        if (next > end || len === 0) { p += 8; continue; }
        if (type === 0x0FA0) addText(decUtf16.decode(pd.subarray(body, next)), ctx);
        else if (type === 0x0FA8) addText(decGbk.decode(pd.subarray(body, next)), ctx);
        else if (type === 0x03EE) { slideNo++; walk(body, next, slideNo, depth + 1); }
        else if (type === 0x0F00) { walk(body, next, inst || slideNo || 1, depth + 1); }
        else if (type !== 0x0F9F && type !== 0x0FAA && type !== 0x0FA1 && type !== 0x0FA2 && type !== 0x0FA3 && type !== 0x0FA6 && type !== 0x0FAC) {
          var ok = false;
          if (body + 8 <= next) {
            var clen = dv.getUint32(body + 4, true);
            var ctype = dv.getUint16(body + 2, true);
            if (clen > 0 && clen <= next - body - 8 && ctype !== 0) ok = true;
          }
          if (ok) walk(body, next, ctx, depth + 1);
        }
        p = next;
      }
    }
    walk(0, pd.length, null, 0);
    return slides;
  }

  /* ---------- Office Open XML 解析 ---------- */

  function paraText(node) {
    var out = '';
    var ts = node.getElementsByTagName('a:t');
    for (var i = 0; i < ts.length; i++) out += ts[i].textContent || '';
    return out.trim();
  }

  async function parsePptx(data, owner) {
    var zip = await readZip(toArrayBuffer(data), owner);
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
            images.push(makeBlobUrl(imgData, mime, owner));
          }
        }
      }
      out.push({ num: num, paras: paras, images: images });
    }
    return out;
  }

  async function parseDocx(data, owner) {
    var zip = await readZip(toArrayBuffer(data), owner);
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

  // Keep table previews responsive and never silently compress sparse coordinates.
  var tableRows = 500, tableCols = 128, tableCells = 24000, tableSheets = 32;
  var tableTextLimit = 2000000, tableFieldLimit = 20000;
  function xmlElements(node, name) {
    return node.getElementsByTagNameNS('*', name);
  }
  function checkedXml(data) {
    var xml = xmlOf(data);
    if (xmlElements(xml, 'parsererror').length) throw new Error('Office XML 无法读取，请下载原文件。');
    return xml;
  }
  function xlsxString(node) {
    var out = '';
    var ts = xmlElements(node, 't');
    for (var i = 0; i < ts.length; i++) {
      // Phonetic annotations are metadata, not extra characters in a cell.
      if (ts[i].parentNode.localName !== 'rPh') out += ts[i].textContent || '';
    }
    return out;
  }
  function xlsxTarget(target) {
    // Relationship targets are local package paths only; never fetch remote data.
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.indexOf('\\') !== -1) return '';
    var parts = (target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target).split('/');
    var clean = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i] || parts[i] === '.') continue;
      if (parts[i] === '..') {
        if (!clean.length) return '';
        clean.pop();
      } else clean.push(parts[i]);
    }
    return clean.join('/');
  }
  async function xlsxSheetList(zip, byName) {
    var fallback = zip.entries.filter(function (e) {
      return /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name);
    }).sort(function (a, b) {
      return Number(/sheet(\d+)\.xml$/.exec(a.name)[1]) - Number(/sheet(\d+)\.xml$/.exec(b.name)[1]);
    }).map(function (e) { return { name: baseName(e.name) + '（内部文件名）', entry: e }; });
    if (!byName['xl/workbook.xml'] || !byName['xl/_rels/workbook.xml.rels']) {
      return { sheets: fallback, warning: '缺少工作簿目录，以下内部文件名和顺序可能不同于原工作簿。' };
    }
    var book = checkedXml(await readEntry(zip, byName['xl/workbook.xml']));
    var rels = checkedXml(await readEntry(zip, byName['xl/_rels/workbook.xml.rels']));
    var map = Object.create(null);
    var refs = xmlElements(rels, 'Relationship');
    for (var i = 0; i < refs.length; i++) {
      if (/\/worksheet$/.test(refs[i].getAttribute('Type') || '') && refs[i].getAttribute('TargetMode') !== 'External') {
        map[refs[i].getAttribute('Id')] = xlsxTarget(refs[i].getAttribute('Target'));
      }
    }
    var sheets = [], skipped = 0;
    var names = xmlElements(book, 'sheet');
    for (var j = 0; j < names.length; j++) {
      var rid = names[j].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
        names[j].getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships', 'id');
      var entry = byName[map[rid]];
      if (entry) {
        var sheetName = names[j].getAttribute('name') || baseName(entry.name) + '（内部文件名）';
        sheets.push({ name: sheetName, entry: entry });
      } else skipped++;
    }
    return { sheets: sheets, warning: skipped ? '有 ' + skipped + ' 个工作表无法识别或不是普通工作表，需下载原工作簿查看。' : '' };
  }
  function columnNumber(ref) {
    var m = /^([A-Z]{1,3})[1-9]\d*$/i.exec(ref || '');
    if (!m) return null;
    var n = 0, str = m[1].toUpperCase();
    for (var i = 0; i < str.length; i++) n = n * 26 + str.charCodeAt(i) - 64;
    return n - 1;
  }
  function columnName(n) {
    var s = '';
    for (n += 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
    return s;
  }
  async function parseXlsx(data, owner) {
    var zip = await readZip(toArrayBuffer(data), owner);
    var byName = Object.create(null);
    zip.entries.forEach(function (e) { byName[e.name] = e; });
    var shared = [];
    if (byName['xl/sharedStrings.xml']) {
      var sx = checkedXml(await readEntry(zip, byName['xl/sharedStrings.xml']));
      shared = xmlElements(sx, 'si');
    }
    var book = await xlsxSheetList(zip, byName);
    var out = [], remaining = tableCells, textRemaining = tableTextLimit, limited = book.sheets.length > tableSheets;
    for (var s = 0; s < Math.min(tableSheets, book.sheets.length); s++) {
      check(owner);
      if (remaining <= 0 || textRemaining <= 0) { limited = true; break; }
      var xml = checkedXml(await readEntry(zip, book.sheets[s].entry));
      var rows = [], columns = 0, rs = xmlElements(xml, 'row'), nextRow = 0;
      for (var r = 0; r < rs.length; r++) {
        var rowRef = rs[r].getAttribute('r');
        var rn = rowRef === null ? nextRow : Number(rowRef) - 1;
        if (!Number.isSafeInteger(rn) || rn < nextRow) throw new Error('工作表行号无效，请下载原文件。');
        nextRow = rn + 1;
        if (rn >= tableRows || remaining <= 0 || textRemaining <= 0) { limited = true; break; }
        while (rows.length <= rn) rows.push([]);
        var cells = rows[rn], cs = xmlElements(rs[r], 'c'), nextCol = 0;
        for (var c = 0; c < cs.length; c++) {
          var ref = cs[c].getAttribute('r');
          var cn = ref === null ? nextCol : columnNumber(ref);
          if (cn === null || cn < nextCol) throw new Error('工作表列号无效，请下载原文件。');
          nextCol = cn + 1;
          if (cn >= tableCols || cn + 1 > remaining + cells.length || textRemaining <= 0) { limited = true; break; }
          while (cells.length <= cn) { cells.push(''); remaining--; }
          var cell = cs[c], type = cell.getAttribute('t');
          var v = xmlElements(cell, 'v'), val = v.length ? v[0].textContent || '' : '';
          if (type === 'inlineStr') val = xlsxString(cell);
          else if (type === 's') {
            var idx = /^\d+$/.test(val) ? Number(val) : -1;
            if (!Number.isSafeInteger(idx) || idx < 0 || idx >= shared.length) throw new Error('工作表引用的共享文本缺失，请下载原文件。');
            val = xlsxString(shared[idx]);
          } else if (type === 'b') val = val === '1' ? 'TRUE' : (val === '0' ? 'FALSE' : val);
          if (val === '') {
            var formula = xmlElements(cell, 'f');
            if (formula.length && formula[0].textContent) val = '=' + formula[0].textContent + '（未计算）';
          }
          var take = Math.min(tableFieldLimit, textRemaining);
          if (val.length > take) { val = val.slice(0, take) + '…（截断）'; limited = true; }
          textRemaining -= Math.min(val.length, take);
          cells[cn] = val;
          columns = Math.max(columns, cn + 1);
        }
      }
      out.push({ name: book.sheets[s].name, rows: rows, columns: columns });
    }
    return { sheets: out, total: book.sheets.length, warning: book.warning, limited: limited };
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

  function renderXlsx(container, book, title) {
    container.appendChild(el('div', 'pv-subhead', title + ' · 普通工作表 ' + book.sheets.length + ' / ' + book.total));
    note(container, '表格为基础数据预览', '保留工作表名称、行列位置和文本；不重新计算公式，不还原日期、金额等显示格式及图片、图表、批注。以原文件为准。');
    if (book.warning) note(container, '部分内容未显示', book.warning);
    if (book.limited) note(container, '预览已截断', '最多显示 32 个工作表、每表前 500 行和 128 列、合计 24000 个单元格，另有限制文本长度。请下载原文件。');
    book.sheets.forEach(function (sh) {
      container.appendChild(el('h4', 'pv-sheet-name', sh.name));
      var tbl = document.createElement('table');
      tbl.className = 'pv-table';
      var thead = document.createElement('thead'), headers = document.createElement('tr');
      headers.appendChild(el('th', '', '行'));
      for (var c = 0; c < sh.columns; c++) {
        var th = el('th', '', columnName(c));
        th.scope = 'col'; headers.appendChild(th);
      }
      thead.appendChild(headers); tbl.appendChild(thead);
      var tbody = document.createElement('tbody');
      sh.rows.forEach(function (row, i) {
        var tr = document.createElement('tr');
        var head = el('th', '', String(i + 1)); head.scope = 'row'; tr.appendChild(head);
        row.forEach(function (cell) { tr.appendChild(el('td', '', cell)); });
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody); container.appendChild(tbl);
    });
  }

  function renderLegacyDoc(container, text, title, inZip) {
    container.appendChild(el('div', 'pv-subhead', title + ' · Word 文档（文字提取）'));
    if (!text.trim()) {
      note(container, '未能提取到文字', '该文档可能以图片形式保存内容，请点击上方「' + (inZip ? '提取并下载此文件' : '下载原文件') + '」后用本地 Office / WPS 打开。');
      return;
    }
    var doc = el('div', 'pv-document');
    text.slice(0, 300000).split(/\n+/).forEach(function (line) {
      if (line.trim()) doc.appendChild(el('p', '', line));
    });
    container.appendChild(doc);
  }

  function renderLegacyPpt(container, slides, title, inZip) {
    container.appendChild(el('div', 'pv-subhead', title + ' · 幻灯片（文字提取，共 ' + slides.length + ' 页）'));
    if (!slides.length) {
      note(container, '未能提取到文字', '该 PPT 的幻灯片内容以图形/图片形式保存，请点击上方「' + (inZip ? '提取并下载此文件' : '下载原文件') + '」后用本地 Office / WPS 打开。');
      return;
    }
    var wrap = el('div', 'pv-slides');
    slides.forEach(function (s) {
      var card = el('div', 'pv-slide');
      card.appendChild(el('div', 'pv-slide-no', '第 ' + s.no + ' 页'));
      var body = el('div', 'pv-slide-body');
      s.lines.forEach(function (t) { body.appendChild(el('p', '', t)); });
      card.appendChild(body);
      wrap.appendChild(card);
    });
    container.appendChild(wrap);
  }

  function csvSeparator(text) {
    // Standard comma-separated CSV is preferred. Retain TSV / semicolon support
    // if the first logical record contains those separators but no commas.
    var quoted = false, commas = 0, tabs = 0, semis = 0;
    for (var i = 0; i < Math.min(text.length, tableTextLimit); i++) {
      var ch = text.charAt(i);
      if (ch === '"') {
        if (quoted && text.charAt(i + 1) === '"') i++;
        else quoted = !quoted;
      } else if (!quoted) {
        if (ch === '\r' || ch === '\n') break;
        if (ch === ',') commas++;
        else if (ch === '\t') tabs++;
        else if (ch === ';') semis++;
      }
    }
    return commas ? ',' : (tabs ? '\t' : (semis ? ';' : ','));
  }
  function parseCsv(text) {
    if (text.charAt(0) === '\uFEFF') text = text.slice(1);
    var sep = csvSeparator(text), rows = [], row = [], total = 0, limited = false;
    var field = '', quoted = false, closedQuote = false, fieldCut = false, pending = false;
    function addChar(ch) {
      if (field.length < tableFieldLimit) field += ch;
      else { fieldCut = true; limited = true; }
    }
    function addField() {
      if (row.length < tableCols) row.push(field + (fieldCut ? '…（截断）' : ''));
      else limited = true;
      field = ''; quoted = false; closedQuote = false; fieldCut = false;
    }
    function addRow() {
      addField();
      if (rows.length >= tableRows || total + row.length > tableCells) { limited = true; return false; }
      rows.push(row); total += row.length; row = []; pending = false; return true;
    }
    var cap = Math.min(text.length, tableTextLimit), complete = true;
    for (var i = 0; i < cap; i++) {
      var ch = text.charAt(i); pending = true;
      if (quoted) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { i++; addChar('"'); }
          else { quoted = false; closedQuote = true; }
        } else addChar(ch);
      } else if (ch === sep) addField();
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text.charAt(i + 1) === '\n') i++;
        if (!addRow()) { complete = false; break; }
        if ((rows.length >= tableRows || total >= tableCells) && i + 1 < text.length) {
          limited = true; complete = false; break;
        }
      } else if (ch === '"' && !field.length && !closedQuote && !fieldCut) quoted = true;
      else if (closedQuote || ch === '"') throw new Error('CSV 引号格式不完整，请下载原文件。');
      else addChar(ch);
    }
    if (complete && cap === text.length) {
      if (quoted) throw new Error('CSV 引号格式不完整，请下载原文件。');
      if (pending) addRow();
    } else if (cap < text.length) limited = true;
    return { rows: rows, limited: limited };
  }
  // This fallback is only for user-visible plain text. ZIP filenames,
  // OOXML internals and other binary formats retain their own parsers.
  function decodeTextFile(data) {
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    var encoding = '';
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'UTF-8';
    else if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'UTF-16LE';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'UTF-16BE';
    var text, assumed = false;
    function decode(label) { return new TextDecoder(label, { fatal: true }).decode(bytes); }
    if (encoding) {
      try { text = decode(encoding); }
      catch (err) { throw new Error('文本的 ' + encoding + ' 编码标记与数据不符，无法可靠解码；请下载原文件。'); }
    } else {
      try { text = decode('UTF-8'); }
      catch (err) {
        try { text = decode('GB18030'); assumed = true; }
        catch (err2) { throw new Error('无法识别文本编码（UTF-8、带标记的 UTF-16、GB18030 均未能可靠解码），请下载原文件。'); }
      }
    }
    // NULs and uncommon C0 controls strongly suggest binary data or an
    // unsupported encoding, e.g. UTF-16 without a byte-order mark.
    if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(text))
      throw new Error('文本含不适合直接显示的控制字符，可能为其他编码或二进制数据；请下载原文件。');
    return { text: text, assumed: assumed };
  }
  function renderDecodedText(container, data, name, isCsv) {
    var decoded = decodeTextFile(data);
    if (decoded.assumed) note(container, '编码提示', '文件不是有效 UTF-8；以下按 GB18030（兼容 GBK）尝试解码，编码未经确认。如显示异常，请下载原文件并在本地选择编码。');
    return renderText(container, decoded.text, name, isCsv);
  }

  function renderText(container, text, title, isCsv) {
    container.appendChild(el('div', 'pv-subhead', title));
    if (isCsv) {
      var csv = parseCsv(text);
      if (csv.limited) note(container, '预览已截断', '仅显示前部有限行列和文本内容，请下载原文件查看完整表格。');
      var tbl = document.createElement('table');
      tbl.className = 'pv-table';
      csv.rows.forEach(function (row, idx) {
        var tr = document.createElement('tr');
        row.forEach(function (cell) {
          var td = el(idx === 0 ? 'th' : 'td', '', cell);
          td.style.whiteSpace = 'pre-wrap';
          tr.appendChild(td);
        });
        tbl.appendChild(tr);
      });
      container.appendChild(tbl);
    } else {
      if (text.length > 400000) note(container, '预览已截断', '只显示前 40 万个字符，请下载原文件查看全文。');
      container.appendChild(el('pre', 'pv-text', text.slice(0, 400000)));
    }
  }

  function renderImage(container, data, title, owner) {
    container.appendChild(el('div', 'pv-subhead', title));
    var img = document.createElement('img');
    img.className = 'pv-image';
    img.src = makeBlobUrl(data, mimeOf(title), owner);
    img.alt = title;
    container.appendChild(img);
  }

  function renderPdf(container, data, title, owner) {
    var frame = document.createElement('iframe');
    frame.className = 'pv-frame';
    frame.src = makeBlobUrl(data, 'application/pdf', owner);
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

  async function renderEntry(stage, zip, entry) {
    dispose(zip.owner.child);
    var owner = zip.owner.child = scope();
    var container = el('div', 'pv-entry');
    stage.replaceChildren(container);
    var name = baseName(entry.name);
    var e = ext(name);
    container.appendChild(el('div', 'pv-entry-title', name + ' · ' + fmtSize(entry.usize)));
    var action = el('button', 'btn btn-mini pv-extract', '提取并下载此文件');
    action.type = 'button';
    action.disabled = true;
    container.appendChild(action);
    var preview = el('div', 'pv-entry-content');
    container.appendChild(preview);
    var data, downloadUrl;
    action.addEventListener('click', function () {
      if (!data || owner.controller.signal.aborted) return;
      try {
        // Reuse one URL per selected entry; disposing that entry revokes it.
        if (!downloadUrl) downloadUrl = makeBlobUrl(data, 'application/octet-stream', owner);
        var a = document.createElement('a');
        a.href = downloadUrl;
        a.download = name;
        container.appendChild(a);
        a.click();
        a.remove();
      } catch (err) {
        note(preview, '下载失败', err && err.message ? err.message : String(err));
      }
    });
    try {
      data = await readEntry(zip, entry, owner); check(owner);
      action.disabled = false;
      if (e === 'pdf') return renderPdf(preview, data, name, owner);
      if (IMG_EXT[e]) return renderImage(preview, data, name, owner);
      if (TEXT_EXT[e]) return renderDecodedText(preview, data, name, e === 'csv');
      if (e === 'docx') return renderDocx(preview, await parseDocx(data, owner), name);
      if (e === 'pptx') return renderPptx(preview, await parsePptx(data, owner), name);
      if (e === 'xlsx') return renderXlsx(preview, await parseXlsx(data, owner), name);
      if (e === 'doc') return renderLegacyDoc(preview, parseLegacyDoc(data), name, true);
      if (e === 'ppt') return renderLegacyPpt(preview, parseLegacyPpt(data), name, true);
      note(preview, '此格式暂不支持浏览器内预览（.' + e + '）',
        '可点击上方「提取并下载此文件」单独下载，也可下载原压缩包。');
    } catch (err) {
      if (owner.controller.signal.aborted) return;
      preview.replaceChildren();
      note(preview, data ? '预览失败' : '无法提取此文件',
        (err && err.message ? err.message : String(err)) +
        (data ? ' 可点击上方「提取并下载此文件」查看原件。' : ' 请下载原压缩包后提取。'));
    }
  }

  function buildTreeInto(container, entries, onPick, expandMatches) {
    var root = { dirs: Object.create(null), files: [] };
    entries.forEach(function (entry) {
      var parts = entry.name.split('/');
      var cur = root;
      for (var i = 0; i < parts.length - 1; i++) {
        if (!cur.dirs[parts[i]]) cur.dirs[parts[i]] = { dirs: Object.create(null), files: [] };
        cur = cur.dirs[parts[i]];
      }
      cur.files.push(entry);
    });
    function walk(node, host, depth) {
      Object.keys(node.dirs).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); }).forEach(function (d) {
        var det = el('details', 'pv-dir');
        if (expandMatches || depth < 1) det.open = true;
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

  async function showZip(container, url, name, owner) {
    container.innerHTML = '';
    var bar = el('div', 'pv-zip-bar');
    var status = el('span', 'pv-zip-status', 'ZIP 文件预览');
    bar.appendChild(status);
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'pv-zip-search';
    search.placeholder = '筛选压缩包内文件…';
    search.setAttribute('aria-label', '筛选压缩包内文件');
    search.disabled = true;
    bar.appendChild(search);
    container.appendChild(bar);

    var layout = el('div', 'pv-zip-layout');
    var side = el('div', 'pv-zip-side');
    var stage = el('div', 'pv-zip-stage');
    layout.appendChild(side);
    layout.appendChild(stage);
    container.appendChild(layout);

    var start = el('button', 'btn btn-mini', '加载压缩包目录');
    start.type = 'button';
    note(stage, '尚未下载压缩包', '预览需先读取整个压缩包；使用移动流量时请留意文件大小。关闭预览即可取消。', start);
    start.addEventListener('click', async function () {
    stage.replaceChildren();
    try {
      status.textContent = '正在加载压缩包…';
      var buf = await fetchBytes(url, archiveLimit, owner, function (n, total) {
        status.textContent = '正在下载 ' + fmtSize(n) + (total ? ' / ' + fmtSize(total) : '') + '…';
      });
      var zip = await readZip(buf, owner); check(owner);
      search.disabled = false;
      status.textContent = name + ' · ' + zip.entries.length + ' 个文件 · ' + fmtSize(zip.bytes.length);
      function fillTree(list, expandMatches) {
        side.innerHTML = '';
        if (!list.length) {
          side.appendChild(el('div', 'pv-empty', '没有匹配的文件'));
          return;
        }
        buildTreeInto(side, list, function (entry) { renderEntry(stage, zip, entry); }, expandMatches);
      }
      fillTree(zip.entries);
      search.addEventListener('input', function () {
        var q = search.value.trim().toLowerCase();
        fillTree(q ? zip.entries.filter(function (e) { return e.name.toLowerCase().indexOf(q) !== -1; }) : zip.entries, !!q);
      });
      note(stage, '选择左侧文件以预览',
        '支持 PPTX、DOCX、XLSX、老式 .ppt / .doc（文字提取）、PDF、图片与文本；任何成功提取的条目均可单独下载。');
    } catch (err) {
      if (owner.controller.signal.aborted) return;
      status.textContent = '加载失败';
      note(stage, '压缩包加载失败', err && err.message ? err.message : String(err));
    }
    }, { once: true });
  }

  async function renderDirect(container, url, name, owner) {
    var e = ext(name);
    if (e === 'zip') return showZip(container, url, name, owner);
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
      var data = await fetchBytes(url, entryLimit, owner); check(owner);
      if (IMG_EXT[e]) return renderImage(container, data, name, owner);
      return renderDecodedText(container, data, name, e === 'csv');
    }
    if (e === 'docx' || e === 'pptx' || e === 'xlsx' || e === 'doc' || e === 'ppt') {
      var buf = await fetchBytes(url, entryLimit, owner); check(owner);
      if (e === 'docx') return renderDocx(container, await parseDocx(buf, owner), name);
      if (e === 'pptx') return renderPptx(container, await parsePptx(buf, owner), name);
      if (e === 'xlsx') return renderXlsx(container, await parseXlsx(buf, owner), name);
      if (e === 'doc') return renderLegacyDoc(container, parseLegacyDoc(buf), name);
      return renderLegacyPpt(container, parseLegacyPpt(buf), name);
    }
    note(container,
      '此格式暂不支持浏览器内预览（.' + (e || '未知') + '）',
      '请点击上方「下载原文件」后用本地软件打开。');
  }

  window.SitePreview = {
    close: close,
    render: async function (url, name, host) {
      close(); var owner = active = scope();
      var container = el('div', 'pv-view');
      host.replaceChildren(container);
      var loading = el('div', 'pv-loading', '正在加载预览…');
      container.appendChild(loading);
      try {
        await renderDirect(container, url, name, owner);
        check(owner);
        if (loading.parentNode) loading.parentNode.removeChild(loading);
      } catch (err) {
        if (owner.controller.signal.aborted) return;
        container.innerHTML = '';
        note(container, '预览失败', err && err.message ? err.message : String(err));
      }
    }
  };
})();
