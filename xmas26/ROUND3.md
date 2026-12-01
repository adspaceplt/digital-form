# Christmas board, round 3 (handover, 1 Dec 2026 16:00 UTC)

Live: build 261201.77c2 (#1692). Schema `xmas2026`, bucket `xmas2026`, function `xmas2026`,
pages `/xmas26`. Suite `tests/xmassql.js`. Read `xmas26/TEARDOWN.md` and the XMAS2026 band of
`supabase/schema.sql` first. This file is removed with round 3's merge.

## The user's decisions (through the coordinator, 15:44–15:48 UTC), to build

1. **Beat.** The tree changes on a fixed beat: `event.beat_secs`, default 3, host slider 2–6 s
   ("Each ornament stays about {18 × beat} s"). Driven by the database (pg_cron every
   second, or the TV's one call per beat if pg_cron cannot), never faster for a backlog.
2. **The 17 lower places, random and fair.** Each beat one arrival from a first-in, first-out
   queue replaces the ornament that has been on the tree longest, **in that ornament's place**
   (positions scattered, nothing climbs). With no queue, a random older drawing replaces the
   longest-shown one. `tree()` lists a drawing when it enters the tree, not when queued.
3. **The top place**: every `event.top_secs` (default 6, range 3–15) a random draw made in the
   database: first a random **guest** with at least one visible drawing (each guest an equal
   chance, 1 drawing or 100), then a random drawing of theirs. Log each pick
   (`xmas2026.top_log`: time, guest, drawing) for the host. TV: the old top drops away, the
   chosen one rises from its place and swings into the top.
4. **Reveal**: the countdown runs, then one final random draw at second zero, by the
   database, logged, is the winner.
5. **Remove Put on top** (`act` 'top' and the host menu item): nobody can set the top. Hide and
   Restore stay; a hidden drawing is never drawn.
6. **Auto-paced phones**: wait = max(host minimum `wait_secs` 10–60, active phones × beat),
   capped at 90 s; an active phone sent in the last 5 minutes. Phone counts down the live
   figure. Intake Open/Slow/Paused stays.
7. **Host readout**: beat, active phones, current wait, queue length, median send-to-TV.
   One host read every 10 s at most.
8. **Log budget** (Supabase log ingestion 0.44 of 1 GB): TV and host on Realtime, any fallback
   poll ≥ 15 s, no per-second REST calls; phones one request a send plus one config read.
9. **Suite**: the draw is random (chi-square on 1,000 simulated draws), each guest's share about
   equal, hidden drawings never drawn, no host function sets the top.
10. When pushed, send the coordinator and LT (load test, `load/xmas2026/` in the tests repo,
    not to be touched) the setting and function names with the commit.

## Open from round 2
- The 3 test receipts to ngewqr@gmail.com: need an admin's session (host › ⋯ › Send a test receipt).
- Storage: dense doodles ≈ 200 KB a drawing (512 + 256 PNG); 10,000 ≈ 2 GB > 1 GB free plan.
