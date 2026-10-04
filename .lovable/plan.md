# Análise: .TAP com ponto zero superior direito

## Resultado da verificação
I tested the generation with a real sheet (1840 × 2740) and a hole near the top-right corner, using both the built-in Raizen post and your TURBO_DUO_DNA_ASPIRE.pp.

- **Coordinates follow the setting.** The hole at physical position X1818 Y2708 becomes **X22 Y32** in the file with the top-right zero, which is exactly its distance from that corner. With the bottom-left zero it stays X1818 Y2708.
- **Both posts** (Raizen and TURBO_DUO) emit the converted coordinates and the header line `( PONTO ZERO: SUPERIOR DIREITO )`.
- **Arcs:** mirroring both axes keeps the direction (G2 stays G2), and I/J are recalculated. This is correct and already covered by tests.
- **Nesting:** when reprocessed, pieces start from the top-right corner and turn 180° when rotation is allowed. Combined with the file conversion, each piece keeps the same distance from the machine's zero.
- **Simulation:** it converts the path back only for drawing. The readings keep the file's values.

## Problem found
- **Sheet limits sent to the post (XMIN, XMAX, YMIN, YMAX)** are calculated in the bottom-left reference, even when the zero is top-right. In the test the cut is at X22 Y32, but the post would receive X ≈ 1818 and Y ≈ 2708. TURBO_DUO and Raizen don't print these values, so today's files are correct. A .pp that uses these values in its header (which Aspire posts sometimes do) would get wrong numbers.

## Point to confirm on the machine (no code change)
- The conversion assumes that, at the top-right zero, the machine's X+ points left and Y+ points down (toward the inside of the sheet), so all values are positive. If your machine instead uses negative coordinates from that corner, tell me and I'll adjust.

## Fix
1. Calculate the post's limits from the already converted coordinates (swapping min/max when an axis is mirrored).
2. Add a full test with the top-right zero: rotated piece near the corner, hole, outer cut and arc, checking the final file values, the header line and the limits for Raizen and a Vectric post.
3. Keep Raizen byte-identical for the bottom-left zero (existing tests).

## Technical details
- `cnc-exporter.ts`: `boundsOf(ordered, cnc, sheet, origin)` applies `transformForOrigin` to each point before min/max.
- New test in `tap-origin.test.ts` using `exportSheetTap` with `sheetOrigin: "tr"`.
