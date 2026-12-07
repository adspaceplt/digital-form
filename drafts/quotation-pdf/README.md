# Quotation PDF directions (mockups, 7 Dec 2026)

A branch copy of `js/quotepdf.js` drawing directions A (Refined), B (Cover and space) and C (Most minimal), steered to QR's "Apple-like, minimal and premium" by `window.__QSTYLE`, and the script that renders it. Not loaded by any page. Removed once the chosen direction is built into `js/quotepdf.js`.

    TZ=Asia/Kuala_Lumpur node drafts/quotation-pdf/render.js drafts/quotation-pdf/quotepdf-directions.js <out> main <A|B|C>
