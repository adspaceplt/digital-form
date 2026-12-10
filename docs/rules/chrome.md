<!-- triggers: css/ js/ admin/ client/ creators/ creator/ review/ script/ verify/ card/ quote/ details/ feedback/ supplier/ careers/ demo/ index.html 404.html docs/PAGE-TEMPLATE.html img/ js/file-sw.js -->
# Pages, chrome, boot (CLAUDE.md §2)

Moved whole from `CLAUDE.md` §2, which keeps a one-line pointer here; read whole before changing a page's head, bar, foot, cover, favicon or share card, the console's boot, its worker, the build line, or adding a page.

- `js/chrome.js` is the only header and footer.
  - The mark comes from `brandLogo`, the kicker from `data-kicker`, the actions
    from `data-actions` (`lang`, `qr`, `push`).
  - Footer: left `© {year} ADSPACE PLT. All Rights Reserved.`; right `Terms of
    Service` → https://adspacestudios.com/legal/policies.
  - The footer is drawn with the header and sits last from the first paint
    (`.portalfoot { order: 1 }`). It moves to the end of body once the page is
    parsed. It is hidden while it precedes an open console.
  - A client page's bar reads left to right bell, sign out, 中文 (the page's
    own controls go in just before `#langToggle`), all one tonal family of
    one height and corner; the client portal's bar is sign out, 中文: no
    bell and no notifications there (the user, 2026-11-25). On a phone the name the page is for takes two
    lines, its label over it (`.brand-for-label`); under 400px the label goes
    (kept for a screen reader) and the name stays, ending in an ellipsis
    only where it cannot fit (the user, 2026-11-27, option A).
- A page's content is the centred `.shell` (1240 at most) under a bar and foot that run on the 24px gutter; a colleague's tool page behind `js/gate.js` (/pos/, /scan/) is `.shell.shell-tool` and runs on the bar's gutters at every width (2026-12-06).
- Nothing moves after first paint.
  - The mark's ratio is kept in `localStorage` `adspace-logo-ratio` and drawn at
    that ratio (`aspect-ratio: auto R`).
  - On a first visit `.brand.is-waiting` hides the brand until the mark loads or
    fails (at most 2.5s). `ADspaceChrome.mark()` reserves the rail's mark the
    same way.
  - `data-boot` from the head script (off an `sb-*-auth-token` key; removed by
    `gate()` or a 4s timeout) paints signed-out white and signed-in without a
    sign-in bar.
- `.topbar .brand-logo` is `flex: 0 0 auto; max-width: 60vw`, because Safari
  drew it 0px wide. Safari cannot run in the sandbox; the user confirms on an
  iPhone.
- `loadMe` asks `me()`, the business figures, the system accounts, the VIC
  clients and the departments at once, never one after another
  (2026-10-26); a `me()` asked again after a session refresh asks the VIC
  clients and departments again under it.
- The console fetches a section's scripts on first ask (ON DEMAND,
  2026-11-22): a section script is never a tag of `admin/index.html` but a
  line of its `#lazyScripts` (address with `?v=`, `first` what it reads as
  it loads, `uses` what it calls; `tests/lazy.js`; a script is added only
  once its `first` have run, so a failed fetch leaves those after it to be
  fetched again, 2026-11-24); `showSection` draws
  `#consoleBoot` until `sectionJs` is held, leaving the address alone; an
  always-loaded script calling a listed global asks `ADspaceAdmin.need`,
  `needThen` or `whenSection` first, and what it decides before any section
  draws (who may open a section, a record's address) and what it does for
  every section (a ⋯ shut on a press elsewhere) is its own, never a listed
  script's (2026-11-22: Content Review read `example-gardens` as an id
  and Analytics left the rail, crm.js and analytics.js not yet fetched).
- The on-demand loader is `js/chrome.js`'s, one copy (`ADspaceChrome.need`, `needHeld`, `needThen`; admin's
  wrappers call it), a script that did not arrive asked once more before the section says the connection failed (2026-12-09): a client page lists a script it uses only at a press (the PDF scripts) in its own
  `#lazyScripts`, warmed where the Download is drawn so the press opens its tab at once (iOS), awaited at
  the press only as a fallback; `js/demo.js` is written only while a demo is held (`ADSPACE_DEMO` or
  `localStorage` `adspace-demo`); a rule only the console meets lives in `css/console.css` (2026-11-27).
- The console boots as `.console.is-booting`: its own shell and rail with the
  contents hidden and a skeleton (`#consoleBoot`) until `me()` answers.
  `applyAccess()` removes it. A refused team row goes to Access denied; a
  `me()` that errors is asked again once after `refreshSession()`, and an
  error still standing reads Unable to load with Try again, never a console
  drawn with no access read. Never draw the client pages' bar in its place.
- `/`, the front door: `docs/rules/front-door.md`.
- The favicon on every portal page is the ADspace wordmark in Optima on white
  (never the monogram): `/favicon.ico` (16, 32, 48), `img/favicon-{48,96,192}.png`,
  `img/apple-touch-icon.png` and `img/icon-512.png`. A link sent to a
  client or a creator (`review/`, `creators/`, `creator/`, `script/`,
  `client/`, `verify/`, `quote/`, `details/`, `feedback/`, `supplier/`, `careers/`) names no share image, so WhatsApp reads it as its
  title and address as it does a Google Drive link (`twitter:card` summary;
  the user, 2026-10-12, `tests/seo.js`); the console and the namecard keep
  `img/share-1200.png` (1200×630, `summary_large_image`): the wordmark in
  Optima over Digital Portal in Slate Regular, on white. No icon
  hangs on the CDN.
- Only `/` may be listed: every other page carries noindex, `robots.txt`
  disallows nothing (a blocked page's noindex cannot be read), and
  `sitemap.xml` names `/` alone (`tests/seo.js`).
- `404.html` is the portal's cover:
  - English only, white, the cover family's own type and glyph (a document
    with a question mark);
  - Visit website and Contact support (its envelope) as tonal halves, no
    Client sign-in (the user, 2026-11-22); the portal's foot as static markup;
  - no `noscript` redirect.
  - The front door and the 404 are in the uxaudit walk.
- One `.cover` for every full-page state (no link, bad link, access code,
  closed, confirmed, nothing to review, access denied, the console's
  sign-in, a quotation waiting for the team), drawn as the cover family
  (DESIGN.md §4 Full-page state), with the same words on
  every client page (`js/words.js`). Where the browser holds a sign-in (the console, the
  client portal), every cover ends Reference {code}, the sign-in's code as a
  colleague's Devices block cuts it (`ADspaceAPI.sessionCode()`: the access
  token's `session_id` claim, no request; `sessionShort`, the one cut, Devices
  too), drawn by one watcher in `js/maintenance.js`; signed out, or on a
  public page (/verify/, /quote/, a link's page) whatever the browser holds,
  no line; never the token (`tests/covers.js`).
- The console's sign-in page and every cover are white to the edge
  (`body.is-plain`); the grey frame is the signed-in console's alone (the
  user, 2026-11-13: "fully white would be ok"). Client pages stay as they
  are, never v3 (the user, 2026-11-13).
- The confidentiality line (`#confLine`, `.confline`, the console's alone,
  never a client page): the first thing in `admin/index.html`'s body,
  signed in and out, 12px mute words after the lock on the page's own
  ground, no bar, scrolling away; at a desk the rail rises beside it and it
  centres over the sheet, signed in the whole 36px band over the sheet (its
  words 12px from the top and from the sheet) (the rail keeps the window's height, `tests/rail.js`);
  words `ADspaceWords.line.confidential(agencyName)` / `confidentialShort`
  under 640px, English in every language setting (the user, 2026-11-27).
- Malaysia's clock (`js/chrome.js`, 2026-10-12; the user: "this entire
  portal should follow the timezone of malaysia"): a device whose clock is
  not GMT+8 (Malaysia and Singapore share it) is told on every page that
  loads `chrome.js`, under its bar (`#tzBar`, `.tzbar`, the warn ground led
  by the amber dot; in the console's column, edge to edge under a client
  page's bar): Time zone difference detected: this device is on GMT+9
  (Asia/Tokyo). The portal follows Malaysia time (GMT+8)., in Chinese after
  the 中文 switch; its × hides it for the visit (`adspace-tz-hide`). An
  automated browser is not told unless it sets `window.__tzBar`
  (`tests/tzbar.js`).
- Every page carries `viewport-fit=cover`. Sheets, feet, the confirm bar, the
  console body and the rail pad by `env(safe-area-inset-*)`; a client page's `.topbar` and the console's `.console-head` (and the console's `.confline` above it) pad their top by the top inset, and a sticky
  block under either adds the inset to `--head-h` (`tests/backup.js`).
- On iOS alone, `js/chrome.js` adds `maximum-scale=1` (stops the focus zoom,
  keeps pinch).
  - Never on Android.
  - Never `user-scalable=no`.
- Under a coarse pointer `.console-head` takes `--chrome-solid` with no
  backdrop filter, because Safari colours the status bar from an opaque bar.
  A client page's `.topbar` is opaque there too (`--chrome-solid`;
  its glass, kept 2026-10-10, read grey behind the status bar on 2026-11-14),
  the root painted `--card` so the status bar takes white, never the grey page. The console's root
  is painted `--chrome-solid` under a finger too: WebKit colours the status
  bar from the root's background, never the head (2026-11-14). The `theme-color` meta follows the console's own theme (the head script
  and `wearTheme()`); client pages are white.
- A plain console page (sign-in, its code step, every cover, the
  whole-screen Upgrade, `admin/offline.html`) is one ground from the
  browser's toolbar down: its bar, its root and the `theme-color` meta take
  `--card` in both themes; the signed-in console's meta is the frame
  (`--frame`) in light and `--chrome-solid` in dark (the user, 2026-11-27),
  the head script and `wearToolbar()` alike, set from
  the tokens by `wearToolbar()` on every `is-plain` or `is-maint` change,
  both ways (2026-11-25, `tests/covers.js`).
- The bar is two families: the console's `.console-head` (`css/console.css`)
  and every client page's `.topbar` (`js/chrome.js`, `css/portal.css`), one
  height, `--head-h` (64 at a desk, 56 on a phone), the console's signed-in
  head too; no page sets its own (the user, 2026-11-21); a
  change to one is checked on the other in the same push (2026-11-14: the
  status bar fixed on the console reached the client pages a release later).
- Every scroll a page makes to a block lands under the bar:
  `ADspaceChrome.underHead(el, above)`, its room the root's
  `scroll-padding-top` (`css/portal.css`: `--head-h`, the top safe area and
  12px), never an offset typed or measured in a script and never a
  `scroll-margin-top` of a section's own (`tests/underhead.js`).
- The console is a PWA:
  - `admin/manifest.webmanifest`, with scope and start `/admin/`;
  - wordmark icons in `admin/icons/`.
  - iOS draws a launch picture before the page's first byte
    (`apple-touch-startup-image`, `admin/launch/`): the wordmark over
    Digital Portal on white or the dark ground, one a device size and
    orientation, dark lines first; a size with no exact match is a blank
    screen, so a new device is added through `tests/launch-build.js`
    (`tests/launch.js`). iOS takes it when the app is added to the Home
    Screen.
- The phone tab bar (`#tabBar`): `docs/rules/tab-bar.md`.
- Arrange sections (`#railSheet`): `docs/rules/tab-bar.md`.
- Settings (`?s=settings`, `js/settings.js`): `docs/rules/settings.md`.
- `admin/sw.js` keeps `offline.html` and the wordmark for a page load that
  failed, and every same-origin file whose address carries `?v=`
  (`adspace-console-assets`), answered from the store first, one copy a
  file, the copy under an older stamp let go when the new one is stored
  (2026-10-26: a reopen after ten minutes asked the server about 69 files).
  The page itself always goes to the network (navigation preload on), and
  an unstamped file is never kept, nor one carrying the repository's
  placeholder (`?v=dev`, served unbuilt). The stamp is the file's own
  content, written by the Pages build (`.github/stamp.js`, 2026-11-27), so
  a file keeps its stamp, and its stored copy, until its bytes change. It also holds a
  PDF the console drew, for an hour, at `/admin/file/` (`js/file-sw.js`,
  `adspace-files`; see `ADspaceDocs.save`). `client/sw.js` holds that
  alone, at `/client/file/`, registered by `js/portal.js`. A failed
  registration is silent.
- The rail's foot names the build with Settings' and the Activity record's marks (`#appVersion`,
  `.appver`, 11px mute): `{YYMMDD}.{commit}`, the deploy's day in
  Malaysia and the first four of the merge commit's hash (`dcd08c6` reads
  `dcd0`) as one token (`261006.b43a`; the user, 2026-10-06: short, but which
  build; 2026-11-17: shorter; 2026-12-03: the first four, read at a glance), read from
  `/version.json` (its name and hover hold all seven characters), which the Pages build writes through Jekyll
  (`site.github.build_revision`, `site.time`); never typed by hand. Read raw
  (no build) or missing, the line is hidden (`tests/appver.js`). The line is
  Refresh app (the user, 2026-10-12): a button drawn as its words (no box,
  no underline, the mute ink, the soft ink on hover), the line's height its
  target, named `Refresh app, {build}` for a screen reader and on hover; the
  account menu holds no Refresh app.
- Screen check (`js/screencheck.js`, on demand; 2026-11-30): five presses on the build line within three seconds open a hidden panel of the device's viewport, screen, safe-area, display-mode, pointer and tab-bar figures, live, with the layout viewport outlined, each safe-area inset banded and a tick every 50 points on the top and right, Copy and Close; the refresh waits 800ms after each press so a run of presses never reloads (`tests/screencheck.js`). A layout for a device nobody here holds is built from its figures, never a photo.
- Refresh app (the build line):
  - it unregisters the console's own worker (`/admin/`) and empties its own
    caches (`adspace-console-*`, and `/admin/file/` in `adspace-files`),
    never the creator's, the selection page's or the client portal's
    (audit F7, 2026-10-10);
  - it never touches localStorage, IndexedDB or the sign-in;
  - notifications survive it: the next load subscribes again without asking
    (`ADspacePush.heal`, off the `adspace-push:{scope}` flag).
- The latest build (`#buildBar`, Require latest version): `docs/rules/portal-notices.md`.
- Pull to refresh works only in the installed app, and only on a list with no
  record, sheet or menu open.
- Page availability (`js/maintenance.js`): `docs/rules/portal-notices.md`.
- Announcements (`js/announce.js`): `docs/rules/portal-notices.md`.
- Notices (`js/notice.js`): `docs/rules/portal-notices.md`.

- Public holidays (`public_holidays`): `docs/rules/settings.md`.
- `xmas26/` (the party's board: the phone at `/xmas26/`, `screen/` for the TV's own browser, `host/` for the event admin on the portal's session, `mine/` for a guest's downloads) is a one-off event package outside the portal's page machinery (XMAS2026, 2026-12-01; removed whole by `xmas26/TEARDOWN.md`): its own sheets, scripts and `config.js`, `js/config.js` alone of the portal's, its data in the schema `xmas2026` and the bucket `xmas2026`; no `js/chrome.js`, no Page availability entry, no rail entry, not in the uxaudit or matrix walks; every guard still reads it.
