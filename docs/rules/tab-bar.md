# The phone tab bar and Arrange sections (`js/admin.js`)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-22 and read before the area is changed. One place per fact, as CLAUDE.md §0.

- The phone tab bar (`#tabBar`, js/admin.js; the user, 2026-10-09): on a
  touch screen narrower than a desk (under 1024) and on any window at 640
  and under, the one media query `ADSPACE_TABBAR` (the head script, which
  sets `:root.has-tabbar` before first paint) puts the Dashboard and the sections the person chose
  (Arrange sections, below), in the order the person gave the bar, at the
  foot with More
  (`#tabMore`) opening the rest above it; with none chosen, the first four
  sections the person may open, five or fewer taking the bar whole. More lists only what the bar does
  not (`.is-tabbed`), then the rail's foot: one line of the build at the
  left, then Settings' mark and the Activity record's at the right edge
  (each named for a screen reader and on hover); at a desk the rail is
  212px and its marks take a row of their own on the sections' left edge,
  the build under them (the user, 2026-11-13: "the left panel could width
  could be smaller") (the user, 2026-10-10: "activity log can go inline with version
  code", "just activity record icons would do"; 2026-10-11: "the settings
  button to fit beside activity record as just icons same as it", "the
  rearrange tabs also next to settings"), Arrange sections' mark first. The menu toggle gives way to it; the drawer stays for a narrow desk window.
  What pops up (a docked card, a ⋯ menu, More, the confirm bar) keeps above
  it through `--tabbar-space`; every panel (a sheet, a question, search,
  the task, the finder) is a card above it inside the gutters with the
  large corner, the bar in sight under its scrim and out of reach
  (`--sheet-floor`, `--sheet-top`; the user, 2026-10-11: "every panel
  opens a card above the bar on mobile"); a field taking the
  keyboard under a finger hides it (`is-typing`), never a select, date or
  time, which opens the system's picker (a card that moved under it jumped
  back under the finger; 2026-10-15). It floats (the user,
  2026-10-11, after Instagram's): a glass pill 10px above the home bar
  inside the gutters. The chosen tab is one fill (`.tabbar-thumb`) that
  slides to it and follows a finger dragged along the bar, letting go
  on a tab opening it ("allow the selected … button to slide around left
  right"); a section More holds chooses More. The Dashboard carries a red
  dot while Waiting for you holds anything (`ADspaceAdmin.waiting(n)`, from
  `paintWaiting`; read once on sign-in, the rail's Dashboard row counting
  it too; 2026-11-13), never a profile
  photo tab (`tests/tabbar.js`, `tests/waiting.js`). It sits low, 14px
  less than the home bar's inset above the edge (`--tabbar-bottom`; the
  user: "can go abit down"), and scrolling down draws it in to its glyphs
  (`.tabbar-min`: 54px, 56px a tab), scrolling up, the page's top, More or
  a press bringing the words back; the room the page keeps clear never
  changes. The bar sits at the foot only where the page is a phone's
  (743 and under). Under a finger at 744 or wider (the iPhone Duo open
  either way up, a tablet, a touch laptop under the desk's width; the
  user, 2026-11-30: "a slim rail at the right"), and where a phone's page
  stands upright and narrower than its screen (the iPhone Duo's front
  screen, Safari's controls in a column at its right), the same bar stands
  upright at the right edge as a slim rail: `ADSPACE_TABSIDE` in the head
  script, `:root.tabbar-side`, asked again on every resize and turn,
  measured on the layout's width and never by device model, the Duo's
  front-screen shape never while pinched in. Its tabs are glyphs alone
  named for a screen reader, in the person's own order, the page keeping
  its column clear (`--tabbar-room`), More a card beside it (320px at
  most, `--tabmore-w`) and every panel opening beside it, never drawn in,
  a finger drawn down it as along it (2026-10-27: "at the right as
  portrait tabs", "just the glyphs icons"). At 744 or wider
  (`ADSPACE_TABEDGE`, `:root.tabbar-edge`) it is a column flush with the
  right edge, as Lark's (the user, 2026-12-01): its own ground, a hairline
  at its inner edge, 64px, from under the top-right corner the device's
  clock, battery and wifi cover (`--tabcorner`, 112px; `env()` does not
  report it) to the foot; nothing pressable stands in that corner (the
  head's actions and the page end clear of it, More and every card start
  below it), and the account control (`#acctWrap`) leaves the head to be
  the rail's last item, the initial in a disc, its menu a card beside the
  rail. The front screen keeps its pill 8px in, the account in its head
  (`tests/tabbar.js` at 1000 × 703, 744 × 1133 and the front screen). A mouse keeps the desk rail (its
  drawer under 1024). My Work held half a
  second opens My Work with Add task (`ADspaceOps.add`, My Work at Work;
  the user, 2026-10-11); a shorter press is a tap.
- Arrange sections (`2026-10-10-rail-order.sql`; the user, 2026-10-10:
  "mobile tab and web … both sync edits"): one order a colleague for the
  web rail and the phone tab bar alike. `#railEdit`, a mark at the rail's
  foot before Settings' (drawn with three sections or more; 2026-10-11, the
  user: "the rearrange tabs also next to settings") opens
  `#railSheet`: the rail's groups (Work, Partners, Company) as lists, a section
  dragged by its grip or moved with the arrow keys on it within its group,
  the Dashboard fixed first. Each row carries a Tab bar switch (the user,
  2026-11-22: "I want clients to be accessible straight from mobile bottom
  tab"), at a desk too, since the choice follows the person: up to three on
  (`TAB_PICKS`), any group's, a fourth refused on its row (The tab bar holds
  up to three sections. Turn one off first.). Over the rail's groups, the
  Tab bar order group lists the bar's tabs in the bar's order, the Dashboard and
  the sections on, each moved by its grip or the arrow keys as the rail's
  rows are (the user, 2026-11-22: "If I want clients to be at the middle,
  it's not possible now"): the Dashboard always in the bar, in any of its
  places; a section turned on joins the group's end, turned off leaves it;
  the rail's groups keep their own order. The bar draws exactly that order,
  More always last; the iPhone Duo's upright bar top to bottom. With none
  chosen the bar and the group read the Dashboard, then the first rows as
  they are dragged. One
  function (`tabPick`) decides the bar and the switches, so the two never
  disagree (2026-11-22: the sheet's marks, worked out apart from the sheet's
  own rows, read My Work, Content Review and Video Scripts beside a bar of
  Reports). A chosen section the person can no longer open leaves the bar,
  the others keeping their place. Reset puts the standard order and bar back
  in the sheet; Save keeps the order (`rail_order_set(p_sections)`, known
  keys once each, `bad-order`; empty is the standard), then, where it
  moved, the bar (`rail_tabs_set(p_tabs)`,
  `2026-11-22-tab-bar-order.sql`: the bar's keys in its order, the
  Dashboard's `overview` among them, known keys once each, four at most,
  `bad-tabs`; empty is the standard, as is a bar equal to it). A bar kept
  before the order (the sections alone) reads as the Dashboard first, then
  its sections in the rail's order, the migration and the page alike.
  `rail_orders` (`sections`, `tabs`) has RLS on, no policy, no grant;
  `rail_order_mine()` answers both, read once `me()` answers, a copy in
  this browser (`adspace-rail:{id}`, `{sections, tabs}`; an older copy the
  order alone) for the first paint. The page reorders the rail's own items
  (`applyRail`), and the bar follows. A section not named comes after in
  the standard order. The Activity record's Section select, the Team panel and search
  keep the standard order. Not filed in the Activity record.

## Components

Moved from DESIGN.md §4 on 2026-11-22.

| Need | Component |
|---|---|
| Moving between sections on a phone | `.tabbar` (`#tabBar`, `:root.has-tabbar`): a floating glass pill (`--tabbar-h` 60, sitting into the home bar's inset (14px less than it, 10px where there is none), inside the 16px gutters, `--line-lift` edge, `--shadow-lift`, the card at 86% over `saturate(180%) blur(20px)`, glass under a finger too) holding the Dashboard, the sections the person chose (else the first sections they may open, four in all) and More, a glyph over a short word (`TAB_WORD`: Review, Scripts, Creators, Links), 11px, `--ink-mute`; the chosen tab is one `--line-soft` thumb (`.tabbar-thumb`) that slides to it and follows a finger dragged along the bar, letting go on a tab opening it, its word in ink, never blue, never a weight; tabs share the width up to 120px each, centred beyond. The Dashboard carries the red dot (`.tabbar-dot`, `--dot-late`, named for a screen reader) while Waiting for you holds anything; My Work held down opens Add task. Scrolling down draws it in to its glyphs (54px high, 56px a tab, the words faded), as Instagram's does; scrolling up or the page's top brings them back. More opens the rail as an inset card above the bar (`--raised`, `--line-lift` edge, the large corner), holding only the sections the bar does not, then the rail's foot (the build at the left, Arrange sections', Settings' and the Activity record's marks at the right, 44px); every panel (a sheet, a question, search, the task, the finder) is a card above the bar the same way, inside the gutters with the large corner, the bar in sight under its scrim and out of reach; while the keyboard is up the bar steps away and the card takes its room. Under a finger at 744 or wider, and on the iPhone Duo's front screen (a page narrower than its screen), the pill stands upright at the right edge as a slim rail, 56px wide, 8px in, its foot on the usual floor, its tabs glyphs alone (52px each), the chosen fill sliding down it; the page keeps its column clear and More opens beside it as a card 320px at most; at 744 or wider (`.tabbar-edge`) it is a 64px column flush with the edge, `--chrome-solid` with a `--line` hairline at its inner edge, from `--tabcorner` (112px) to the foot, the account's initial in a 44px `--tonal` disc as its last item, its menu a card beside the rail |
| A colleague's own order of the sections | `#railSheet` (Arrange sections, `js/admin.js`, opened from its mark at the rail's foot, before Settings'): a `.formsheet` led by the Tab bar order group (`#roTabList`: the bar's tabs in the bar's order, the Dashboard among them, each a `.ro-row.ro-tabrow` of the glyph, the name and the grip), then the rail's groups, each an `.fsec` list of `.ro-row`s (the rail glyph, the name, its Tab bar `button.switch` under a mute Tab bar column head in the group's heading, three on at most, a fourth refused in a `.msg.err` line under its row, the grip as an icon button at the right edge, 44px under a finger); the row in hand takes `--sunk`; Save, Reset, Cancel in the foot. The rail and the tab bar follow it (`docs/rules/tab-bar.md`) |
