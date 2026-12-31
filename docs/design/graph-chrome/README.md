# Graph page chrome: header, ribbon and footer (approved design)

The owner approved this design (2026-12-31). `prototype.patch` is the working version against main; `header-and-ribbon.jpg` and `footer.png` show it on real data. Build from it as it is: do not redraw it. Desktop only; no phone version.

## What the page looks like

| Area | Rule |
|---|---|
| Header (Mac app) | One edge-to-edge bar, 48 px. The window buttons sit inside it at 14 px; the tabs (Home, Graph, Learning) start after them; the host picker is on the right. No title text. |
| Ribbon | Directly under the header bar, 48 px row of 28 px controls, same 14 px edge. Left: pause, work stream picker. Right: slot squares, +N, then the − and + buttons, 8 px apart. Separated from the canvas by one line. |
| Browser / no Mac app | The header and ribbon are one floating card, 8 px in from the window, 16 px inside, same border, shadow and radius as the other floating surfaces. |
| Edit layout | One button at the top right of the canvas with a small menu (height, done, order numbers). In edit mode: Reset layout and Save layout. Frame shows whenever two or more cards are selected, in or out of edit mode. |
| Stop sign | A "+" appears on hover at the sign's place; no Stop sign tool in the bar. |
| Removed | Find, Fit, the zoom readout, the hint line, the "Slots 5 of 10" text, the Meters card and its switch, CPU. |
| Footer | A floating card at the bottom, 8 px in, 16 px inside, 56 px high. Per machine, row 1: name then its squares; row 2: its figures (load, memory, disk free). Railway has row 1 only. Units left and API credit sit at the right. Names: Dev Mac, Prod Mac, Railway. |
| Heat | No "Heat" figure and no flame. While a machine is hot, the figures that drive it (load, memory) become red pills. Their hover card shows how long it has been hot, the slots and the history. |
| Hover | A hover card shows only the hovered machine, with the app's floating look. A machine not read shows "Not read". |
| Urgent | A cell that runs an urgent fix has an accent outline. |
| Colour | Header, ribbon and footer use one grey, `#242428` (`--chrome`). Colour is only for a problem. |

## Owner rulings

Say each thing once; words over icons except the three machine figures; 12 px text floor; one spacing scale (4 px steps, 8 px from the window, 16 px inside, rows 40 or 48 px); nothing moves when a state changes; hover cards match the floating look; the page asks the owner to review nothing.

## States to check (desktop)

Calm, hot, low disk (amber under 15 percent, red at 7.5 percent or less), not read, still reading, one machine, side panel open, a 1000 px window.
