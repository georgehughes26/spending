# Greyhounds page redesign: handover for Claude Code (10 Dec 2026)

**Goal:** restyle and restructure **only the Greyhounds page** (`src/pages/GreyhoundsPage.jsx` and `src/components/greyhounds/*`) to match George's approved mockup. The rest of the app (sidebar, other pages, global theme) stays as it is for now.

**Reference:** `design/greyhounds_mockup.dc.html` in this repo is the mockup's source. It's a Claude Design file: the markup between `<x-dc>` tags and the `renderVals()` script at the bottom show the exact layout, colours, sizes and behaviour. Read it alongside this file. It uses hard-coded sample data; the real page must use the live data the page already loads (`gh_bets`, `gh_bet365`, `gh_races`, `model_v4_test.json`, etc.).

**Rules that still apply:** results in units or £, **never percentages** (no ROI, strike rate or win %). Don't commit until George says so.

---

## 1. Look (scoped to the Greyhounds page)

Apply these as CSS variables or Tailwind classes on the page's root, so other pages are unchanged.

| Token | Value | Use |
|---|---|---|
| Page background | `#0A0B0E` | page |
| Panel | `#111318`, border `1px #1E2129`, radius 16px | every card |
| Inset tile | `#0D0F13`, border `#1E2129`, radius 10–12px | small stat boxes, row detail tiles |
| Row hover | `#171A21` | list rows |
| Divider | `#1A1D24` | between rows |
| Text | `#E8EAF0` | main |
| Muted text | `#9BA1AE` | labels |
| Faint text | `#6E7584` | column headers, axis labels |
| Accent (1u) | `#8EA2FF` (periwinkle); soft text `#B4C1FF` | selected controls, chart line, 1u pills and bars |
| 2u | `#F5B841` (amber); text `#F5C661` | 2u pills and bars |
| Profit | `#3DDC97` | positive P/L, "Won" |
| Loss | `#FF7A7A` | negative P/L, "Lost" |

- **No green section titles or bright green fills.** Green and red only mean profit and loss.
- **Fonts:** Space Grotesk 600 for headings, Inter for text, JetBrains Mono (tabular numbers) for every number. Load them from Google Fonts on this page.
- **Traps:** the real trap colours: 1 red `#E53935` / white, 2 blue `#1E66F5` / white, 3 white / black, 4 black / white, 5 orange `#F28C28` / black, 6 black-and-white stripes / red text. 28px rounded squares.
- **Pills:** status pills are rounded and tinted: Won green, Lost red, To run grey. Stake pills: 1u periwinkle tint with a thin periwinkle ring; 2u amber tint with a thin amber ring.
- **No count-up animation** on numbers (it showed wrong in-between totals before).

---

## 2. Page structure

### Title row
- "Greyhounds" (Space Grotesk, ~34px) and one muted line under it: "Model v4.1 · 40+ chance is 1 unit, 50+ is 2 units · paper bets from 10 Dec".
- On the right, a segmented control with three tabs: **Bets** (default), **All races**, **How it works**. The selected tab is a light pill (`#E8EAF0` background, dark text).
- Small "Live · prices checked HH:MM" indicator with a green dot: the time of the latest bet365 check.

### Bets tab

**a) Headline card** (left, wide) and **side column** (right) in one row; they stack on a phone.

Headline card:
- **Period switch:** "Live · since 10 Dec" (default) | "2026 test".
- **Price switch** (pill buttons):
  - Live: **bet365 · BOG** (default) | **Bookmaker SP**.
  - 2026 test: **Betfair SP** (default) | **Bookmaker SP**. (bet365 wasn't tracked in the test; Betfair SP only exists for the test.)
- Caption, e.g. "Profit at bet365 · BOG since 10 Dec".
- **One big number** (~56px mono): total units, or £ when £ is on. Green if ≥ 0, red if < 0.
- One muted line under it: live = latest settled bet in words, e.g. "Zebedee Vienna lost at Kinsley 13:11 (SP 13/8, we had 11/4)"; test = "Each month picked by a model that never saw it · every month up".
- Beside it: **Bets**, **Won**/**Settled**, **Staked**.
- **Running-profit chart** (SVG, ~190px tall): the selected price as a bold periwinkle line with a light fill under it, the other price as a faint grey line, and a dashed zero line. Live: one point per settled bet in order. Test: one point per month. Hovering a point shows "Label · +X running total" above the chart.

Side column:
- **Next bet card** (subtle blue-tinted gradient `#1A1F33 → #111318`, border `#2A3150`): a **live countdown** (h m s, ticking every second) to the next bet that hasn't run, with trap, dog, time, track, stake and its bet365 price.
- **Today card:** bets, units, how many priced (e.g. 7/8), and the **£ switch**. It's a toggle pill: "Units · off" or "£10 a unit · on". The £ per unit is the existing "£ a unit" setting. When on, every P/L and stake on the page shows in £.

**b) Today's bets card**
- Header: "Today's bets" (or the day's date) and the **day picker** on the right (existing day navigation, restyled as small buttons).
- **Totals row directly under the header:** six inset tiles in one row (wrapping on a phone): **Bets**, **Staked**, **Settled** ("1 of 8"), **Won**, **P/L at bet365**, **P/L at SP**. 20px mono values; the P/L values green or red.
- Column headers (faint, 12px): Time · Bet · Chance · Units · bet365 · Bookmaker SP · Result · P/L.
- **Rows:** races still to run first, with **no heading**; then a **"Settled · N" heading** and the settled bets. Each row, all vertically centred:
  - time (mono, bold);
  - trap square;
  - dog name (bold) with "Track · grade distance" muted under it;
  - **chance:** a thin bar (6px) with the number beside it on the same line, the bar coloured by stake (periwinkle for 1u, amber for 2u);
  - stake pill (1u / 2u);
  - bet365 first price (just the price, or "—");
  - bookmaker SP (just the price, **for winners and losers**, or "—" until it's known);
  - status pill;
  - P/L in units or £, green or red ("—" until settled).
- **Click a row to expand** it (`aria-expanded`). It shows four inset tiles: **bet365 (first price)** with the time first seen, **Bookmaker SP** marked provisional or official, **Winner**, **Stake**. Only one row is open by default (none is fine).
- Don't show the small "first seen" or "bet365 on the day" notes in the row itself; they're only in the expanded detail.

### All races tab
This replaces the current Picks view as a secondary tab.
- Header "All races today", with a muted summary: "119 races · 28 run, model won 6 · 8 bets".
- **Search box** (dog or track) and **filter chips**: All · Bets only · Finished · To run.
- Column headers: Time · Model's pick · Chance · Winner · Result.
- Rows like the bet rows: trap, dog (with "· 1u bet" / "· 2u bet" if it's one of ours), track line, chance bar with the number beside it (bar coloured by stake for our bets, grey `#5B6275` for the rest; "–" for skipped races), winner ("T4 Unknown Daisy"), status pill (Won, Lost, To run, Skipped).
- **Show more** button, 30 rows at a time.
- Drop the old "Opened" column (nothing fills it now), and the empty Favourite / Racing Post / "Bookmaker SP or Betfair SP" cards. Keep the existing favourite and Racing Post data for later if you like, but don't show empty cards.

### How it works tab
- Three cards in a row: **The rule**, **The prices**, **The model**. Copy is in the mockup. The prices card says bookmaker SP shows for every bet, won or lost (bet365 on the day, GBGB official next morning), and that Betfair SP appears only in the 2026 test.
- **The 2026 test, month by month:** a table from `model_v4_test.json` with Month, Bets, Won, Staked, Betfair SP (with a small periwinkle bar scaled to the best month) and Bookmaker SP (green or red), and a bold **All** row: 3,393 · 1,673 · 4,051 · +990.60 · +300.40.

---

## 3. Remove from the page
- **Betfair SP from everything live:** tiles, columns, chart line, day-by-day. Keep it only in the 2026 test.
- The long explanatory paragraphs at the top of each view; they move to How it works.
- The old three equal "At bet365 / At Betfair SP / At bookmaker SP" tiles; the headline card replaces them.
- All percentages, including "31%" chance formatting; show chance as a plain number like "31".

---

## 4. Phone width
- The headline card and the side column stack.
- The totals tiles wrap 2 or 3 to a row.
- Bet rows wrap: time, trap and dog on the first line; chance, stake, prices, status and P/L on a second line.
- The tab control and the price switch wrap rather than overflow.

---

## 5. Data notes
- **Live chart series:** cumulative P/L over settled live bets, in race order, for bet365 (BOG) and for bookmaker SP.
- **Settled bets on the day are provisional:** say so in the expanded detail, not in the row.
- **Countdown:** the next bet that hasn't started, by UK time; when none are left, show "All of today's bets have run".
- **The "priced" count** is bets with a bet365 price out of today's bets.

When it's built, check it at desktop and phone widths, then tell George what to look at.
