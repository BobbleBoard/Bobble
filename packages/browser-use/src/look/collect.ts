/**
 * WHAT `look` MEASURES, run inside the page.
 *
 * Spark-X2.6 4B has no vision, and the user (2026-11-17) wants the tuned model to
 * "steadily improve by iteration … always doing something that has measurable
 * use". A blind model can only iterate on what it is told in words, so this turns
 * a rendered page or SVG into facts: its size, what is on it, and every problem a
 * person would see at a glance — text that overflows or is too small, things on
 * top of each other, colours that cannot be read, empty or crowded stretches,
 * broken pictures and links, controls too small to hit.
 *
 * Plain JavaScript in a string, not a TypeScript function: it runs in whatever
 * browser the backend has (the app's own browser on the Mac, Chromium through
 * Playwright on the training box), and it must not depend on a compiler's
 * output. It returns JSON; ./report.ts turns that into the words the model reads.
 */

export const COLLECT_LOOK = String.raw`(function () {
  var doc = document;
  var win = window;
  var isSvg = doc.documentElement && doc.documentElement.namespaceURI === 'http://www.w3.org/2000/svg' && doc.documentElement.localName === 'svg';
  function txt(s, n) { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function rgba(c) {
    var m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function hex(c) { if (!c) return null; function h(v) { var s = Math.round(v).toString(16); return s.length < 2 ? '0' + s : s; } return '#' + h(c.r) + h(c.g) + h(c.b); }
  function lum(c) { function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); } return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); }
  function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

  // A drawing (or XHTML) that does not parse: the browser shows its own error page,
  // which read as "a page, 0 wide, nothing readable" (MEASURED 2026-11-22). Say why.
  var perr = doc.getElementsByTagName('parsererror')[0];
  if (perr) {
    return JSON.stringify({ kind: 'parse-error', message: txt(perr.textContent, 400) });
  }

  if (isSvg) {
    var svg = doc.documentElement;
    var vb = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal : null;
    var box = null;
    try { var b = svg.getBBox(); box = { x: b.x, y: b.y, w: b.width, h: b.height }; } catch (e) {}
    var all = Array.prototype.slice.call(svg.querySelectorAll('*'));
    var counts = {};
    var shapes = [];
    var fills = {};
    var outside = [];
    var thin = [];
    var shapeTags = { path: 1, rect: 1, circle: 1, ellipse: 1, polygon: 1, polyline: 1, line: 1, text: 1, use: 1, image: 1 };
    var view = vb ? { x: vb.x, y: vb.y, w: vb.width, h: vb.height } : box;
    var scale = view && svg.getBoundingClientRect().width ? svg.getBoundingClientRect().width / view.w : 1;
    all.forEach(function (el) {
      var t = el.localName;
      counts[t] = (counts[t] || 0) + 1;
      if (!shapeTags[t]) return;
      var bb = null;
      try { var q = el.getBBox(); bb = { x: q.x, y: q.y, w: q.width, h: q.height }; } catch (e) {}
      var cs = win.getComputedStyle(el);
      var area = bb ? bb.w * bb.h : 0;
      var fill = cs.fill && cs.fill !== 'none' ? (cs.fill.indexOf('url(') === 0 ? 'gradient/pattern' : hex(rgba(cs.fill)) || cs.fill) : null;
      if (fill) fills[fill] = (fills[fill] || 0) + area;
      shapes.push({ tag: t, id: el.id || '', area: Math.round(area), fill: fill, stroke: cs.stroke !== 'none' ? hex(rgba(cs.stroke)) : null });
      if (bb && view && (bb.x < view.x - 0.5 || bb.y < view.y - 0.5 || bb.x + bb.w > view.x + view.w + 0.5 || bb.y + bb.h > view.y + view.h + 0.5)) outside.push(t + (el.id ? '#' + el.id : ''));
      var sw = parseFloat(cs.strokeWidth || '0');
      if (cs.stroke && cs.stroke !== 'none' && sw > 0 && sw * scale < 0.6) thin.push(t + (el.id ? '#' + el.id : ''));
    });
    shapes.sort(function (a, b) { return b.area - a.area; });
    var totalFill = Object.keys(fills).reduce(function (s, k) { return s + fills[k]; }, 0) || 1;
    var colours = Object.keys(fills).map(function (k) { return { c: k, share: fills[k] / totalFill }; }).sort(function (a, b) { return b.share - a.share; });
    var anims = [];
    var smil = Array.prototype.slice.call(svg.querySelectorAll('animate, animateTransform, animateMotion, set'));
    smil.forEach(function (a) {
      var tgt = a.targetElement || a.parentElement;
      anims.push({ kind: a.localName, attr: a.getAttribute('attributeName') || a.getAttribute('type') || '', target: tgt ? (tgt.localName + (tgt.id ? '#' + tgt.id : '')) : '', dur: a.getAttribute('dur') || '', repeat: a.getAttribute('repeatCount') || '' });
    });
    var cssAnims = [];
    try { (doc.getAnimations ? doc.getAnimations() : []).forEach(function (an) { var t = an.effect && an.effect.target; var timing = an.effect && an.effect.getTiming ? an.effect.getTiming() : {}; cssAnims.push({ name: an.animationName || an.id || 'animation', target: t ? (t.localName + (t.id ? '#' + t.id : '')) : '', dur: timing.duration, iterations: timing.iterations }); }); } catch (e) {}
    // Motion: where the animated things are at a few moments.
    var motion = [];
    if (smil.length && svg.pauseAnimations && svg.setCurrentTime) {
      var targets = [];
      smil.forEach(function (a) { var t = a.targetElement || a.parentElement; if (t && targets.indexOf(t) < 0 && targets.length < 8) targets.push(t); });
      var maxDur = 0;
      smil.forEach(function (a) { var d = parseFloat(a.getAttribute('dur') || '0'); if (d > maxDur) maxDur = d; });
      if (maxDur > 0) {
        svg.pauseAnimations();
        targets.forEach(function (t) {
          var pts = [];
          [0, 0.25, 0.5, 0.75].forEach(function (f) {
            svg.setCurrentTime(maxDur * f);
            var r = t.getBoundingClientRect();
            var o = parseFloat(win.getComputedStyle(t).opacity);
            pts.push({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), o: Math.round(o * 100) / 100 });
          });
          motion.push({ target: t.localName + (t.id ? '#' + t.id : ''), at: pts });
        });
        svg.setCurrentTime(0);
      }
    }
    return JSON.stringify({ kind: 'svg', viewBox: view, drawn: box, rendered: (function () { var r = svg.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(), counts: counts, shapes: shapes.slice(0, 12), shapeCount: shapes.length, colours: colours.slice(0, 8), colourCount: colours.length, outside: outside.slice(0, 10), thin: thin.slice(0, 10), gradients: svg.querySelectorAll('linearGradient, radialGradient').length, filters: svg.querySelectorAll('filter').length, clips: svg.querySelectorAll('clipPath, mask').length, texts: Array.prototype.slice.call(svg.querySelectorAll('text')).map(function (t) { return txt(t.textContent, 40); }).slice(0, 10), smil: anims.slice(0, 12), smilCount: anims.length, css: cssAnims.slice(0, 12), motion: motion });
  }

  // ---- an HTML page ----
  var vw = win.innerWidth, vh = win.innerHeight;
  var body = doc.body || doc.documentElement;
  function visible(el) {
    var cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function label(el) {
    var s = el.localName;
    // A block named while blocking out (data-part="hero") is called by that name.
    var part = el.getAttribute && el.getAttribute('data-part');
    if (part) return s + '[' + part + ']';
    if (el.id) s += '#' + el.id;
    else if (el.classList && el.classList.length) s += '.' + Array.prototype.slice.call(el.classList, 0, 2).join('.');
    return s;
  }
  function absRect(el) { var r = el.getBoundingClientRect(); return { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height }; }
  function bgOf(el) {
    var e = el;
    while (e && e.nodeType === 1) {
      var cs = win.getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { unknown: true };
      var c = rgba(cs.backgroundColor);
      if (c && c.a > 0.5) return c;
      e = e.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  /** Whether el or an ancestor is running an animation (a ticker, a carousel's track). */
  function moving(el) {
    for (var a = el; a && a !== body; a = a.parentElement) {
      var acs = win.getComputedStyle(a);
      if (acs.animationName && acs.animationName !== 'none') return true;
      if (a.getAnimations && a.getAnimations().length > 0) return true;
    }
    return false;
  }
  var all = Array.prototype.slice.call(body.querySelectorAll('*'));
  var texts = [];
  all.forEach(function (el) {
    if (/^(script|style|noscript|template|svg|path)$/.test(el.localName)) return;
    var own = '';
    for (var i = 0; i < el.childNodes.length; i++) { var n = el.childNodes[i]; if (n.nodeType === 3) own += n.textContent; }
    own = own.replace(/\s+/g, ' ').trim();
    if (own.length < 2 || !visible(el)) return;
    texts.push(el);
  });
  var small = [], clipped = [], lowContrast = [], sizes = {}, fonts = {}, fgSeen = {};
  texts.forEach(function (el) {
    var cs = win.getComputedStyle(el);
    var fs = parseFloat(cs.fontSize);
    sizes[Math.round(fs)] = (sizes[Math.round(fs)] || 0) + 1;
    var fam = (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
    fonts[fam] = (fonts[fam] || 0) + 1;
    var content = txt(el.textContent, 50);
    if (fs < 12) small.push({ text: content, px: Math.round(fs * 10) / 10 });
    // A screen-reader-only label (the 1 px clipped box) is hidden from sight on purpose.
    var srOnly = el.offsetWidth <= 2 || el.offsetHeight <= 2;
    if (!srOnly && ((el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX + cs.overflow)) || (el.scrollHeight > el.clientHeight + 1 && /hidden|clip/.test(cs.overflowY + cs.overflow)) || (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1))) clipped.push({ el: label(el), text: content });
    var r = el.getBoundingClientRect();
    // A ticker's items run past the edge on purpose: they are moving through it. Text
    // inside an element that is animating is not "cut off" (MEASURED 2026-11-21: a
    // marquee strip reported as eight cut-off texts, at 1280 px and at 439).
    if (r.right > vw + 2 && !moving(el)) clipped.push({ el: label(el), text: content, offRight: Math.round(r.right - vw) });
    var fg = rgba(cs.color);
    if (fg) fgSeen[hex(fg)] = (fgSeen[hex(fg)] || 0) + content.length;
    var bg = bgOf(el);
    if (fg && !bg.unknown) {
      var cr = ratio(fg, bg);
      var large = fs >= 24 || (fs >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
      if (cr < (large ? 3 : 4.5)) lowContrast.push({ text: content, ratio: Math.round(cr * 100) / 100, fg: hex(fg), bg: hex(bg), need: large ? 3 : 4.5 });
    }
  });
  // Text on top of other text.
  var overlaps = [];
  var boxes = texts.slice(0, 400).map(function (el) { return { el: el, r: absRect(el) }; });
  for (var i = 0; i < boxes.length && overlaps.length < 10; i++) {
    for (var j = i + 1; j < boxes.length && overlaps.length < 10; j++) {
      var a = boxes[i], b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      var ix = Math.min(a.r.x + a.r.w, b.r.x + b.r.w) - Math.max(a.r.x, b.r.x);
      var iy = Math.min(a.r.y + a.r.h, b.r.y + b.r.h) - Math.max(a.r.y, b.r.y);
      if (ix <= 2 || iy <= 2) continue;
      var smaller = Math.min(a.r.w * a.r.h, b.r.w * b.r.h) || 1;
      if ((ix * iy) / smaller > 0.2) overlaps.push({ a: txt(a.el.textContent, 30), b: txt(b.el.textContent, 30), share: Math.round((ix * iy) / smaller * 100) });
    }
  }
  // The page's blocks, top to bottom.
  var blocks = [];
  // The body's own blocks, with a <main> (or one wrapper) opened up in place.
  var tops = [];
  Array.prototype.slice.call(body.children).forEach(function (el) {
    if (el.localName === 'main' || (body.children.length <= 2 && el.children.length > 2 && /^(div)$/.test(el.localName))) Array.prototype.slice.call(el.children).forEach(function (c) { tops.push(c); });
    else tops.push(el);
  });
  tops.forEach(function (el) {
    if (!visible(el)) return;
    var r = absRect(el);
    if (r.h < 24) return;
    var bg = bgOf(el);
    blocks.push({ el: label(el), y: Math.round(r.y), h: Math.round(r.h), bg: bg.unknown ? 'image/gradient' : hex(bg), heading: txt((el.querySelector('h1,h2,h3') || {}).textContent, 60), text: txt(el.textContent, 70) });
  });
  if (blocks.length === 1) {
    // One wrapper: describe its children instead.
    var only = body.querySelector(blocks[0].el.split(/[#.]/)[0]);
    if (only && only.children.length > 1) {
      blocks = [];
      Array.prototype.slice.call(only.children).forEach(function (el) { if (!visible(el)) return; var r = absRect(el); if (r.h < 24) return; var bg = bgOf(el); blocks.push({ el: label(el), y: Math.round(r.y), h: Math.round(r.h), bg: bg.unknown ? 'image/gradient' : hex(bg), heading: txt((el.querySelector('h1,h2,h3') || {}).textContent, 60), text: txt(el.textContent, 70) }); });
    }
  }
  // Empty stretches: page heights no visible content covers.
  var pageH = Math.max(doc.documentElement.scrollHeight, body.scrollHeight);
  var cover = new Array(Math.ceil(pageH / 10) + 1).fill(0);
  all.forEach(function (el) {
    if (el.children.length > 0 && !/^(img|svg|canvas|video|button|input|textarea|select)$/.test(el.localName)) {
      var own = 0; for (var k = 0; k < el.childNodes.length; k++) if (el.childNodes[k].nodeType === 3 && el.childNodes[k].textContent.trim()) own = 1;
      if (!own) return;
    }
    if (!visible(el)) return;
    var r = absRect(el);
    for (var y = Math.floor(r.y / 10); y < Math.ceil((r.y + r.h) / 10) && y < cover.length; y++) cover[y] = 1;
  });
  var gaps = [], run = 0;
  for (var y2 = 0; y2 < cover.length; y2++) { if (!cover[y2]) run++; else { if (run * 10 > vh * 0.35) gaps.push({ from: (y2 - run) * 10, to: y2 * 10 }); run = 0; } }
  var headings = Array.prototype.slice.call(doc.querySelectorAll('h1,h2,h3,h4')).filter(visible).slice(0, 20).map(function (h) { return { tag: h.localName, text: txt(h.textContent, 70) }; });
  var controls = Array.prototype.slice.call(doc.querySelectorAll('a,button,input[type=submit],input[type=button],[role=button]')).filter(visible).slice(0, 40).map(function (c) {
    var r = c.getBoundingClientRect();
    var href = c.getAttribute('href');
    var deadAnchor = href && href.charAt(0) === '#' && href.length > 1 && !doc.getElementById(href.slice(1)) && !doc.getElementsByName(href.slice(1)).length;
    return { tag: c.localName, text: txt(c.textContent || c.value || c.getAttribute('aria-label') || '', 30), href: href || '', w: Math.round(r.width), h: Math.round(r.height), dead: !!deadAnchor || href === '#' || (c.localName === 'a' && !href) };
  });
  var imgs = Array.prototype.slice.call(doc.images);
  var broken = imgs.filter(function (im) { return im.complete && im.naturalWidth === 0; }).map(function (im) { return txt(im.getAttribute('src'), 60); });
  var noAlt = imgs.filter(function (im) { return !im.hasAttribute('alt'); }).length;
  var stretched = imgs.filter(function (im) { if (!im.naturalWidth || !im.naturalHeight) return false; var r = im.getBoundingClientRect(); if (!r.width || !r.height) return false; var cs = win.getComputedStyle(im); if (/cover|contain/.test(cs.objectFit)) return false; return Math.abs(r.width / r.height - im.naturalWidth / im.naturalHeight) / (im.naturalWidth / im.naturalHeight) > 0.1; }).map(function (im) { return txt(im.getAttribute('src'), 60); });
  var bgSeen = {};
  all.forEach(function (el) { if (!visible(el)) return; var c = rgba(win.getComputedStyle(el).backgroundColor); if (!c || c.a < 0.5) return; var r = el.getBoundingClientRect(); bgSeen[hex(c)] = (bgSeen[hex(c)] || 0) + r.width * r.height; });
  function top(o, n) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, n); }
  var anims = 0; try { anims = doc.getAnimations ? doc.getAnimations().length : 0; } catch (e) {}
  // The generated look: tells a designer spots at once on machine-made pages
  // (frontend-design, Apache-2.0, and our own 4B's pages). Facts, per part.
  var tells = [];
  function partOf(el) {
    var e = el;
    while (e && e !== body) { var dp = e.getAttribute && e.getAttribute('data-part'); if (dp) return dp; if (e.parentElement === body || (e.parentElement && e.parentElement.localName === 'main')) return label(e); e = e.parentElement; }
    return 'page';
  }
  function hsl(c) { var r = c.r / 255, g = c.g / 255, b = c.b / 255; var mx = Math.max(r, g, b), mn = Math.min(r, g, b); var l = (mx + mn) / 2, h = 0, sat = 0; if (mx !== mn) { var d = mx - mn; sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h: h, s: sat, l: l }; }
  function addTell(kind, part, what) { if (tells.filter(function (t) { return t.kind === kind; }).length < 3) tells.push({ kind: kind, part: part, what: what }); }
  var EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  all.forEach(function (el) {
    if (!visible(el)) return;
    var cs = win.getComputedStyle(el);
    var own = ''; for (var i = 0; i < el.childNodes.length; i++) if (el.childNodes[i].nodeType === 3) own += el.childNodes[i].textContent;
    own = own.trim();
    if (own && EMOJI.test(own) && own.replace(/[\s\u{FE0F}]/gu, '').length <= 4) addTell('emoji-icon', partOf(el), 'an emoji used as an icon (' + own + ')');
    if ((cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') && own) addTell('gradient-text', partOf(el), 'gradient-filled text: ' + JSON.stringify(txt(el.textContent, 30)));
    if (/^h[1-3]$/.test(el.localName) && cs.textShadow && cs.textShadow !== 'none' && /\s(\d{2,})px/.test(cs.textShadow)) addTell('glow', partOf(el), 'a glowing heading');
    var bgi = cs.backgroundImage || '';
    if (/gradient/.test(bgi)) {
      var r = el.getBoundingClientRect();
      if (r.width * r.height > vw * vh * 0.15) {
        var cols = (bgi.match(/rgba?\([^)]+\)/g) || []).map(rgba).filter(Boolean);
        if (cols.some(function (cc) { var q = hsl(cc); return q.h >= 235 && q.h <= 300 && q.s > 0.3 && q.l > 0.15 && q.l < 0.85; })) addTell('purple-gradient', partOf(el), 'a large purple/indigo gradient');
      }
    }
    if (own && own.length >= 6 && (cs.textTransform === 'uppercase' || (own === own.toUpperCase() && /[A-Z]{4}/.test(own))) && parseFloat(cs.letterSpacing) > 0.5 && own.split(/\s+/).length >= 1) addTell('caps-kicker', partOf(el), 'a spaced ALL-CAPS label: ' + JSON.stringify(txt(own, 30)));
  });
  // Uniform card kits: three or more look-alike siblings, rounded and shadowed.
  all.forEach(function (el) {
    var kids = Array.prototype.slice.call(el.children).filter(visible);
    if (kids.length < 3) return;
    var sig = function (k) { var cs = win.getComputedStyle(k); return k.localName + '|' + (k.className || '') + '|' + cs.borderRadius + '|' + (cs.boxShadow !== 'none') + '|' + k.children.length; };
    var first = sig(kids[0]);
    var same = kids.filter(function (k) { return sig(k) === first; }).length;
    var cs0 = win.getComputedStyle(kids[0]);
    if (same >= 3 && same >= kids.length * 0.8 && parseFloat(cs0.borderRadius) >= 10 && cs0.boxShadow !== 'none') addTell('card-kit', partOf(el), same + ' identical rounded, shadowed cards in a row');
  });
  // Palettes that read as generated.
  var bgList = Object.keys(bgSeen).sort(function (a, b) { return bgSeen[b] - bgSeen[a]; });
  function rgbOfHex(h) { return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) }; }
  var accents = Object.keys(fgSeen).concat(bgList).map(rgbOfHex).map(hsl).filter(function (q) { return q.s > 0.35 && q.l > 0.2 && q.l < 0.75; });
  if (bgList.length) {
    var g0 = hsl(rgbOfHex(bgList[0]));
    if (g0.l > 0.88 && g0.h >= 25 && g0.h <= 55 && g0.s > 0.15 && accents.some(function (q) { return q.h >= 5 && q.h <= 28; })) addTell('palette', 'page', 'cream ground with a terracotta accent');
    if (g0.l < 0.12 && accents.some(function (q) { return q.s > 0.7 && ((q.h >= 70 && q.h <= 200) || (q.h >= 280 && q.h <= 330)); })) addTell('palette', 'page', 'a near-black ground with an acid neon accent');
  }
  var bodyText = (body.innerText || '');
  var stock = bodyText.match(/\b(elevate|unlock|seamless(ly)?|supercharge|revolutioni[sz]e|effortless(ly)?|game[- ]changer|cutting[- ]edge|state[- ]of[- ]the[- ]art|next level|experience the|transform your|empower|unleash|reimagine)\b/gi) || [];
  if (stock.length) addTell('stock-copy', 'page', 'stock marketing words: ' + Array.from(new Set(stock.map(function (w) { return w.toLowerCase(); }))).slice(0, 5).join(', '));
  if (/lorem ipsum|example\.com|your name here|image placeholder/i.test(bodyText)) addTell('placeholder', 'page', 'placeholder text left in');
  var big = texts.filter(function (el) { return parseFloat(win.getComputedStyle(el).fontSize) >= 28 && /^(\d[\d.,]*\s*(k|m|%|\+|★|x)\+?|24\/7|∞)$/i.test((el.textContent || '').trim()); });
  if (big.length >= 3) addTell('stat-row', partOf(big[0]), 'a row of round-number stats (' + big.slice(0, 3).map(function (e) { return e.textContent.trim(); }).join(', ') + ')');
  var centred = texts.filter(function (el) { return win.getComputedStyle(el).textAlign === 'center'; }).length;
  if (texts.length >= 8 && centred / texts.length > 0.7) addTell('all-centred', 'page', Math.round(centred / texts.length * 100) + '% of the text is centred');
  var fams = Object.keys(fonts);
  if (fams.length && fams.every(function (f) { return /^(inter|system-ui|-apple-system|blinkmacsystemfont|segoe ui|roboto|arial|helvetica|helvetica neue|sans-serif)$/i.test(f); })) addTell('default-type', 'page', 'only default sans-serif type (' + fams.slice(0, 2).join(', ') + '), no pairing');

  // Design facts: what a designer would check first, as numbers.
  var bodyPx = Object.keys(sizes).sort(function (a, b) { return sizes[b] - sizes[a]; })[0];
  var maxPx = Object.keys(sizes).reduce(function (m, k) { return Math.max(m, Number(k)); }, 0);
  var longLines = 0, paraCount = 0, cpl = [];
  Array.prototype.slice.call(doc.querySelectorAll('p, li')).filter(visible).forEach(function (el) {
    var t = (el.textContent || '').trim(); if (t.length < 80) return;
    paraCount++;
    var fs2 = parseFloat(win.getComputedStyle(el).fontSize) || 16;
    var perLine = el.getBoundingClientRect().width / (fs2 * 0.5);
    cpl.push(perLine);
    if (perLine > 95) longLines++;
  });
  var bgRuns = 0; for (var bi = 1; bi < blocks.length; bi++) if (blocks[bi].bg === blocks[bi - 1].bg) bgRuns++;
  var visuals = imgs.length + doc.querySelectorAll('svg, canvas, video, picture').length + all.filter(function (el) { var bi2 = win.getComputedStyle(el).backgroundImage; return bi2 && bi2 !== 'none' && visible(el); }).length;
  var first = blocks[0];
  var design = { bodyPx: Number(bodyPx || 0), maxPx: maxPx, scale: bodyPx ? Math.round(maxPx / Number(bodyPx) * 10) / 10 : 0, sizeCount: Object.keys(sizes).length, paragraphs: paraCount, longLines: longLines, avgLine: cpl.length ? Math.round(cpl.reduce(function (a, b) { return a + b; }, 0) / cpl.length) : 0, sameBgNeighbours: bgRuns, distinctBgs: Object.keys(blocks.reduce(function (o, b) { o[b.bg] = 1; return o; }, {})).length, visuals: visuals, firstScreen: first ? Math.round(Math.min(first.h, vh) / vh * 100) : 0, firstBlock: first ? first.el : '' };
  return JSON.stringify({ kind: 'page', title: doc.title || '', viewport: { w: vw, h: vh }, page: { w: doc.documentElement.scrollWidth, h: pageH }, sideways: doc.documentElement.scrollWidth > vw + 1, headings: headings, blocks: blocks.slice(0, 16), blockCount: blocks.length, controls: controls, images: { count: imgs.length, broken: broken, noAlt: noAlt, stretched: stretched }, text: { count: texts.length, sizes: sizes, small: small.slice(0, 8), smallCount: small.length, clipped: clipped.slice(0, 8), clippedCount: clipped.length, overlaps: overlaps, lowContrast: lowContrast.slice(0, 8), lowContrastCount: lowContrast.length }, fonts: top(fonts, 4), colours: { text: top(fgSeen, 5), backgrounds: top(bgSeen, 5) }, gaps: gaps.slice(0, 5), animations: anims, design: design, tells: tells, forms: doc.forms.length, canvas: doc.querySelectorAll('canvas').length, video: doc.querySelectorAll('video').length });
})()`;

/**
 * Press a control by its words (or a CSS selector) and say what it found. The
 * backend measures again afterwards; ./report.ts says what changed.
 */
export function clickScript(target: string): string {
  return String.raw`(function (want) {
  var doc = document;
  var el = null;
  try { el = doc.querySelector(want); } catch (e) {}
  if (!el) {
    var cands = Array.prototype.slice.call(doc.querySelectorAll('a,button,input,[role=button],summary,label,[onclick]'));
    var norm = function (s) { return (s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
    var w = norm(want);
    el = cands.filter(function (c) { return norm(c.textContent || c.value || c.getAttribute('aria-label')) === w; })[0] || cands.filter(function (c) { return norm(c.textContent || c.value || c.getAttribute('aria-label')).indexOf(w) >= 0; })[0] || null;
  }
  if (!el) return JSON.stringify({ found: false });
  var before = { url: location.href, y: window.scrollY, visible: doc.body ? doc.body.innerText.length : 0 };
  el.scrollIntoView({ block: 'center' });
  el.click();
  return JSON.stringify({ found: true, tag: el.localName, text: (el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40), before: before });
})(${JSON.stringify(target)})`;
}

/** What a click changed, measured a moment after it. */
export const AFTER_CLICK = `(function () {
  return JSON.stringify({ url: location.href, y: window.scrollY, visible: document.body ? document.body.innerText.length : 0, dialogs: document.querySelectorAll('dialog[open],[role=dialog]').length });
})()`;

/**
 * Type into fields by their words — label, placeholder, aria-label, name or id —
 * the way a person fills a form: `see tip.html --fill "Bill amount=50; People=2"`.
 * Fires input and change so the page reacts as it would to typing.
 */
export function fillScript(pairs: readonly { field: string; value: string }[]): string {
  return String.raw`(function (pairs) {
  var doc = document;
  var norm = function (s) { return (s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var fields = Array.prototype.slice.call(doc.querySelectorAll('input, textarea, select'));
  function labelOf(el) {
    var t = [];
    if (el.id) { var l = doc.querySelector('label[for="' + el.id + '"]'); if (l) t.push(l.textContent); }
    var p = el.closest('label'); if (p) t.push(p.textContent);
    t.push(el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.name, el.id);
    return t.filter(Boolean).map(norm);
  }
  var done = [];
  pairs.forEach(function (pr) {
    // "bill|amount" — any of the words, exact matches first, then a word inside a label.
    var ws = norm(pr.field).split('|').map(function (x) { return x.trim(); }).filter(Boolean);
    var el = fields.filter(function (f) { return labelOf(f).some(function (x) { return ws.indexOf(x) >= 0; }); })[0] || fields.filter(function (f) { return labelOf(f).some(function (x) { return ws.some(function (w) { return x.indexOf(w) >= 0; }); }); })[0];
    if (!el) { done.push({ field: pr.field, found: false }); return; }
    if (el.localName === 'select') {
      var opt = Array.prototype.slice.call(el.options).filter(function (o) { return norm(o.textContent) === norm(pr.value) || o.value === pr.value; })[0];
      if (opt) el.value = opt.value;
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = /^(1|true|yes|on|checked)$/i.test(pr.value);
    } else {
      var proto = el.localName === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, pr.value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    done.push({ field: pr.field, found: true, as: el.localName + (el.type ? '[' + el.type + ']' : ''), value: el.type === 'checkbox' ? String(el.checked) : el.value });
  });
  return JSON.stringify(done);
})(${JSON.stringify(pairs)})`;
}

/** "Bill amount=50; People=2" → the pairs (a newline separates them too). */
export function parseFill(spec: string): { field: string; value: string }[] {
  return spec
    .split(/[;\n]/)
    .map((p) => p.trim())
    .filter((p) => p.includes('='))
    .map((p) => ({
      field: p.slice(0, p.indexOf('=')).trim(),
      value: p.slice(p.indexOf('=') + 1).trim(),
    }));
}
