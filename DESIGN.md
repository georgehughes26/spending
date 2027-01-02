---
name: George
description: One dark, calm place for money, reselling, health and betting, dressed as a matchday programme.
colors:
  floodlit-navy: "#0a0f1c"
  panel-navy: "#111829"
  inset-navy: "#0d1324"
  hover-navy: "#18213a"
  card-edge: "#222c44"
  row-divider: "#1b2439"
  control-edge: "#2e3a58"
  cream-ink: "#f4eee2"
  soft-cream: "#d8d3c8"
  muted-slate: "#a6aec2"
  faint-slate: "#7c85a0"
  money-sky: "#59b7ff"
  money-sky-soft: "#9ad2ff"
  resale-gold: "#f3b63f"
  resale-gold-soft: "#f8cf7a"
  health-violet: "#b794ff"
  health-violet-soft: "#d2bdff"
  betting-orange: "#ff7a45"
  betting-orange-soft: "#ffa47f"
  social-pink: "#ff6bd6"
  social-pink-soft: "#ffa6e6"
  profit-green: "#46d39a"
  loss-red: "#ff6470"
  todo-amber: "#f5b841"
  trap-1-red: "#e53935"
  trap-2-blue: "#1e66f5"
  trap-3-white: "#f4f5f7"
  trap-4-black: "#111111"
  trap-5-orange: "#f28c28"
  trap-white-number: "#ffffff"
typography:
  figure-hero:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "96px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.005em"
    fontFeature: "tnum"
  figure-plate:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "88px"
    fontWeight: 800
    lineHeight: 0.95
    fontFeature: "tnum"
  figure:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "72px"
    fontWeight: 800
    lineHeight: 0.95
    fontFeature: "tnum"
  figure-countdown:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "64px"
    fontWeight: 800
    lineHeight: 0.95
    fontFeature: "tnum"
  figure-phone:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "58px"
    fontWeight: 800
    lineHeight: 0.95
    fontFeature: "tnum"
  page-title:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "52px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "0.005em"
  page-title-phone:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "44px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "0.005em"
  stat:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "32px"
    fontWeight: 800
    lineHeight: 1
    fontFeature: "tnum"
  stat-phone:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1
    fontFeature: "tnum"
  wordmark:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1
  card-title:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.005em"
  tile-figure:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.1
    fontFeature: "tnum"
  nav:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.3
  body:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  body-small:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Sofia Sans Extra Condensed, Sofia Sans, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  caption:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.2
  micro:
    fontFamily: "Sofia Sans, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1
rounded:
  bar: "3px"
  field: "8px"
  button: "10px"
  tile: "12px"
  card: "16px"
  pill: "9999px"
spacing:
  card-phone: "20px"
  card-tight: "22px"
  card: "24px"
components:
  plate:
    backgroundColor: "{colors.money-sky}"
    textColor: "{colors.floodlit-navy}"
    rounded: "{rounded.card}"
    padding: "24px"
  card:
    backgroundColor: "{colors.panel-navy}"
    textColor: "{colors.cream-ink}"
    rounded: "{rounded.card}"
    padding: "24px"
  button-main:
    backgroundColor: "{colors.money-sky}"
    textColor: "{colors.floodlit-navy}"
    rounded: "{rounded.button}"
    padding: "0 16px"
    height: "40px"
  button-main-hover:
    backgroundColor: "{colors.money-sky-soft}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.muted-slate}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "40px"
  field:
    backgroundColor: "{colors.floodlit-navy}"
    textColor: "{colors.cream-ink}"
    rounded: "{rounded.field}"
    padding: "0 12px"
    height: "44px"
  segment-on:
    backgroundColor: "{colors.money-sky}"
    textColor: "{colors.floodlit-navy}"
    rounded: "7px"
    height: "36px"
---

# Design System: George

## Overview

**Creative North Star: "Matchday"**

Each area of the app wears its own kit colour, the way a club wears its shirt, and the one number that matters on each page is set like a shirt number: huge, condensed, on a solid plate of that colour. Money is sky blue, Reselling is gold, Health is violet, Betting (Bet Tracker, Greyhounds, Horses) is orange, and Social is pink. Everything else sits quietly on floodlit navy in warm cream type, so the plate is the first thing you read and the panels below are where you work.

The world is colour and type only. There are no crests, pitches, badges or programme ornaments: George turned down themed "metaphor worlds" in August, and Matchday stays on the right side of that line by keeping its references to the kit colour, the shirt-number figure and the programme-style condensed capitals. Density is that of a working tool: panels of figures, lists and small charts, scanned daily on a phone and a laptop.

**Key Characteristics:**
- One solid kit-colour plate per page, carrying the headline figure in navy.
- Condensed black capitals for page titles, card titles, labels and big figures; a plain humanist sans for everything you read.
- Floodlit navy ground with cream ink, never pure white on pure black.
- Area colour is inherited, not chosen per element: the page says which area it is, and every accent follows.
- Flat surfaces separated by tone and hairline edges; no shadows at rest.

## Colors

A deep, slightly blue navy ground, warm cream type, and five saturated kit colours that each own one area of the app.

### Primary
- **Money Sky** (money-sky): the Dashboard, Data Entry and Settings kit, and the default accent. Its soft partner (money-sky-soft) is the hover state and the lighter line in charts.

### Secondary
- **Resale Gold** (resale-gold): the Reselling kit, with resale-gold-soft for hover.
- **Health Violet** (health-violet): the Health kit, with health-violet-soft for hover.
- **Betting Orange** (betting-orange): the kit for Bet Tracker, Greyhounds and Horses, with betting-orange-soft for hover and for 1-unit stakes beside 2-unit stakes.
- **Social Pink** (social-pink): the Social kit (Footy Sketched on TikTok, YouTube and Instagram), with social-pink-soft for hover. A magenta-pink, chosen on 2 January 2027 to stay clear of Loss Red by hue and of Health Violet by warmth. On its plate, platforms are told apart by navy tones with their names beside them, never by colour alone.

### Tertiary
- **Profit Green** (profit-green): a profit, a target hit, a completed sale.
- **Loss Red** (loss-red): a loss, a target missed, an error, a destructive action.
- **To-do Amber** (todo-amber): something waiting for George (payments to sort, results due). It sits close to Resale Gold on purpose and is always paired with words, never used as a kit colour.
- **Trap colours** (trap-1-red to trap-5-orange, with trap-white-number): the real greyhound racing jackets, used only on trap squares. Trap 6 is black and white stripes with a red number. These are fixed by the sport, not by the theme.

### Neutral
- **Floodlit Navy** (floodlit-navy): the page, input fields, and the type on every plate and filled button.
- **Panel Navy** (panel-navy): every card. **Inset Navy** (inset-navy): boxes and segmented controls inside a card. **Hover Navy** (hover-navy): row and menu hover, and the active menu item.
- **Card Edge** (card-edge) outlines cards; **Row Divider** (row-divider) separates rows; **Control Edge** (control-edge) outlines buttons, pills and fields.
- **Cream Ink** (cream-ink) for headings and figures, **Soft Cream** (soft-cream) for secondary text, **Muted Slate** (muted-slate) for labels and notes, **Faint Slate** (faint-slate) for axis text, timestamps and placeholders.

### Named Rules
**The Kit Rule.** An area's colour comes from where you are, not from the element. Pages set their area once; buttons, selected segments, chart measures and plates inherit it. Never hard-code a kit colour on a component that could appear in another area.

**The One Plate Rule.** Each page gets at most one solid kit-colour plate, behind its headline number. A second plate, or a panel tinted with kit colour, dilutes the shirt.

**The Words-Too Rule.** Green, red and amber always come with a sign, a word or an icon (+£11, "lost", "Result due"), because amber and gold, and the kit colours on plates, can't carry meaning alone.

## Typography

**Display Font:** Sofia Sans Extra Condensed (with Sofia Sans as fallback)
**Body Font:** Sofia Sans (with system sans)

**Character:** The condensed face is the shirt number and the programme masthead: tall, tight, confident capitals. Sofia Sans underneath is plain and friendly, so the reading text never competes with the figures. They are one family, so the two voices agree.

### Hierarchy
- **Figures** (800, line-height 0.95, tabular), in five steps by how much the number owns the page:
  - figure-hero: 96px desktop, 72px phone. The Dashboard's spent so far.
  - figure-plate: 88px desktop, 64px phone. Reselling's profits.
  - figure: 72px desktop, 58px phone. Headline figures off the plate (betting P/L, weight).
  - figure-countdown: 64px. The next-bet countdown and the pending stake.
- **Page title** (800, 44px phone, 52px desktop, line-height 0.95, capitals): one per page.
- **Card title** (800, 26px, line-height 1, capitals): the name of each card.
- **Stat** (800, 28px phone, 32px desktop, tabular): the supporting figures beside or below the headline.
- **Tile figure** (Sofia Sans 600, 22px, tabular): numbers in small tiles.
- **Wordmark** (900, 30px sidebar, 26px phone header, 28px sign-in).
- **Nav** (500, 15px): sidebar items.
- **Body** (400-600, 14px, 1.5) and **body-small** (13px): descriptions, rows and notes. 13px is the working size for dense rows and notes. Descriptions stay under about 70 characters a line.
- **Label** (700, 14px, 0.06em tracking, capitals, condensed): small card labels such as Pending, Next bet, Results.
- **Caption** (600, 11px) for phone tab labels and chart ticks, and **micro** (700, 10px) for calendar cells and badges.

### Named Rules
**The Shirt Number Rule.** Big figures are condensed, extra-bold and tabular. Numbers in rows and tables stay in Sofia Sans with tabular figures, so columns line up and only the headline shouts.

**The No Costume Rule.** No monospace anywhere. Numbers get tabular figures, not a typewriter face.

## Layout

A fixed 256px sidebar on desktop (wordmark, then one menu item per page with its icon in that page's kit colour), and an eight-tab bottom bar on phones. There the Dashboard's tab is called Home, so every label fits at 375px. Content sits in a 12-column-style grid of cards with 20px gaps: the plate and the main chart take the wide column, and supporting cards stack in a 300-360px column on the right. Below the large breakpoint (1024px) every card goes full width in reading order, plate first. Card padding is 24px on desktop, 20px on phones, and 22px on the denser betting cards. Rows inside cards are at least 44px tall so they're easy to tap.

## Elevation & Depth

Flat. Depth comes from three tones of navy (page, panel, inset) and 1px edges, never from shadows at rest. The plate is the only thing that "comes forward", and it does it with colour, not lift. Modals sit on a dark navy scrim (rgb(4 7 15 / 0.74)).

### Named Rules
**The Flat Field Rule.** No box shadows on cards, plates or buttons. If something needs to stand out, it gets the kit colour or a stronger edge. The one exception is a button that floats over scrolling content (Reselling's Add Stock), which gets a plain dark drop shadow (0 10px 28px -8px, black at 70%), never a coloured glow.

## Shapes

Softly rounded rectangles throughout: cards and plates at 16px, tiles at 12px, buttons at 10px, fields at 8px, bar-chart bars and progress tracks at 3px. Outline actions and filters are full pills. Borders are 1px hairlines; nothing uses a thick coloured side stripe.

## Components

### Plate
The page's headline. A solid kit-colour block (rounded 16px, no border) holding the card title, the big Figure, and a row of Stats. Everything on it is floodlit navy: the plate redefines the text, line, accent, green and red colours for its children, so any component placed on it reads correctly without its own variant. A small navy chip carries the one coloured fact (for example "+£122 more than a normal month"), with the kit colour as its text.

### Buttons
- **Shape:** gently rounded (10px) for main actions; full pills for outline and filter buttons.
- **Main:** kit-colour fill, navy bold text, 40px tall, 16px side padding. Hover moves to the soft kit colour.
- **Outline:** transparent with a control-edge outline and muted text; hover brings the text up to cream.
- **Disabled:** 45% opacity, no hover.

### Segmented control and chips
- **Segmented:** an inset-navy track with a 1px edge; the chosen segment is a kit-colour fill with navy bold text, the rest muted text that turns cream on hover.
- **Filter pills:** outlined pills; the selected one gets a kit-colour edge and a faint kit-colour fill.

### Cards
- **Corner Style:** 16px.
- **Background:** panel navy with a card-edge hairline.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Internal Padding:** 24px desktop, 20px phone; card titles sit 16px above their content.

### Inputs / Fields
- **Style:** floodlit-navy fill, control-edge outline, 8px corners, 44px tall, cream text, faint-slate placeholder.
- **Focus:** the outline turns kit colour, with a 2px kit-colour focus ring for keyboard focus. The text cursor is the kit colour.

### Navigation
Sidebar items are 15px Sofia Sans in muted slate with a 20px drawn icon in that destination's kit colour. Hover lightens the row; the active page gets hover navy, a control-edge outline and cream text. The wordmark is "GEORGE" in condensed black capitals beside a 2×2 square of the first four kit colours; Social isn't in it. On phones the same items become a bottom tab bar with 11px labels.

### Rows and lists
List rows split label and figure to opposite ends, divided by row-divider hairlines, with hover navy on hover. Progress bars are 6px tracks in card edge with a kit-colour fill.

## Do's and Don'ts

### Do:
- **Do** set the area once on the page and let buttons, selected states, chart measures and the plate inherit it (the Kit Rule).
- **Do** put the page's single most important number on the plate, in the Figure style, with its supporting stats beside it.
- **Do** keep chart colours in step with the theme: the money, resale and health chart themes and the betting colour set must match the kit colours exactly.
- **Do** pair green, red and amber with a sign or a word.
- **Do** use tabular figures for every number that sits in a column.

### Don't:
- **Don't** add crests, pitches, badges, stripes or other football graphics; the world is colour and type only.
- **Don't** put more than one plate on a page, or tint panels with kit colour.
- **Don't** use monospace, or pure white text on pure black.
- **Don't** use box shadows or thick coloured side borders on cards, rows or alerts.
- **Don't** use text characters (→, ✓) as icons; draw them as SVG in the sidebar's stroke style.
- **Don't** show betting results as percentages; use units, £, and "per £100 staked".
