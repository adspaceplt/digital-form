/* Client review page. Runs at /review/<token> and at /review/?k=<token>. */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var MK  = window.ADspaceMockups;
  var feed = null;

  var $ = function (id) { return document.getElementById(id); };
  /* English only (no language action in its chrome): the shared words'
     English half, under this page's own (the top, 2026-11-26). */
  var RV = { rvWaiting: '{n} posts waiting for your review', rvWaitingOne: '1 post waiting for your review', rvReviewed: 'All {n} posts reviewed', rvReviewedOne: '1 post reviewed', rvPosts: '{n} posts', rvPostsOne: '1 post', rvAdHoc: 'Ad hoc', rvFilter: 'Filter', rvSafe: 'Show safe area', rvGuideName: 'Content Review', rvGuidePending: 'Posts waiting for your decision are under Pending.', rvGuideFilter: 'Show one format or set, or the safe area on videos.', rvGuideDecide: 'Approve each post, or request changes with a note for the team.' };
  var W = {};
  [window.ADspaceWords.en, RV].forEach(function (o) { Object.keys(o).forEach(function (k) { W[k] = o[k]; }); });
  /* FIRST-VISIT GUIDE (js/guide.js): its steps follow the top as it reads,
     the strip, Filter where drawn, then a post's decision (2026-11-26). */
  function guide() {
    return { name: W.rvGuideName, steps: [
      { at: '#stageStrip', text: W.rvGuidePending },
      { at: '#filterBtn', text: W.rvGuideFilter },
      { at: '.approve-row', text: W.rvGuideDecide }] };
  }

  // ---- Token ---------------------------------------------------------------
  // GitHub Pages serves static files only, so the token travels as ?k=.
  var token = new URLSearchParams(location.search).get('k') || '';

  /* Storage that throws (blocked site data, some private windows) never
     holds the page back (CP-7). */
  var passcode = '';
  try { passcode = sessionStorage.getItem('adspace_pass_' + token) || ''; } catch (e) { /* no storage */ }

  // The mark is the shared chrome's job now.
  if (!API.configured) $('demoStrip').hidden = false;

  /* Nothing to review is not an error, so it gets a cover page rather than the
     look of something having gone wrong. */
  function showState(title, body, wantsPass) {
    $('content').innerHTML = '';
    $('filterbar').hidden = true;
    filterOpen(false);
    $('stageStrip').hidden = true;
    $('stageEmpty').hidden = true;
    $('qrBtn').hidden = true;
    $('cover').hidden = false;
    // Nothing but a notice, so the page is white to the edges rather than a
    // white panel sitting on grey.
    document.body.classList.add('is-plain');
    $('coverTitle').textContent = title;
    $('coverBody').textContent = body;
    $('passForm').hidden = !wantsPass;
    document.querySelector('.brand-for').hidden = true;
    if (wantsPass) $('passInput').focus();
  }

  /* No video loads on its own. One that has a poster already shows its frame,
     so it stays untouched until the client presses play. One without a poster
     has to read metadata to show anything, so it is woken when it comes near
     the viewport rather than on page load. Either way a set of a dozen reels
     no longer opens a dozen connections before the first card is readable. */
  var lazyVideos = window.IntersectionObserver
    ? new IntersectionObserver(function (entries, obs) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          e.target.preload = 'metadata';
          e.target.dataset.lazy = 'woken';
          obs.unobserve(e.target);
        });
      }, { rootMargin: '400px 0px' })
    : null;

  function watchVideos(root) {
    var pending = (root || document).querySelectorAll('video[data-lazy="meta"]');
    if (!lazyVideos) {
      // No observer: fall back to loading metadata rather than showing nothing.
      pending.forEach(function (v) { v.preload = 'metadata'; });
      return;
    }
    pending.forEach(function (v) { lazyVideos.observe(v); });
  }

  /* A phone throws a tab away once it has been in the background long enough
     and rebuilds it from scratch on return, which lands the client back at the
     top of a long set with their filters cleared. Keep the few things that
     make a page theirs, per link, so coming back looks like coming back. */
  var PLACE = 'adspace.review.' + (new URLSearchParams(location.search).get('k') || 'demo');
  var restoring = null;

  function savePlace() {
    if (!feedLoaded) return;
    try {
      sessionStorage.setItem(PLACE, JSON.stringify({
        y: Math.round(window.scrollY),
        fmt: $('formatFilter').value,
        bat: $('batchFilter').value,
        stage: stage,
        safe: $('safeToggle').getAttribute('aria-checked') === 'true',
        // Only sets the reader opened or closed themselves. The rest follow
        // the automatic rule, which may have changed since they were here.
        open: Array.prototype.filter.call(document.querySelectorAll('.batch'), function (b) {
          return b.dataset.userSet && !b.classList.contains('is-folded');
        }).map(function (b) { return b.dataset.batch; }),
        shut: Array.prototype.filter.call(document.querySelectorAll('.batch'), function (b) {
          return b.dataset.userSet && b.classList.contains('is-folded');
        }).map(function (b) { return b.dataset.batch; })
      }));
    } catch (e) { /* private browsing */ }
  }

  function readPlace() {
    try {
      var p = JSON.parse(sessionStorage.getItem(PLACE) || 'null');
      if (!p) return null;
      p.open = p.open || [];
      p.shut = p.shut || [];
      return p;
    } catch (e) { return null; }
  }

  function hasOption(select, value) {
    return Array.prototype.some.call(select.options, function (o) { return o.value === value; });
  }

  var feedLoaded = false;
  var saveTimer = null;

  /* The stage strip: the posts by where they stood when the page loaded, each
     with its count, the one on show on the sliding surface of the strip.
     Pending first, because what waits on the reader is what they came for. */
  var STAGES = [['pending', 'Pending'], ['changes', 'Changes requested'], ['approved', 'Approved'], ['all', 'All']];
  /* A stage's count wears its cards' chip tone (`.status-*`) where it counts any. */
  var STAGE_TONE = { pending: 'is-warn', changes: 'is-err', approved: 'is-ok' };
  var stage = null;
  function stageOf(review) {
    return !review ? 'pending' : review.decision === 'approved' ? 'approved' : 'changes';
  }
  function stageWord(s) {
    /* On a phone the longest stage takes its short word, so all four fit the
       column's width without scrolling (the user, 2026-09-30). */
    return s[0] === 'changes'
      ? '<span class="tab-long">' + s[1] + '</span><span class="tab-short">Changes</span>'
      : s[1];
  }
  function paintStages(counts) {
    var strip = $('stageStrip');
    strip.innerHTML = STAGES.map(function (s) {
      return '<button class="tab' + (s[0] === stage ? ' is-on' : '') + '" type="button" role="tab" data-stage="' + s[0] + '"' +
        ' aria-selected="' + (s[0] === stage) + '" tabindex="' + (s[0] === stage ? 0 : -1) + '">' +
        stageWord(s) + ' <span class="tab-n' + (counts[s[0]] && STAGE_TONE[s[0]] ? ' ' + STAGE_TONE[s[0]] : '') + '">' + counts[s[0]] + '</span></button>';
    }).join('');
  }
  function pickStage(to) {
    stage = to;
    Array.prototype.forEach.call(document.querySelectorAll('#stageStrip .tab'), function (b) {
      var on = b.getAttribute('data-stage') === to;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    applyFilters();
  }
  $('stageStrip').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.tab');
    if (b) pickStage(b.getAttribute('data-stage'));
  });
  /* A tab list: the arrows move along it, Home and End to its ends. */
  $('stageStrip').addEventListener('keydown', function (e) {
    var tabs = Array.prototype.slice.call(this.querySelectorAll('.tab'));
    var i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    to = (to + tabs.length) % tabs.length;
    tabs[to].focus();
    pickStage(tabs[to].getAttribute('data-stage'));
  });
  function queuePlace() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePlace, 200);
  }
  window.addEventListener('scroll', queuePlace, { passive: true });
  // A phone often gets no unload event, but it always gets this one.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') savePlace();
  });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  /* Cards in a row are stretched to a common height so their approve rows line
     up. That is right until someone expands a caption, at which point every
     card beside it grew too. A row holding anything expanded stops stretching,
     so only the card that was opened gets taller. */
  function syncOpenRows() {
    document.querySelectorAll('#content .grid').forEach(function (grid) {
      grid.classList.toggle('has-open',
        Boolean(grid.querySelector('.copyblock.is-open, .mk-clamp.is-open')));
    });
  }

  /* The caption toggle inside a mockup is built by the mockup itself, so catch
     it on the way up rather than reaching in to rebind it. */
  document.getElementById('content').addEventListener('click', function (e) {
    if (e.target.closest('.mk-morebtn')) syncOpenRows();
  });

  /* Only worth offering where a platform draws its own UI over the video, so
     the switch stays out of the way for a client reviewing static posts. */
  function paintSafeSwitch() {
    var any = document.querySelector('#content .mk-safe');
    $('safeWrap').hidden = !any;
  }

  /* One state for the page, drawn on the Filter card's switch and on each
     video post's own (2026-11-26: the switch moved off the top). */
  function setSafe(on) {
    $('safeToggle').setAttribute('aria-checked', on ? 'true' : 'false');
    Array.prototype.forEach.call(document.querySelectorAll('.card-safe .switch'), function (b) {
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    document.body.classList.toggle('is-safe', on);
  }
  $('safeToggle').addEventListener('click', function () {
    setSafe($('safeToggle').getAttribute('aria-checked') !== 'true');
    savePlace();
  });
  $('safeName').addEventListener('click', function () { $('safeToggle').click(); });

  /* A set's content month (`period`), else the month it was made in. */
  function setMonth(b) {
    var v = b.period ? b.period + '-01' : b.created_at;
    return v ? ADspaceClock.month(v, { long: true }) : '';
  }
  function setName(b) {
    var m = setMonth(b), t = String(b.title || '').trim();
    var plain = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var short = b.period || b.created_at ? ADspaceClock.month(b.period ? b.period + '-01' : b.created_at) : '';
    if (!m) return t || W.rvAdHoc;
    if (!t || plain(t) === plain(m) || plain(t) === plain(short)) return m;
    return m + ' · ' + t;
  }
  function postsWord(n) { return n === 1 ? W.rvPostsOne : W.rvPosts.replace('{n}', n); }

  /* Filter: the formats, the sets and the safe area, on a popover card laid
     by the one copy of where a card opens (js/menu.js). */
  function filterOpen(on) {
    var pop = $('filterPop'), btn = $('filterBtn');
    if (!pop || !btn) return;
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on && window.ADspaceMenu) window.ADspaceMenu.pop(btn, pop, 'right');
  }
  $('filterBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    filterOpen($('filterPop').hidden);
  });
  $('filterHide').addEventListener('click', function () { filterOpen(false); $('filterBtn').focus(); });
  document.addEventListener('click', function (e) {
    var pop = $('filterPop');
    if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== $('filterBtn')) filterOpen(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('filterPop').hidden) { filterOpen(false); $('filterBtn').focus(); }
  });
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(function () { if (!$('filterPop').hidden) filterOpen(false); });

  function fmtDate(iso) {
    if (!iso) return '';
    /* Days are Malaysia's (js/clock.js), whatever the device's clock. */
    return ADspaceClock.date(iso);
  }

  /* A hidden element reports zero height, so a card inside a folded set or one
     filtered out would look like it never overflows and lose its toggle. Only
     decide once it can actually be measured. */
  function measureCopy(copy) {
    var more = copy.querySelector('.copy-more');
    if (!more) return;
    var texts = copy.querySelectorAll('.copytext');
    if (!texts.length || !texts[0].clientHeight) return;
    if (copy.classList.contains('is-open')) { more.hidden = false; return; }
    more.hidden = !Array.prototype.some.call(texts, function (n) {
      return n.scrollHeight > n.clientHeight + 2;
    });
  }

  /* Anything that reveals cards has to re-run those measurements. */
  function remeasure() {
    document.querySelectorAll('.copyblock').forEach(measureCopy);
    if (MK.remeasure) MK.remeasure(document);
  }

  /* The tab, and the tags a link preview reads. A crawler will not get this
     far, since it runs no scripts, but anything that does execute the page
     sees the client's name rather than the generic line in the file. */
  function setPageTitle(text) {
    document.title = text;
    ['meta[property="og:title"]', 'meta[name="twitter:title"]'].forEach(function (sel) {
      var tag = document.head.querySelector(sel);
      if (tag) tag.setAttribute('content', text);
    });
  }

  function escapeHtml(s) { return window.ADspaceWords.esc(s); }

  // ---- Rendering -----------------------------------------------------------
  function postCard(post, clientMeta) {
    var mkCfg = {
      clientName:   clientMeta.name,
      clientLogo:   clientMeta.logo_url,
      handles:      clientMeta.handles || {},
      clientHandle: post.handle || clientMeta.name.toLowerCase().replace(/[^a-z0-9]+/g, '')
    };

    var card = document.createElement('article');
    card.className = 'card';
    card.dataset.format = MK.key(post);
    /* Where the post stood when the page loaded. A decision made now repaints
       the card, but it keeps its place in the stage it was shown under until
       the next load, so a card never vanishes from under the hand that just
       approved it (the user, 2026-09-30). */
    card.dataset.stage = stageOf(post.review);
    /* The head is washed in the platform's own pastel (2026-10-03). */
    card.dataset.plat = MK.tint(post);

    var head = document.createElement('div');
    head.className = 'card-head';
    head.innerHTML =
      '<span class="card-title">' + MK.label(post) + '</span>' +
      '<span class="card-dims">' + MK.ratio(post) + '</span>' +
      '<span class="badge"></span>';
    card.appendChild(head);

    var stage = document.createElement('div');
    stage.className = 'card-stage';
    stage.appendChild(MK.render(post, mkCfg));
    // Vertical formats fill the card edge to edge, so 9:16 is shown as large as
    // the column allows rather than inset inside padding.
    if (stage.querySelector('.mk-phone')) card.classList.add('is-vertical');
    if (stage.querySelector('.mk-coverwrap')) card.classList.add('is-cover');
    card.appendChild(stage);
    /* A video a platform draws its own controls over carries the safe area
       switch under its preview, the same state as the Filter card's. */
    if (stage.querySelector('.mk-safe')) {
      var sid = 'safe-' + post.id;
      var safe = document.createElement('div');
      safe.className = 'safetoggle card-safe';
      safe.innerHTML = '<span class="safetoggle-name" id="' + sid + '">' + escapeHtml(W.rvSafe) + '</span>' +
        '<button class="switch" type="button" role="switch" aria-checked="' + (document.body.classList.contains('is-safe') ? 'true' : 'false') + '" aria-labelledby="' + sid + '"></button>';
      var sw = safe.querySelector('.switch');
      sw.addEventListener('click', function () { setSafe(sw.getAttribute('aria-checked') !== 'true'); savePlace(); });
      safe.querySelector('.safetoggle-name').addEventListener('click', function () { sw.click(); });
      card.appendChild(safe);
    }

    // The mockup truncates like the real feed. This shows the caption in full.
    if (post.caption || post.caption_zh || post.title) {
      var copy = document.createElement('div');
      copy.className = 'copyblock';
      var html = '';
      // The heading names the section once, so the caption below it needs no
      // label of its own. A title and a Chinese version are different things
      // and keep theirs.
      if (post.title)      html += '<h5>Title</h5><div class="copytext">' + escapeHtml(post.title) + '</div>';
      if (post.caption)    html += '<div class="copytext" data-cap="caption">' + escapeHtml(post.caption) + '</div>';
      if (post.caption_zh) html += '<h5>中文文案</h5><div class="copytext" data-cap="caption_zh">' + escapeHtml(post.caption_zh) + '</div>';
      // Copy text sits in the heading so it stays where the reader left it.
      // Below the words it moved every time the block was expanded, and sat
      // right beside Show full copy, which is a different kind of action.
      copy.innerHTML =
        '<div class="copyhead">' +
          '<h5>Caption</h5>' +
          /* Edit text and Copy text are one pair at the heading's right,
             each a small tonal button with its glyph: the pen alone beside
             the heading went unnoticed (the user, 2026-10-04). Edit text
             opens each caption as a field in place, and the edit goes with
             Request changes as a suggestion the team accepts. */
          '<div class="copyacts">' +
          ((post.caption || post.caption_zh)
            ? '<button class="btn btn-sm copy-pen" type="button">' + window.ADspaceIcons.glyph('pen') + '<span>Edit text</span></button>' : '') +
          /* The portal's small tonal button with the copy mark: it was
             the one outlined button left, and read "a little huge" at a
             full control's height (the user, 2026-09-30). */
          '<button class="btn btn-sm copy-btn" type="button">' +
            window.ADspaceIcons.glyph('copy') +
            '<span>Copy text</span></button>' +
          '</div>' +
        '</div>' +
        html +
        '<button class="linkbtn copy-more" type="button" aria-expanded="false" hidden>' +
          '<span class="copy-more-word">Show full caption</span>' +
          window.ADspaceIcons.glyph('chevdown', 'ovgo-chev copy-more-chev') +
        '</button>';

      // Long captions are clamped so cards in a row finish at the same height.
      var more = copy.querySelector('.copy-more');
      more.addEventListener('click', function () {
        var open = copy.classList.toggle('is-open');
        more.querySelector('.copy-more-word').textContent = open ? 'Show less' : 'Show full caption';
        more.setAttribute('aria-expanded', open ? 'true' : 'false');
        measureCopy(copy);
        syncOpenRows();
      });
      requestAnimationFrame(function () { measureCopy(copy); });
      copy.querySelector('.copy-btn').addEventListener('click', function () {
        window.ADspaceCopy.to(this, [post.title, post.caption, post.caption_zh]
          .filter(Boolean).join('\n\n'));
      });
      card.appendChild(copy);

      /* Editing: each caption becomes its own field in place, the block
         opens in full, and Request changes opens under it for a note and
         the name. Cancel puts the words back. */
      copy._start = function () {
        if (copy.classList.contains('is-editing')) return;
        copy.classList.add('is-editing', 'is-open');
        Array.prototype.forEach.call(copy.querySelectorAll('[data-cap]'), function (t) {
          var f = t.getAttribute('data-cap');
          var area = document.createElement('textarea');
          area.className = 'textarea copyfield';
          area.setAttribute('data-f', f);
          area.setAttribute('aria-label', f === 'caption_zh' ? '中文文案' : 'Caption');
          /* A request still standing reopens with the client's own edit. */
          var mine = post.review && post.review.decision === 'changes' ? post.review['suggested_' + f] : null;
          area.value = mine != null ? mine : (post[f] || '');
          t.hidden = true;
          t.parentNode.insertBefore(area, t.nextSibling);
          grow(area);
        });
        var pen = copy.querySelector('.copy-pen');
        if (pen) pen.hidden = true;
        more.hidden = true;
        var first = copy.querySelector('.copyfield');
        if (first) first.focus();
        syncOpenRows();
      };
      copy._stop = function () {
        if (!copy.classList.contains('is-editing')) return;
        copy.classList.remove('is-editing', 'is-open');
        Array.prototype.forEach.call(copy.querySelectorAll('.copyfield'), function (a) { a.remove(); });
        Array.prototype.forEach.call(copy.querySelectorAll('[data-cap]'), function (t) { t.hidden = false; });
        var pen = copy.querySelector('.copy-pen');
        if (pen) pen.hidden = !!(post.review && post.review.decision === 'approved');
        measureCopy(copy);
        syncOpenRows();
      };
      /* An approved post is settled, so its caption offers no pen. */
      var pen0 = copy.querySelector('.copy-pen');
      if (pen0 && post.review && post.review.decision === 'approved') pen0.hidden = true;
    }

    /* A revised post says what it answers: the client's own request on the
       round before, headed by who asked and when, the words under it on
       their own (the user, 2026-10-01: "You asked:" ran into a note that was
       itself a caption, and "Revision 2" is the team's word, not theirs).
       The earlier file and copy stay with the team. */
    if (post.round > 1 && post.asked) {
      var rev = document.createElement('div');
      rev.className = 'reask is-revision';
      rev.innerHTML = '<b class="reask-head">Changes requested' +
          (post.asked.reviewer ? ' by ' + escapeHtml(post.asked.reviewer) : '') +
          ' · ' + fmtDate(post.asked.created_at) + '</b>' +
        (post.asked.note ? '<span class="reask-note">' + escapeHtml(post.asked.note) + '</span>' : '') +
        (post.asked.suggested ? '<small>Your caption edit has been applied.</small>' : '');
      card.appendChild(rev);
    }

    // Something changed since they last approved, so say what before asking again.
    if (post.reset_note) {
      var again = document.createElement('div');
      again.className = 'reask';
      again.innerHTML = '<b>This post has been updated since your approval</b>' +
        '<span>' + escapeHtml(post.reset_note) + '</span>';
      card.appendChild(again);
    }

    var decision = approvalBlock(post, head.querySelector('.badge'), copy || null);
    card.appendChild(decision);
    var penBtn = copy && copy.querySelector('.copy-pen');
    if (penBtn) penBtn.addEventListener('click', function () {
      copy._start();
      decision._openChanges(true);
    });
    paintDecision(post.review, head.querySelector('.badge'), card.querySelector('.approve'));
    decision._restoreDraft();
    /* The gallery is how a client sees the month; the canvas is how they
       decide on one post. Opening it is the mockup itself, which is the thing
       they are already looking at, plus a named control for a keyboard. */
    stage.setAttribute('role', 'button');
    stage.setAttribute('tabindex', '0');
    stage.setAttribute('aria-label', 'Review ' + MK.label(post));
    stage.addEventListener('click', function (e) {
      /* A control inside the mockup is the mockup's, not the canvas's: its
         play button, and the video's own bar once it plays. */
      if (e.target.closest('button, a, input, textarea, select, video')) return;
      openCanvas(card);
    });
    stage.addEventListener('keydown', function (e) {
      /* Enter on the play button (or the caption's more) is that control's. */
      if (e.target !== stage) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCanvas(card); }
    });
    return card;
  }

  /* ---- The Review Canvas -----------------------------------------------
     One post at the size it deserves, with everything the decision rests on
     beside it: what it is, the copy in full, what was said last time, where
     it stands and the one place to decide. The blocks are moved out of the
     card and put back on close, so there is one approve control in the page
     and it cannot drift from the one in the gallery. */
  var canvasFor = null, canvasHome = null, canvasOpener = null;

  /* Moving a video element stops it, so one that was playing when its post
     moves in or out of the canvas carries on where it was. */
  function playingIn(root) {
    return Array.prototype.filter.call(root ? root.querySelectorAll('video') : [], function (v) {
      return !v.paused && !v.ended;
    });
  }
  function resume(videos) {
    videos.forEach(function (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); });
  }

  function galleryCards() {
    return Array.prototype.slice.call(document.querySelectorAll('#content .card'));
  }

  function openCanvas(card) {
    if (canvasFor === card) return;
    if (canvasFor) returnCanvas();
    canvasOpener = canvasOpener || document.activeElement;
    canvasFor = card;
    /* Where each block came from, so it goes back in the order it left. */
    canvasHome = [];
    var head = card.querySelector('.card-head');
    $('canvasTitle').textContent = head.querySelector('.card-title').textContent;
    $('canvasDims').textContent = head.querySelector('.card-dims').textContent;

    var cards = galleryCards();
    var at = cards.indexOf(card);
    $('canvasPos').textContent = (at + 1) + ' of ' + cards.length;
    $('canvasPrev').disabled = at <= 0;
    $('canvasNext').disabled = at >= cards.length - 1;

    var stage = $('canvasStage'), rail = $('canvasRail');
    stage.innerHTML = ''; rail.innerHTML = '';
    /* The badge travels with the rail, because where a post stands is part of
       what the decision is being made against. */
    var badge = head.querySelector('.badge');
    var take = function (el, into) {
      if (!el) return;
      canvasHome.push([el, el.parentNode, el.nextSibling]);
      into.appendChild(el);
    };
    var playing = playingIn(card);
    take(card.querySelector('.card-stage'), stage);
    take(badge, rail);
    take(card.querySelector('.copyblock'), rail);
    take(card.querySelector('.reask'), rail);
    take(card.querySelector('.approve'), rail);
    resume(playing);

    $('canvas').hidden = false;
    document.body.classList.add('is-canvas');
    /* Every post opens at its top: on a phone the canvas is one scroll, and
       the next post must not open where the last one's decision was. */
    stage.scrollTop = 0; rail.scrollTop = 0;
    if (stage.parentNode) stage.parentNode.scrollTop = 0;
    $('canvasClose').focus();
  }

  /* Put every block back where it came from. In reverse, because taking the
     second block out of a card invalidates the sibling the first one recorded;
     and defensively, because a node that is no longer a child of the parent it
     was next to is appended rather than thrown at insertBefore. */
  /* `keep`: on Close, a video playing in the canvas carries on in its card;
     stepping to the next post leaves it stopped. */
  function returnCanvas(keep) {
    var playing = keep ? playingIn($('canvasStage')) : [];
    (canvasHome || []).slice().reverse().forEach(function (h) {
      var el = h[0], parent = h[1], before = h[2];
      if (before && before.parentNode === parent) parent.insertBefore(el, before);
      else parent.appendChild(el);
    });
    resume(playing);
    canvasHome = null;
    canvasFor = null;
  }

  function shutCanvas() {
    if (!canvasFor) return;
    returnCanvas(true);
    $('canvas').hidden = true;
    document.body.classList.remove('is-canvas');
    if (canvasOpener && document.body.contains(canvasOpener)) canvasOpener.focus();
    canvasOpener = null;
  }

  function stepCanvas(by) {
    if (!canvasFor) return;
    var cards = galleryCards();
    var at = cards.indexOf(canvasFor) + by;
    if (at < 0 || at >= cards.length) return;
    var next = cards[at];
    returnCanvas();
    openCanvas(next);
  }

  $('canvasClose').addEventListener('click', shutCanvas);
  $('canvasPrev').addEventListener('click', function () { stepCanvas(-1); });
  $('canvasNext').addEventListener('click', function () { stepCanvas(1); });
  $('canvas').addEventListener('click', function (e) { if (e.target === this) shutCanvas(); });
  document.addEventListener('keydown', function (e) {
    if ($('canvas').hidden) return;
    if (e.key === 'Escape') { shutCanvas(); return; }
    /* Arrows move through the set, unless somebody is typing their name into
       the decision beside it. */
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') stepCanvas(-1);
    if (e.key === 'ArrowRight') stepCanvas(1);
  });

  /* A request or a caption being written grows with its words, up to most
     of the screen, then scrolls (the user, 2026-10-04: a long request sat in
     two lines): js/grow.js, the one copy for every typed box. */
  function grow(t) { if (window.ADspaceGrow) window.ADspaceGrow.fit(t); }

  var cbN = 0;
  function approvalBlock(post, badge, copyBlock) {
    cbN += 1;
    var wrap = document.createElement('div');
    wrap.className = 'approve';
    wrap._copy = copyBlock || null;
    /* Request changes grows into the note in place and Approve becomes
       Send (the user, 2026-12-02: one row, js/form.js §11, the one copy of
       the move); Escape, or the note left empty, puts the row back. What
       the request may still need sits under the row: the name, where we do
       not hold it, and Cancel while the caption is being edited. */
    wrap.innerHTML =
      '<div class="approve-row xrow">' +
        '<span class="xrow-slot xrow-grow">' +
          '<button class="btn btn-changes xrow-a" type="button" aria-pressed="false">Request changes</button>' +
          '<textarea class="textarea xrow-b" id="cbNote' + cbN + '" data-f="note" rows="1" maxlength="2000"' +
            ' aria-label="Changes" placeholder="Describe the changes"></textarea>' +
        '</span>' +
        '<span class="xrow-slot">' +
          '<button class="btn btn-approve xrow-a" type="button" aria-pressed="false">Approve</button>' +
          '<button class="btn btn-primary xrow-b" type="button" data-act="send">Send</button>' +
        '</span>' +
      '</div>' +
      '<div class="changebox">' +
        /* Only where we do not already hold the name: a client who has
           approved a post before is not asked for it a second time. Shown
           only while no name is held (`openBox`), so Forget on the page
           brings it back. */
        '<div class="changebox-f changebox-whof"' + (window.ADspaceDecide.known() ? ' hidden' : '') + '>' +
        '<label class="field-label" for="cbWho' + cbN + '">Your name</label>' +
        '<input class="input changebox-who" id="cbWho' + cbN + '" type="text" autocomplete="name" maxlength="80"' +
          ' placeholder="John Doe"' + (window.ADspaceDecide.known() ? ' hidden' : '') + '></div>' +
        '<div class="changebox-actions" hidden>' +
          '<button class="btn" type="button" data-act="cancel">Cancel</button>' +
        '</div>' +
      '</div>' +
      '<div class="approve-state"></div>';

    var box      = wrap.querySelector('.changebox');
    var textarea = wrap.querySelector('[data-f="note"]');
    /* What the client changed in the caption (edited in place under the
       pen), or null where they changed nothing: an untouched field is not a
       suggestion. */
    function edited(f, was) {
      var el = copyBlock ? copyBlock.querySelector('.copyfield[data-f="' + f + '"]') : null;
      if (!el) return null;
      return el.value !== (was || '') ? el.value : null;
    }
    var who      = wrap.querySelector('.changebox-who');
    var state    = wrap.querySelector('.approve-state');
    function say(text) { state.textContent = text || ''; }

    /* The name is asked inside Approve rather than in a browser dialog: see
       js/decide.js. A name already given opens nothing at all. */
    var approveBtn = wrap.querySelector('.btn-approve');
    var asker = window.ADspaceDecide.nameBox(approveBtn, {
      label: 'Your name', placeholder: 'John Doe',
      needed: 'Please enter your name.'
    }, say);
    /* The name box now stands in Approve's place in its slot. */
    if (approveBtn.parentNode.classList.contains('namebox')) {
      approveBtn.classList.remove('xrow-a');
      approveBtn.parentNode.classList.add('xrow-a');
    }

    /* While a request is open the row is the note and Send; under it, the
       name where none is held, and Cancel while the caption is edited (it
       puts the words back). */
    var row = wrap.querySelector('.approve-row');
    var cancelRow = wrap.querySelector('.changebox-actions');
    function editingCaption() { return Boolean(copyBlock && copyBlock.classList.contains('is-editing')); }
    function under() {
      var on = wrap.classList.contains('is-requesting');
      var needName = on && who && !window.ADspaceDecide.known();
      if (who) { who.hidden = !needName; who.parentNode.hidden = !needName; }
      cancelRow.hidden = !(on && editingCaption());
      box.classList.toggle('is-open', Boolean(on && (needName || editingCaption())));
    }
    var expand = window.ADspaceForm.grow({
      host: row, opener: null, back: wrap.querySelector('.btn-changes'), field: textarea, act: wrap.querySelector('[data-act="send"]'),
      scope: wrap, keep: editingCaption,
      onOpen: function () { wrap.classList.add('is-requesting'); under(); },
      onShut: function () {
        wrap.classList.remove('is-requesting');
        under();
        dropDraft();
        if (copyBlock) copyBlock._stop();
        restore();
      }
    });
    function openBox(on) {
      if (on) { expand.open(); under(); }
      else expand.shut(true);
    }
    /* Leaving the request, or a refusal's line, puts back the line that
       says where the post stands: Cancel after Edit request had blanked
       "Changes requested by … on …" (the user, 2026-10-04). */
    function restore() { paintDecision(post.review, badge, wrap); }
    /* Approving over a request still standing withdraws it, so it asks in
       place first: the first press arms (Approve as it is, and the line
       says what goes), the second approves (the user, 2026-10-01). */
    function disarm() {
      if (!approveBtn.classList.contains('is-armed')) return;
      approveBtn.classList.remove('is-armed');
      approveBtn.textContent = 'Approve';
      restore();
    }
    approveBtn.addEventListener('click', function () {
      openBox(false);
      var standing = post.review && post.review.decision === 'changes';
      if (standing && !approveBtn.classList.contains('is-armed')) {
        approveBtn.classList.add('is-armed');
        approveBtn.textContent = 'Approve without changes';
        say('Approving will withdraw your request for changes.');
        return;
      }
      asker.need(function (name) {
        approveBtn.classList.remove('is-armed');
        send(post, 'approved', null, wrap, badge, name);
      });
    });
    /* Opens the request; from the pen the caption field keeps the caret. */
    wrap._openChanges = function (fromPen) {
      asker.close();
      disarm();
      /* Edit request: a request not yet answered reopens as it was sent,
         the note in its box and the caption edit in its fields (the user,
         2026-10-01). Sending it again replaces it. */
      var standing = post.review && post.review.decision === 'changes' ? post.review : null;
      if (standing && !wrap.classList.contains('is-requesting')) {
        textarea.value = standing.note || '';
        grow(textarea);
        if (!fromPen && copyBlock && (standing.suggested_caption != null || standing.suggested_caption_zh != null)) copyBlock._start();
      }
      openBox(true);
      var cap = fromPen && copyBlock && copyBlock.querySelector('.copyfield');
      if (cap) cap.focus();
    };
    wrap.querySelector('.btn-changes').addEventListener('click', function () { wrap._openChanges(false); });
    /* A request refused because the post moved is kept in this tab and
       opened again after Refresh: the note always, the caption edit only
       where the caption it was written over still stands (2026-10-27,
       RVP-3). */
    var draftKey = 'adspace-review-draft:' + token + ':' + post.id;
    wrap._keepDraft = function (note, copy) {
      try {
        sessionStorage.setItem(draftKey, JSON.stringify({ note: note || '', caption: copy && copy.caption, caption_zh: copy && copy.caption_zh,
          base: post.caption || '', base_zh: post.caption_zh || '' }));
      } catch (e) { /* no storage: the request stays on the screen */ }
    };
    function dropDraft() { try { sessionStorage.removeItem(draftKey); } catch (e) {} }
    wrap._restoreDraft = function () {
      var d = null;
      try { d = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch (e) { d = null; }
      if (!d) return;
      dropDraft();
      var sameCap = (post.caption || '') === d.base && (post.caption_zh || '') === d.base_zh;
      if (copyBlock && sameCap && (d.caption != null || d.caption_zh != null)) {
        copyBlock._start();
        if (d.caption != null) { var a = copyBlock.querySelector('.copyfield[data-f="caption"]'); if (a) { a.value = d.caption; grow(a); } }
        if (d.caption_zh != null) { var z = copyBlock.querySelector('.copyfield[data-f="caption_zh"]'); if (z) { z.value = d.caption_zh; grow(z); } }
      }
      textarea.value = d.note || '';
      openBox(true);
      grow(textarea);
    };
    box.querySelector('[data-act="cancel"]').addEventListener('click', function () {
      openBox(false);
      wrap.querySelector('.btn-changes').focus();
    });
    wrap.querySelector('[data-act="send"]').addEventListener('click', function () {
      var note = textarea.value.trim();
      var cap = edited('caption', post.caption), capZh = edited('caption_zh', post.caption_zh);
      if (!note && cap === null && capZh === null) {
        say('Please describe the changes required, or edit the caption.');
        textarea.focus();
        return;
      }
      /* The note box is already open, so the name it may still need is a
         field inside it rather than one growing out of the row behind it. */
      var name = window.ADspaceDecide.known();
      if (!name) {
        name = (who.value || '').trim();
        if (!name) { say('Please enter your name.'); who.focus(); return; }
        window.ADspaceDecide.keep(name);
      }
      /* The request and the caption edit stay open until the answer is in,
         so a failed send loses nothing typed. */
      send(post, 'changes', note, wrap, badge, name, { caption: cap, caption_zh: capZh }, function () {
        dropDraft();
        openBox(false);
        if (copyBlock) copyBlock._stop();
      });
    });
    return wrap;
  }

  /* An approval with nobody's name on it is worth nothing, so the name is a
     hard stop — but it is settled before this runs, on the page rather than
     in a browser dialog, and arrives here as an argument. */
  function send(post, decision, note, wrap, badge, reviewer, copy, done) {
    var buttons = wrap.querySelectorAll('.btn');
    Array.prototype.forEach.call(buttons, function (b) { b.disabled = true; });
    var stateLine = wrap.querySelector('.approve-state');
    if (stateLine) { stateLine.classList.remove('is-err'); stateLine.removeAttribute('role'); }
    /* The press is answered on its button (ux-audit REVIEWPAGE-5): after
       150ms, so a quick answer never flickers, the button keeps its width
       and shows the console's turning ring (js/acts.js) until the answer. */
    var pressed = wrap.querySelector(decision === 'approved' ? '.btn-approve' : '[data-act="send"]');
    var spin = setTimeout(function () {
      if (!pressed || !pressed.disabled || !pressed.isConnected) return;
      pressed.style.width = pressed.getBoundingClientRect().width + 'px';
      pressed.classList.add('is-busy');
      pressed.setAttribute('aria-busy', 'true');
      pressed.insertAdjacentHTML('beforeend', '<span class="btn-spin" aria-hidden="true"></span>');
    }, 150);
    function settle() {
      clearTimeout(spin);
      if (!pressed || !pressed.classList.contains('is-busy')) return;
      pressed.classList.remove('is-busy');
      pressed.removeAttribute('aria-busy');
      pressed.style.width = '';
      var sp = pressed.querySelector('.btn-spin');
      if (sp) sp.remove();
    }

    API.submitReview({
      token: token, postId: post.id, decision: decision, version: post.version,
      note: note, reviewer: reviewer, passcode: passcode,
      caption: copy && copy.caption, captionZh: copy && copy.caption_zh
    }).then(function (res) {
      settle();
      Array.prototype.forEach.call(buttons, function (b) { b.disabled = false; });
      /* Only the database's own ok is a decision recorded (audit F5). */
      if (!res || res.error || res.ok !== true) {
        /* Moved since the page opened: the request is kept for the reload,
           and the line carries its Refresh (RVP-3). */
        if (res && res.error === 'changed') {
          if (decision === 'changes' && wrap._keepDraft) wrap._keepDraft(note, copy);
          var line = wrap.querySelector('.approve-state');
          line.innerHTML = escapeHtml('This post was updated after the page opened. Please refresh to review the latest version.') +
            ' <button class="btn btn-sm approve-refresh" type="button">Refresh</button>';
          line.querySelector('.approve-refresh').addEventListener('click', function () { location.reload(); });
          return;
        }
        /* A refusal reads as one, and a screen reader hears it at once
           (2026-10-27, RVP-4). */
        refused(wrap,
          res && res.error === 'note_required'
            ? 'Please describe the changes required.'
            : res && res.error === 'locked' ? window.ADspaceWords.lockedLine(W, res.minutes, res.key ? W.keyLockedText : null)
              : res && /^too[-_]long$/.test(res.error || '') ? W.tooLong
              : W.notSent);
        return;
      }
      post.review = {
        decision: decision, note: note, reviewer: reviewer,
        created_at: new Date().toISOString(),
        suggested: !!(copy && (copy.caption !== null && copy.caption !== undefined ||
                               copy.caption_zh !== null && copy.caption_zh !== undefined)),
        suggested_caption: copy && copy.caption != null ? copy.caption : null,
        suggested_caption_zh: copy && copy.caption_zh != null ? copy.caption_zh : null
      };
      if (done) done();
      paintDecision(post.review, badge, wrap);
    }).catch(function () {
      settle();
      Array.prototype.forEach.call(buttons, function (b) { b.disabled = false; });
      refused(wrap, W.notSent);
    });
  }
  function refused(wrap, text) {
    var line = wrap.querySelector('.approve-state');
    line.textContent = text;
    line.classList.add('is-err');
    line.setAttribute('role', 'alert');
  }

  /* Takes the decision block itself rather than the card it usually sits in:
     while the Review Canvas is open that block is in the canvas rail, and
     `card.querySelector('.approve')` came back null there — which threw inside
     a .then and was reported to the client as "Unable to save. Please check
     your connection." over a save that had gone through. */
  function paintDecision(review, badge, wrap) {
    if (wrap && wrap.classList && !wrap.classList.contains('approve')) {
      wrap = wrap.querySelector('.approve');
    }
    if (!wrap) return;
    var state = wrap.querySelector('.approve-state');
    var approveBtn = wrap.querySelector('.btn-approve');
    var changesBtn = wrap.querySelector('.btn-changes');

    badge.className = 'badge status status-pending';
    badge.innerHTML = '<span></span>';
    var badgeWord = badge.querySelector('span');
    approveBtn.setAttribute('aria-pressed', 'false');
    changesBtn.setAttribute('aria-pressed', 'false');
    wrap.querySelector('.approve-row').classList.remove('is-settled');
    changesBtn.hidden = false;
    approveBtn.hidden = false;
    approveBtn.disabled = false;
    approveBtn.textContent = 'Approve';
    approveBtn.classList.remove('is-armed');
    changesBtn.textContent = review && review.decision === 'changes' ? 'Edit request' : 'Request changes';
    var old = wrap.querySelector('.approve-note');
    if (old) old.remove();
    /* An approved post offers no Edit text, the moment it is approved and
       not only after a reload; any other state offers it again (2026-10-20,
       RVP-1). */
    var penB = wrap._copy && wrap._copy.querySelector('.copy-pen');
    if (penB && !wrap._copy.classList.contains('is-editing')) penB.hidden = !!(review && review.decision === 'approved');

    if (!review) { badgeWord.textContent = 'Pending'; state.textContent = ''; return; }

    var who  = review.reviewer ? ' by <b>' + escapeHtml(review.reviewer) + '</b>' : '';
    /* The client pages' one clock: 12-hour, as the scripts page writes it
       (10:00 am; ux-audit REVIEWPAGE-9). */
    var when = ADspaceClock.date(review.created_at, { year: false }) + ', ' + ADspaceClock.clock(review.created_at);

    if (review.decision === 'approved') {
      badgeWord.textContent = 'Approved';
      badge.className = 'badge status status-approved is-ok';
      approveBtn.setAttribute('aria-pressed', 'true');
      // Approved is the end of the road for this post. Hide the other option and
      // let the button fill the row so the state is unmistakable.
      wrap.querySelector('.approve-row').classList.add('is-settled');
      changesBtn.hidden = true;
      approveBtn.textContent = 'Approved';
      approveBtn.disabled = true;
      /* Confirmed for the client by the team, on the client's word: their
         page names the client, the console names the colleague (the user,
         2026-10-01: "Confirm by {clientname} on {date}"). */
      state.innerHTML = review.by_team
        ? 'Confirmed by <b>' + escapeHtml((feed && feed.client && feed.client.name) || 'you') + '</b> on ' + when + '.'
        : 'Approved' + who + ' on ' + when + '.';
      autoFold(wrap);
    } else {
      badgeWord.textContent = 'Changes requested';
      badge.className = 'badge status status-changes is-changes';
      changesBtn.setAttribute('aria-pressed', 'true');
      state.innerHTML = 'Changes requested' + who + ' on ' + when + '.';
      if (review.note || review.suggested) {
        var n = document.createElement('div');
        n.className = 'approve-note';
        /* The client reads back the caption they asked for, under its own
           label, never a bare "Caption edit suggested." (ux-audit
           REVIEWPAGE-4, 2026-10-14). */
        if (review.note) n.appendChild(document.createTextNode(review.note));
        var sug = [review.suggested_caption, review.suggested_caption_zh].filter(function (x) { return x != null && String(x).trim(); });
        if (review.suggested) {
          var lab = document.createElement('span');
          lab.className = 'approve-note-label';
          lab.textContent = 'Suggested caption';
          n.appendChild(lab);
          var sc = document.createElement('span');
          sc.className = 'approve-note-cap';
          sc.textContent = sug.length ? sug.join('\n\n') : 'Your suggested caption has been sent.';
          n.appendChild(sc);
        }
        wrap.appendChild(n);
      }
    }
  }

  /* ---- A reel with its cover --------------------------------------------
     One frame, the reel's head, then Reel and Cover as the view strip with
     each half's own state in its tab, then the half on show. Both halves
     stay whole cards (their own decision, their own canvas), so nothing
     about deciding changes; the tab only chooses which one is in view. */
  function pairCard(reel, reelCard, coverCard) {
    var pair = document.createElement('div');
    pair.className = 'cardpair';
    pair.dataset.plat = MK.tint(reel);
    var head = document.createElement('div');
    head.className = 'card-head pair-head';
    head.innerHTML = '<span class="card-title">' + escapeHtml(MK.label(reel)) + '</span>' +
      '<span class="card-dims">' + escapeHtml(MK.ratio(reel)) + ' · with cover</span>';
    var tabs = document.createElement('div');
    tabs.className = 'tabrow pairtabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Reel or cover');
    tabs.innerHTML =
      '<button class="tab is-on" type="button" role="tab" aria-selected="true" data-half="0">Reel <span class="pair-chip"></span></button>' +
      '<button class="tab" type="button" role="tab" aria-selected="false" tabindex="-1" data-half="1">Cover <span class="pair-chip"></span></button>';
    reelCard.classList.add('in-pair'); coverCard.classList.add('in-pair');
    coverCard.hidden = true;
    pair.appendChild(head); pair.appendChild(tabs);
    pair.appendChild(reelCard); pair.appendChild(coverCard);
    pair.__halves = [reelCard, coverCard];
    pair.__half = 0;
    tabs.addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (b) showHalf(pair, Number(b.getAttribute('data-half')), true);
    });
    tabs.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      showHalf(pair, pair.__half ? 0 : 1, true);
      tabs.querySelectorAll('.tab')[pair.__half].focus();
    });
    syncPair(pair);
    /* A decision repaints a half's badge; its tab follows. */
    if (window.MutationObserver) {
      new MutationObserver(function () { syncPair(pair); })
        .observe(pair, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    }
    return pair;
  }
  function showHalf(pair, n, byHand) {
    pair.__half = n;
    /* The stage strip only chooses which half a pair opens on: both halves
       stay one press away, since each tab already names its own state. */
    pair.__halves.forEach(function (c, i) { c.hidden = i !== n; });
    Array.prototype.forEach.call(pair.querySelectorAll('.pairtabs .tab'), function (b, i) {
      b.classList.toggle('is-on', i === n);
      b.setAttribute('aria-selected', String(i === n));
      b.tabIndex = i === n ? 0 : -1;
    });
    if (byHand) requestAnimationFrame(remeasure);
  }
  function syncPair(pair) {
    var chips = pair.querySelectorAll('.pairtabs .pair-chip');
    pair.__halves.forEach(function (c, i) {
      var badge = c.querySelector('.badge');
      var chip = chips[i];
      if (!badge || !chip) return;
      var word = badge.textContent.trim();
      var cls = 'pair-chip ' + badge.className.replace(/\bbadge\b/, '').trim();
      if (chip.textContent !== word) chip.textContent = word;
      if (chip.className !== cls) chip.className = cls;
    });
  }

  // ---- Build ---------------------------------------------------------------
  function build() {
    document.body.classList.remove('is-plain');
    var root = $('content');
    root.innerHTML = '';
    var formats = {};
    restoring = readPlace();
    /* A set is named by its content month, its own title after it only
       where the title says more than the month (a new set is called by its
       month). One set needs no head of its own: the line over the posts
       says it, and there is nothing to fold. */
    var several = feed.batches.length > 1;
    document.body.classList.toggle('rv-one-set', !several);

    feed.batches.forEach(function (batch) {
      var section = document.createElement('section');
      section.className = 'batch';
      section.dataset.batch = batch.id;

      var head = document.createElement('button');
      head.type = 'button';
      head.className = 'batch-head';
      head.hidden = !several;
      head.innerHTML =
        window.ADspaceIcons.glyph('chevdown', 'fold-caret') +
        '<span class="batch-title">' + escapeHtml(setName(batch)) + '</span>' +
        '<span class="batch-date">' + escapeHtml(postsWord(batch.posts.length)) + '</span>' +
        '<span class="batch-progress"></span>';
      section.appendChild(head);

      var body = document.createElement('div');
      body.className = 'batch-body';

      if (batch.note) {
        var note = document.createElement('div');
        note.className = 'batch-note';
        note.textContent = batch.note;
        body.appendChild(note);
      }

      var grid = document.createElement('div');
      grid.className = 'grid';
      /* A reel and the cover made for it are one card with two tabs
         (2026-10-03: thirty reels with covers read as sixty items). Each
         half is still its own post with its own decision; the cover names
         its reel (`posts.cover_for`), and one the set does not hold stands
         alone as before. */
      var byId = {}, coverOf = {};
      batch.posts.forEach(function (p) { byId[p.id] = p; });
      batch.posts.forEach(function (p) {
        if (p.platform === 'cover' && p.cover_for && byId[p.cover_for] && !coverOf[p.cover_for]) coverOf[p.cover_for] = p;
      });
      var paired = {};
      Object.keys(coverOf).forEach(function (k) { paired[coverOf[k].id] = true; });
      batch.posts.forEach(function (post) {
        formats[MK.key(post)] = MK.label(post);
        if (paired[post.id]) return;
        var card = postCard(post, feed.client);
        var cover = coverOf[post.id];
        if (!cover) { grid.appendChild(card); return; }
        formats[MK.key(cover)] = MK.label(cover);
        grid.appendChild(pairCard(post, card, postCard(cover, feed.client)));
      });
      body.appendChild(grid);
      section.appendChild(body);
      root.appendChild(section);

      head.addEventListener('click', function () {
        // A deliberate click always wins over the automatic folding.
        section.dataset.userSet = '1';
        section.classList.toggle('is-folded');
        head.setAttribute('aria-expanded', section.classList.contains('is-folded') ? 'false' : 'true');
        if (!section.classList.contains('is-folded')) requestAnimationFrame(remeasure);
        savePlace();
      });

      // A set everyone has already signed off starts folded, so the page opens
      // on what still needs attention.
      paintFold(section, true);

      // Unless the reader had already decided otherwise before they left.
      if (restoring) {
        var was = restoring.open.indexOf(batch.id) !== -1 ? 'open'
                : restoring.shut.indexOf(batch.id) !== -1 ? 'shut' : null;
        if (was) {
          section.dataset.userSet = '1';
          section.classList.toggle('is-folded', was === 'shut');
          head.setAttribute('aria-expanded', was === 'shut' ? 'false' : 'true');
        }
      }
    });

    /* Counted once, at load: a decision made now does not move its card. */
    var counts = { pending: 0, changes: 0, approved: 0, all: 0 };
    feed.batches.forEach(function (b) {
      b.posts.forEach(function (p) { counts[stageOf(p.review)]++; counts.all++; });
    });
    var kept = restoring && restoring.stage;
    stage = kept && (kept === 'all' || counts[kept]) ? kept : counts.pending ? 'pending' : 'all';
    /* A short link naming a set (#s-{the first eight characters of its id},
       {link host}/r/…, 2026-10-12) opens on that set alone, unfolded, on
       the stage that holds its posts. The mark is then taken out of the
       address, so the reader's own choices are kept from there. */
    var named = (/^#s-([0-9a-f]{8})$/.exec(location.hash) || [])[1];
    var target = named ? feed.batches.filter(function (b) { return String(b.id).slice(0, 8) === named; })[0] : null;
    if (named) history.replaceState(null, '', location.pathname + location.search);
    if (target) {
      var own = { pending: 0, changes: 0, approved: 0 };
      target.posts.forEach(function (p) { own[stageOf(p.review)]++; });
      stage = own.pending ? 'pending' : own.changes ? 'changes' : 'all';
      var ts = document.querySelector('.batch[data-batch="' + target.id + '"]');
      if (ts) {
        ts.dataset.userSet = '1';
        ts.classList.remove('is-folded');
        ts.querySelector('.batch-head').setAttribute('aria-expanded', 'true');
      }
    }
    paintStages(counts);

    $('setLine').textContent = several ? '' : setName(feed.batches[0]) + ' · ' + postsWord(feed.batches[0].posts.length);
    /* Filter is drawn where there is something to narrow. */
    $('filterBtn').hidden = !several && Object.keys(formats).length < 2;
    $('batchFilter').hidden = !several;
    $('formatFilter').hidden = Object.keys(formats).length < 2;

    var ff = $('formatFilter');
    Object.keys(formats).sort().forEach(function (k) {
      var opt = document.createElement('option');
      opt.value = k; opt.textContent = formats[k];
      ff.appendChild(opt);
    });

    var bf = $('batchFilter');
    feed.batches.forEach(function (b) {
      var opt = document.createElement('option');
      opt.value = b.id; opt.textContent = setName(b);
      bf.appendChild(opt);
    });

    ff.addEventListener('change', applyFilters);
    bf.addEventListener('change', applyFilters);
    $('filterbar').hidden = false;
    $('stageStrip').hidden = false;
    $('qrBtn').hidden = false;
    if (window.ADspaceGuide) window.ADspaceGuide.offer('review', guide());
    paintSafeSwitch();
    watchVideos(document);

    if (restoring) {
      // A filter naming a format or a set that has since gone is dropped
      // rather than leaving the reader looking at nothing.
      if (hasOption(ff, restoring.fmt)) ff.value = restoring.fmt;
      if (hasOption(bf, restoring.bat)) bf.value = restoring.bat;
      if (restoring.safe) {
        setSafe(true);
      }
    }
    if (target) bf.value = target.id;
    applyFilters();

    feedLoaded = true;
    if (restoring && restoring.y && !target) {
      var y = restoring.y;
      requestAnimationFrame(function () {
        window.scrollTo(0, y);
        // Again once the media has sized itself, which is what moves things.
        setTimeout(function () { window.scrollTo(0, y); }, 300);
      });
    }
    restoring = null;
  }

  /* Counts approvals in a set, updates its header, and folds it once nothing is
     left to do. initial=true allows folding a set that arrived fully approved. */
  function paintFold(section, initial) {
    var cards = section.querySelectorAll('.card');
    var total = cards.length;
    var done = section.querySelectorAll('.badge.is-ok').length;
    var changes = section.querySelectorAll('.badge.is-changes').length;

    var label = done + ' of ' + total + ' approved';
    if (changes) label += ' · ' + changes + ' with changes requested';
    section.querySelector('.batch-progress').textContent = label;
    section.classList.toggle('is-done', done === total && total > 0);

    var settled = total > 0 && done === total;
    if (settled && (initial || !section.dataset.userSet)) {
      section.classList.add('is-folded');
    }
    var head = section.querySelector('.batch-head');
    head.setAttribute('aria-expanded', section.classList.contains('is-folded') ? 'false' : 'true');
  }

  /* The set folds once every post in it is settled. Reached from the decision
     block, which is in the canvas rail while the canvas is open and therefore
     inside no `.batch` at all: there is nothing to fold until it goes home. */
  function autoFold(from) {
    var section = from && from.closest ? from.closest('.batch') : null;
    if (section) paintFold(section, false);
  }

  /* The name card: the client's mark, name, handle and what waits on them,
     counted at load as the stage strip is. The bar no longer names the
     client: the card does, once. */
  var rvWho = null;
  function paintHead(f) {
    var c = f.client || {};
    var mark = $('rvMark');
    if (c.logo_url) {
      mark.className = 'rec-mark has-logo';
      mark.innerHTML = '<img src="' + escapeHtml(c.logo_url) + '" alt="">';
      var im = mark.querySelector('img');
      im.addEventListener('error', function () {
        mark.className = 'rec-mark'; mark.textContent = window.ADspaceState ? window.ADspaceState.initials(c.name) : '';
      });
    } else {
      mark.className = 'rec-mark';
      mark.textContent = window.ADspaceState ? window.ADspaceState.initials(c.name) : '';
    }
    $('rvName').textContent = c.name || '';
    var posts = 0, pending = 0;
    (f.batches || []).forEach(function (b) {
      (b.posts || []).forEach(function (p) { posts++; if (stageOf(p.review) === 'pending') pending++; });
    });
    /* What waits, said once as a sentence; the counts live in the strip. */
    $('rvMeta').textContent = pending ? (pending === 1 ? W.rvWaitingOne : W.rvWaiting.replace('{n}', pending))
      : posts === 1 ? W.rvReviewedOne : W.rvReviewed.replace('{n}', posts);
    $('rvHead').hidden = false;
    /* Who this device decides as, with Change and Forget (2026-10-08). */
    if (!rvWho && window.ADspaceDecide && window.ADspaceDecide.whoLine) {
      var EN = window.ADspaceWords.en;
      rvWho = window.ADspaceDecide.whoLine($('rvHead'), { as: EN.decideAs, change: EN.decideChange,
        forget: EN.decideForget, save: EN.decideSave, cancel: EN.decideCancel, name: EN.decideName }, $('rvHead').querySelector('.rec-id'));
    }
    var forBar = document.querySelector('.brand-for');
    if (forBar) forBar.hidden = true;
  }

  function applyFilters() {
    var fmt = $('formatFilter').value;
    var bat = $('batchFilter').value;
    var shown = 0;

    document.querySelectorAll('.batch').forEach(function (section) {
      var batchOk = bat === 'all' || section.dataset.batch === bat;
      var visibleHere = 0;
      section.querySelectorAll('.card').forEach(function (card) {
        var ok = batchOk && (fmt === 'all' || card.dataset.format === fmt) &&
          (!stage || stage === 'all' || card.dataset.stage === stage);
        card.__filtered = !ok;
        if (!card.classList.contains('in-pair')) card.hidden = !ok;
        if (ok) visibleHere++;
      });
      /* A pair shows while either half does, on a half that does. */
      section.querySelectorAll('.cardpair').forEach(function (pair) {
        var h = pair.__halves;
        var any = !h[0].__filtered || !h[1].__filtered;
        pair.hidden = !any;
        if (any) showHalf(pair, h[pair.__half].__filtered ? (pair.__half ? 0 : 1) : pair.__half, false);
      });
      section.hidden = visibleHere === 0;
      if (!section.hidden) paintFold(section, false);
      shown += visibleHere;
    });

    /* Filter says how many narrowings are on; the strip keeps the counts. */
    var on = (fmt !== 'all' ? 1 : 0) + (bat !== 'all' ? 1 : 0);
    $('filterWord').textContent = on ? W.rvFilter + ' · ' + on : W.rvFilter;
    $('stageEmpty').hidden = shown > 0;
    requestAnimationFrame(remeasure);
    savePlace();
  }

  // ---- Chrome --------------------------------------------------------------
  $('qrBtn').addEventListener('click', function () {
    var target = $('qrTarget');
    if (!target.hasChildNodes() && window.ADspaceQR) {
      window.ADspaceQR.draw(target, location.href, 190, { dark: '#1a1a1a', light: '#ffffff', level: 'H' }).catch(function () {});
    }
    $('qrModal').classList.add('is-open');
  });
  $('qrClose').addEventListener('click', function () { $('qrModal').classList.remove('is-open'); });
  $('qrModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.remove('is-open');
  });

  /* A video is cropped to its placement inside the frame. Once it goes full
     screen that crop is wrong, so drop it for as long as it is expanded. */
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
    document.addEventListener(ev, function () {
      var active = document.fullscreenElement || document.webkitFullscreenElement || null;
      document.querySelectorAll('.mk-media video').forEach(function (v) {
        v.classList.toggle('is-fullscreen', v === active);
      });
    });
  });

  $('passForm').addEventListener('submit', function (e) {
    e.preventDefault();
    passcode = $('passInput').value.trim();
    try { sessionStorage.setItem('adspace_pass_' + token, passcode); } catch (e2) { /* no storage */ }
    load();
  });

  // ---- Load ----------------------------------------------------------------
  var portalAsked = false;
  /* Back to the client portal, where a signed-in contact came from. */
  function portalBack() {
    var head = document.querySelector('.topbar .brand') || null;
    if (document.getElementById('rvPortalBack') || !head) return;
    var a = document.createElement('a');
    a.id = 'rvPortalBack'; a.className = 'backlink'; a.href = '/client/?tab=review';
    a.innerHTML = window.ADspaceIcons.glyph('chevleft') + escapeHtml(window.ADspaceWords.en.back || 'Back');
    var main = document.querySelector('main');
    if (main) main.insertBefore(a, main.firstChild);
  }
  function load() {
    if (!token && API.configured) {
      showState(W.notFound, W.notFoundText);
      return;
    }
    /* Opened by a contact signed in to the client portal (2026-11-08): no
       code is typed and decisions are made under the contact's own name. */
    if (!portalAsked && API.portalPass) {
      portalAsked = true;
      API.portalPass('review', token).then(function (pp) {
        if (pp) {
          if (pp.passcode) passcode = pp.passcode;
          if (window.ADspaceDecide && window.ADspaceDecide.sign) window.ADspaceDecide.sign(pp.name);
          portalBack();
        }
        load();
      });
      return;
    }
    API.getReviewFeed(token, passcode).then(function (data) {
      if (!data || data.error === 'not_found') {
        /* A long link from before the short keys still opens: its new key
           replaces it in the address and the page loads on that. A key
           retired by Reset link answers nothing. */
        API.movedKey('review', token).then(function (next) {
          if (!next || next === token) { showState(W.notFound, W.notFoundText); return; }
          token = next;
          var q = new URLSearchParams(location.search); q.set('k', next);
          history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
          load();
        });
        return;
      }
      /* Wrong access codes from this connection lock the link a while
         (second audit, item 4): said as a lock, never as a link unknown. */
      if (data.error === 'locked') {
        showState(W.lockedTitle, window.ADspaceWords.lockedLine(W, data.minutes, data.key ? W.keyLockedText : null));
        return;
      }
      if (data.error === 'passcode_required') {
        /* A code kept from an earlier visit that no longer opens the link
           (the team changed it) is let go, so a reload asks afresh and
           never counts the old one again. */
        var held = passcode;
        if (held) { passcode = ''; try { sessionStorage.removeItem('adspace_pass_' + token); } catch (e3) { /* no storage */ } }
        showState(W.passTitle, held ? W.passWrong : W.passText, true);
        return;
      }
      feed = data;
      // The link has proved itself: the media pass first, then the files.
      var M = window.ADspaceMedia;
      return (M && M.pass ? M.pass({ review: token, passcode: passcode || null }) : Promise.resolve()).then(function () {
        $('cover').hidden = true;
        $('clientName').textContent = feed.client.name;
        paintHead(feed);
        // The name goes in front, here and on the tags a crawler would have read
        // had it run this. Written in one place so the two cannot drift apart.
        setPageTitle(feed.client.name + ' Content Review Portal by ' + AGENCY.trading_name);
        if (!feed.batches.length) {
          showState(W.nothing, W.nothingText);
          return;
        }
        build();
      });
    }).catch(function (err) {
      console.error(err);
      showState(W.failTitle, W.failText);
    });
  }

  load();
})();
