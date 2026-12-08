/* The Video Script PDF (2026-10-09), for the crew on site: drawn in the
 * browser from the scripts as they stand, never stored.
 *
 * The page furniture is the letterhead template's (AL, 2026-11-20: the
 * wordmark at the head, the page count at the foot, the template's
 * margins); the type is the Reports PDF's (the user, 2026-10-09: "refer
 * back to the Reports style"; js/smreport.js): sizes and spaces on
 * S(k) = 10·φ^(k/2); tables of white cells under a
 * shaded title row, the title row and the grid in one grey (#f2f2f2), heads
 * in the heavier face. The content keeps the user's template: Video Script and
 * its type and month, the header table (Video #, Platform, Client/Brand,
 * Language, Shooting Date & Time, Venue, Est. Shooting Duration, Cast
 * Members/Talent), then each video under its code and title: its script by
 * its kind, every scene with a Shot box and a VC# cell (a tick and a clip
 * number recorded in the console printed, empty ones left for the crew's
 * pen), the words said set heavier than what is seen, and its own Notes /
 * Remarks with room to write. Videos of one month that share their header
 * share one header table, whatever their kind (2026-10-10: the crew
 * reads one sheet a shoot day).
 */
(function () {
  'use strict';
  var D = function () { return window.ADspaceDocs; };
  var W = 595.28, H = 841.89;
  var PHI = 1.6180339887;
  var S = function (k) { return 10 * Math.pow(PHI, k / 2); };
  /* The page is the letterhead template's (AL, ADspaceDocs.TEMPLATE;
     2026-11-20): its 54pt sides and 72pt top and bottom, its head (the
     wordmark) and its foot (the page count), drawn by the pen. */
  var M = 54, R = W - M;
  var TOP_Y = H - 72;                 // the top margin
  var FLOOR = 76;                     // nothing draws below this
  var CJK = /[⺀-鿿豈-﫿＀-￯]/;

  function draw(videos, title) {
    var docs = D();
    if (!docs) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var needCjk = JSON.stringify(videos).search(CJK) > -1;
    return docs.lib().then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (doc) {
        pdf = doc;
        var v0 = videos[0] || {};
        docs.meta(pdf, title || [((v0.clients || {}).name || ''), 'Video Script', v0.month_word || ''].filter(Boolean).join(' '), 'Video Script');
        return docs.embedFonts(pdf, PDF, { cjk: needCjk });
      }).then(function (fonts) {
        if (needCjk && !fonts.cjk) throw new Error(window.ADspaceWords.line.pdfCjk);
        /* Each scene's picture (2026-11-05), embedded before the pages are
           laid out. */
        var jobs = [];
        videos.forEach(function (v) {
          (v.scenes || []).forEach(function (sc) {
            var m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(sc.pic || '');
            if (!m) return;
            var bytes = Uint8Array.from(atob(m[2]), function (ch) { return ch.charCodeAt(0); });
            jobs.push((m[1] === 'png' ? pdf.embedPng(bytes) : pdf.embedJpg(bytes)).then(function (im) { sc.picImg = im; }, function () {}));
          });
        });
        return Promise.all(jobs).then(function () { return fonts; });
      }).then(function (fonts) {
        layout(pdf, PDF, fonts, videos);
        return pdf.save();
      }).then(function (bytes) { return new Blob([bytes], { type: 'application/pdf' }); });
    });
  }

  function layout(pdf, PDF, fonts, videos) {
    var ink = PDF.rgb(0.318, 0.318, 0.318), mute = ink, dark = PDF.rgb(0.102, 0.102, 0.102);   // the palette's #515151 and #1a1a1a
    var grey = PDF.rgb(0.961, 0.961, 0.961);   // a shaded box, #f5f5f5
    var book = fonts.font, reg = fonts.bold, med = fonts.med || fonts.bold, mark = fonts.mark || med;
    var page = null, y = 0;
    var body = S(0), lead = S(0) * 1.45, small = S(-1);
    var pn = D().pen(PDF, fonts, null, { kind: 'script' });

    var faceOf = function (s, f) { return fonts.cjk && CJK.test(s || '') ? fonts.cjk : f || fonts.font; };
    var safe = function (s) {
      s = String(s == null ? '' : s);
      return fonts.custom ? s : s.replace(/[^\x20-\x7E -ÿ]/g, '-');
    };
    var width = function (s, size, f) { return faceOf(s, f).widthOfTextAtSize(safe(s), size); };
    var text = function (s, x, yy, size, f, color) {
      if (!s) return;
      page.drawText(safe(s), { x: x, y: yy, size: size, font: faceOf(s, f), color: color || ink });
    };
    /* Words wrap at their spaces; Chinese, with none, where the next glyph
       would cross the column; a line break typed is kept. */
    var wrap = function (s, max, size, f) {
      var out = [];
      String(s == null ? '' : s).split(/\r?\n/).forEach(function (para) {
        if (!para.trim()) { out.push(''); return; }
        var face = faceOf(para, f), cur = '';
        var fits = function (t) { return face.widthOfTextAtSize(safe(t), size) <= max; };
        var tokens = CJK.test(para) ? para.match(/[⺀-鿿豈-﫿＀-￯]|[^\s⺀-鿿豈-﫿＀-￯]+|\s+/g) : para.split(/(\s+)/);
        tokens.forEach(function (w) {
          if (!w) return;
          var t = cur + w;
          if (fits(t) || !cur.trim()) { cur = t; return; }
          out.push(cur.replace(/\s+$/, ''));
          cur = /^\s+$/.test(w) ? '' : w;
        });
        /* A word longer than the column is cut where it overflows. */
        while (cur && !fits(cur)) {
          var n = cur.length;
          while (n > 1 && !fits(cur.slice(0, n))) n--;
          out.push(cur.slice(0, n));
          cur = cur.slice(n);
        }
        if (cur.trim()) out.push(cur.replace(/\s+$/, ''));
      });
      while (out.length && out[out.length - 1] === '') out.pop();
      return out.length ? out : [''];
    };

    /* Each page's Document ID (DOCUMENT ID ON EVERY FOOT, 2026-11-24): the
       script the page carries, as shared with the client; a page that ends
       one script and opens the next names the first. A draft names none. */
    var codes = [], cur = '';
    var codeOf = function (v) { return v.status === 'shared' && D().codeWord ? D().codeWord(v.doc_code) : ''; };
    /* The template's head on every page. */
    var newPage = function () {
      codes.push(cur);
      page = pdf.addPage([W, H]);
      pn.page = page;
      pn.frameHead(false);
      y = TOP_Y;
    };
    var room = function (h) { if (y - h < FLOOR) { newPage(); return true; } return false; };

    var box = function (x, top, w, h, fill) {
      page.drawRectangle({ x: x, y: top - h, width: w, height: h, color: fill || undefined,
        borderColor: grey, borderWidth: 0.8 });
    };
    var PAD = S(-1);
    /* One row of cells: each {w, text, head, size, f, align}. Returns its
       height; draws only where `go`. */
    var rowOf = function (cells, go) {
      var lines = cells.map(function (c) { return wrap(c.text, c.w - PAD * 2, c.size || body, c.f); });
      var hgt = Math.max.apply(null, lines.map(function (l) { return l.length; })) * lead + PAD * 2 - (lead - body) + 2;
      hgt = Math.max(hgt, S(4), Math.max.apply(null, cells.map(function (c) { return c.minH || 0; })));
      if (!go) return hgt;
      var x = M;
      cells.forEach(function (c, i) {
        box(x, y, c.w, hgt, c.head ? grey : null);
        /* A Shot box: a square to tick by pen, ticked where the console
           recorded the scene as shot. */
        /* A scene's picture, fitted inside its cell. */
        if (c.img) {
          var iw = c.w - PAD * 2, ih = iw * c.img.height / c.img.width;
          page.drawImage(c.img, { x: x + PAD, y: y - PAD - ih, width: iw, height: ih });
        }
        if (c.tick != null) {
          var q = S(1), bx = x + (c.w - q) / 2, by = y - PAD - q;
          page.drawRectangle({ x: bx, y: by, width: q, height: q, borderColor: mute, borderWidth: 0.8 });
          if (c.tick) {
            page.drawLine({ start: { x: bx + q * 0.2, y: by + q * 0.5 }, end: { x: bx + q * 0.42, y: by + q * 0.25 }, thickness: 1.2, color: ink });
            page.drawLine({ start: { x: bx + q * 0.42, y: by + q * 0.25 }, end: { x: bx + q * 0.82, y: by + q * 0.78 }, thickness: 1.2, color: ink });
          }
        }
        var yy = y - PAD - (c.size || body);
        lines[i].forEach(function (ln) {
          var tx = c.align === 'center' ? x + (c.w - width(ln, c.size || body, c.f)) / 2 : x + PAD;
          text(ln, tx, yy, c.size || body, c.f, c.color);
          yy -= lead;
        });
        x += c.w;
      });
      y -= hgt;
      return hgt;
    };
    /* A table: its head row repeats at the top of a page it runs onto. */
    var table = function (head, rows) {
      var drawHead = function () { if (head) rowOf(head, true); };
      var hh = head ? rowOf(head, false) : 0;
      room(hh + (rows.length ? rowOf(rows[0], false) : 0));
      drawHead();
      rows.forEach(function (r) {
        if (room(rowOf(r, false))) drawHead();
        rowOf(r, true);
      });
    };
    /* A block's head: the code and title in the heading face, a line under it
       in the soft ink where there is one. */
    var blockHead = function (title, sub) {
      var ts = wrap(title, R - M, S(1), med);
      var ss = sub ? wrap(sub, R - M, small) : [];
      room(ts.length * S(1) * 1.3 + ss.length * small * 1.5 + S(3) + S(4) * 2);
      ts.forEach(function (l) { text(l, M, y - S(1), S(1), med); y -= S(1) * 1.3; });
      ss.forEach(function (l) { text(l, M, y - small - 2, small, book, mute); y -= small * 1.5; });
      y -= S(-1) + 4;
    };

    var full = R - M;
    var labW = 118, valW = (full - labW * 2) / 2;
    var header = function (group) {
      var v = group[0];
      var nos = group.map(function (x) { return x.code; }).join(', ');
      var L = function (t) { return { w: labW, text: t, head: true, f: reg }; };
      var V = function (t) { return { w: valW, text: t || '' }; };
      room(S(5) + S(4) * 5);
      /* The page title on the Reports PDF's title step, its type and month
         under it. */
      y = TOP_Y - S(3);
      text('Video Script', M, y, S(2), med, dark);   // the body (10pt) times φ
      y -= S(2) + 2;
      text([v.month_word, group.length > 1 ? group.length + ' scripts' : v.kind_word].filter(Boolean).join(' · '), M, y, small, book, mute);
      y -= S(3);
      [[L('Video #'), V(nos), L('Platform'), V(v.platform && window.ADspaceAPI ? window.ADspaceAPI.platformWord(v.platform) : v.platform)],
       [L('Client/Brand'), V((v.clients || {}).name), L('Language'), V(v.language === 'Malay' ? 'Bahasa Melayu' : v.language)],
       [L('Shooting Date & Time'), V(v.when), L('Venue'), V(v.venue)],
       [L('Est. Shooting Duration'), V(v.duration), L('Cast Members/Talent'), V(v.cast_names)]]
        .forEach(function (r) { room(rowOf(r, false)); rowOf(r, true); });
      y -= S(4);
    };

    var vcW = S(9), noW = S(6), shotW = S(6);
    var H2 = function (t, w, align) { return { w: w, text: t, head: true, f: reg, align: align }; };
    var VC = function (t) { return { w: vcW, text: t || '', align: 'center' }; };
    var SHOT = function (on) { return { w: shotW, text: '', tick: Boolean(on) }; };
    var NO = function (i) { return { w: noW, text: String(i + 1), align: 'center' }; };
    /* The picture column, drawn where any scene of the video has one. */
    var picW = S(10);
    var PIC = function (sc) {
      if (!sc.picImg) return { w: picW, text: '' };
      var ih = (picW - PAD * 2) * sc.picImg.height / sc.picImg.width;
      return { w: picW, text: '', img: sc.picImg, minH: ih + PAD * 2 };
    };
    var tail = [H2('Shot', shotW, 'center'), H2('VC#', vcW, 'center')];
    /* Each script's own notes: what the team typed, then room to write on
       the day. */
    var notes = function (v) {
      var rows = (v.remarks || '').trim() ? [[{ w: full, text: v.remarks }]] : [];
      rows.push([{ w: full, text: '', minH: S(7) }]);
      table([{ w: full, text: 'Notes / Remarks', head: true, f: reg }], rows);
    };
    /* What the video stands on (2026-11-05): each part the plan holds, a
       label beside its words. */
    var PLAN = [['core_message', 'Core Message'], ['hook', 'Hook (0 to 3 Seconds)'], ['concept', 'Concept'], ['cta', 'Call to Action in the Video'],
                ['cast', 'Cast Roles'], ['locations', 'Locations'], ['props', 'Props'], ['music', 'Music Mood']];
    var plan = function (v) {
      var p = v.plan || {};
      var rows = PLAN.filter(function (x) { return String(p[x[0]] || '').trim(); }).map(function (x) {
        return [{ w: labW, text: x[1], head: true, f: reg }, { w: full - labW, text: p[x[0]] }];
      });
      if (!rows.length) return;
      table(null, rows);
      y -= S(2);
    };
    /* What is seen: the timing and camera over it, the on-screen text and
       the sound under it. */
    var seen = function (sc) {
      return [sc.cam || '', sc.visual || '', sc.on_screen ? 'On-screen text: ' + sc.on_screen : '', sc.sound ? 'Sound: ' + sc.sound : '']
        .filter(Boolean).join('\n');
    };
    var video = function (v, many) {
      cur = codeOf(v);
      if (!codes[codes.length - 1]) codes[codes.length - 1] = cur;
      /* Each video's own shape (2026-11-05): its aspect ratio and length
         under its name, so videos of one shoot keep one header table. */
      var sub = [many ? v.kind_word : '', v.aspect || '', v.length_word || '', v.reference_url ? 'Reference: ' + v.reference_url : ''].filter(Boolean).join(' · ');
      blockHead(v.code + (v.title ? ' · ' + v.title : ''), sub);
      plan(v);
      var list = v.scenes.length ? v.scenes : [{}];
      var pics = list.some(function (sc) { return sc.picImg; });
      var pw = pics ? picW : 0;
      var pHead = pics ? [H2('Picture', picW, 'center')] : [];
      var pCell = function (sc) { return pics ? [PIC(sc)] : []; };
      if (v.kind === 'scenes') {
        /* What is seen in the book face; the words said in the heavier one,
           so the talent finds their line at a glance. */
        var vis = (full - noW - pw - vcW - shotW) / 2;
        table([H2('Scene', noW, 'center')].concat(pHead, [H2('Visual', vis), H2('Script', vis)], tail),
          list.map(function (sc, i) {
            return [NO(i)].concat(pCell(sc), [{ w: vis, text: seen(sc) }, { w: vis, text: sc.line || '', f: reg }, SHOT(sc.shot_at), VC(sc.vc)]);
          }));
      } else {
        table([H2(v.kind === 'products' ? 'Products/Context' : 'Hook/Story', full)], [[{ w: full, text: v.context || '' }]]);
        y -= S(2);
        var wide = full - noW - pw - vcW - shotW;
        table([H2('Scene', noW, 'center')].concat(pHead, [H2('Visual', wide)], tail),
          list.map(function (sc, i) { return [NO(i)].concat(pCell(sc), [{ w: wide, text: seen(sc) }, SHOT(sc.shot_at), VC(sc.vc)]); }));
        if (v.kind === 'story') {
          y -= S(2);
          var vo = full - vcW - shotW;
          table([H2('Script (Read Here)', vo)].concat(tail), [[{ w: vo, text: v.vo || '', f: reg }, SHOT(v.vo_shot_at), VC(v.vo_vc)]]);
        }
      }
      y -= S(2);
      notes(v);
      y -= S(4);
    };

    /* Scripts of one month that share their header read under one header
       table, whatever their kind; any other starts its own page. */
    var key = function (v) {
      return [v.client_id, v.period, v.platform, v.language, v.when, v.venue, v.duration, v.cast_names].join('\u0001');
    };
    var groups = [];
    videos.forEach(function (v) {
      var last = groups[groups.length - 1];
      if (last && key(last[0]) === key(v)) last.push(v); else groups.push([v]);
    });
    groups.forEach(function (g) {
      cur = '';
      newPage();
      header(g);
      g.forEach(function (v) { video(v, g.length > 1); });
    });

    var pages = pdf.getPages();
    pages.forEach(function (pg, i) { pn.page = pg; pn.foot(i, pages.length, codes[i] || ''); });
  }

  window.ADspaceScriptPdf = { draw: draw };
})();
