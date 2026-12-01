# Christmas board: unslop audit and direction (2026-12-01)

Scope: the `xmas26/` phone pages (start, draw, sent, before the party, closed),
the TV screen (countdown, tree, reveal) and `xmas26/mine`. The host console is
out of scope. Audited on build 261202.05de with stubbed data: phone at 390×844,
TV at 1920×1080 and 1280×720. Screenshots: https://claude.ai/artifact/3Wqeh3bKPpzYH85VEuHgCa
(private; the owner shares it).

**Verdict: light slop.** Polish mode: fix the list, keep the palette, type,
layout, gold, snow and tree. **Status: waiting on the user's OK. No edits made.**

## Fixed by the user (do not reverse)
Red radial ground (`#a3262d` → `#7f171d` → `#5a0e14` → `#430a0f`) with H4's
drifting light; metallic gold with its sheen; snow and the drift; the tree of
18 ornaments and the star; 14 pens and 5 ornament grounds; left-aligned TV
panels; the rotating titles (countdown teasers never hint at drawing); the
thermal-receipt email; no illustration cut-outs.

## Audit
| # | Where | Sign | Fix |
|---|---|---|---|
| 1 | Reveal (`screen.css` `.sc-ring`) | The ring sits ~47px below the winner's ornament and its 1.25 end scale crosses "The winner" and the name | Centre the ring on `.sc-windisc`; end the scale at about 1.1 |
| 2 | TV tree (`screen.js` `lines`) | The trunk path `M470 744 …` shows as a stray bracket over the bottom-centre ornament, across the lowest garland | Drop the trunk, or draw it under the drift below the last row |
| 3 | TV (`.sc-sky` z 5 over `.sc-side` z 6 in a scaled board) | Snow paints over the title, timer labels, QR and figures | Put the snow canvas under the side panel's words and QR, or keep flakes off the QR box |
| 4 | TV countdown (`#qrWait`) | The empty dashed box with a star reads as a placeholder | Remove it (the date and timer carry the panel) or make it the solid gold star alone, no box |
| 5 | Phone draw (`#grounds`, `#swatches`) | 5 grounds and 14 pens read as one 19-swatch wall; white twice side by side; the two rows read the same | Set the grounds apart: smaller discs, 16px more space, drawn as ornament rings (no colour change) |
| 6 | Phone start, draw, mine | ~150px empty band above the button at 844 tall | Centre the content in `.ph-main`; let the canvas grow to `min(300px→340px, width)` where there is height |
| 7 | Motion (`.slot` `wait`, `.star` `glow`) | Looping opacity pulse on the empty places; a breathing glow on the star | Hold the places still at .5; a steady star glow. Keep the twinkle and the sheen |
| 8 | Halos (start disc, `.ph-sentdisc`, `.sc-windisc`) | Gold blur of 30 to 80px | Keep the 2 to 3px gold ring and a soft neutral shadow; the top ornament keeps its glow (it marks the top) |
| 9 | Countdown (`drawTimer`) | Days zero-padded ("03 Days") | Days unpadded; hours, minutes and seconds padded |
| 10 | TV ornaments (`.bb` transition) | Animates left, top and width | Suggestion only before the party: move by transform |

## Direction
- **Product:** a party-night game. Guests draw an ornament on their phone and hang it on one shared TV tree; one is drawn the winner.
- **Character:** festive, warm, handmade.
- **World:** a red room at night, a lit tree, brass caps, felt-tip on cream card, snow at the window.
- **Moments:** the tree of guests' ornaments; the winner's ornament at the reveal; on the phone, the round canvas.
- **Signature:** the gold cap and hook every drawing hangs from, used everywhere and nowhere else.

## After the OK
H4 (session_01RVzkaPbeVojYeyE2SmN7TE) is editing `xmas26/screen*` and the
phone styles: merge `main` in after H4 merges, before editing those files.
Then `node tests/affected.js --run` plus `xmassql` and `xmashost`;
screenshots at 390 and 1920; `/copy-review` on the changed words; merge;
confirm the Pages deploy job; report the build as `{YYMMDD}.{last 4}`.
The tests repository (`adspaceplt/digital-form-tests`) must be attached first
(`add_repo`); it was not in this session.
