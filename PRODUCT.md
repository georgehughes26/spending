# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Solo user: the app owner, tracking their own personal finances and a resale side-business. A second account exists in the `users` table but isn't actively used for real tracking — design for one real user, not a shared/multi-user household experience.

## Product Purpose

George is a personal finance tracker with two equally core surfaces:

1. **Spending & savings tracking** — monthly income vs. spending (entered progressively week-by-week, not just at month-end), fixed recurring costs, savings pots tracked against real closing balances, net worth over time, and named goals (e.g. a house deposit, a LISA, milestone targets).
2. **Reselling** — a resale side-business inventory tracker: items move through purchased → arrived → listed → sold, with cost/profit tracking down to the penny, parcel numbering for physical stock, and shipping-courier + payment/shipping-status tracking per item.

Success means accurate, up-to-date visibility into "how am I doing this month" and "is my resale stock profitable," without needing to wait until month-end to see either.

## Positioning

Not a market-facing product — built solely for the owner's own use, never marketed, sold, or opened to arbitrary users. No competitive positioning or acquisition/conversion framing applies; design should optimize for the owner's own clarity and speed, not for persuading a stranger.

## Operating Context

- Spending is logged progressively through the month (weekly entries), with income and final splits typically only finalized at month-end — dashboard figures must stay meaningful mid-month, not just after closing.
- Pay period can run payday-to-payday rather than strict calendar month, while still being labeled by calendar month name.
- Reselling stock is real physical inventory (clothing/footwear resale) that gets shipped to the owner (Evri/InPost/Royal Mail in) and then shipped out to buyers (same couriers out) — parcel numbers are handwritten onto real parcels, so that number must stay stable and never be reused.
- Dark theme only. Every page shares one look, set in `src/index.css` (the `gh-*` colours and the `gh-num`, `gh-display` styles); see Brand Commitments.
- Used across both desktop and mobile; mobile is a frequent, first-class access pattern, not an edge case.

## Capabilities and Constraints

- Stack: Vite + React 19 + Tailwind CSS v4 + Supabase (Postgres + JS client), `recharts` for charts, HashRouter-based SPA.
- Auth is Supabase email + password. Row Level Security limits every table to the signed-in account, and the public key alone can only send MyFitnessPal numbers with a secret code (`supabase/migration_lockdown.sql`). New tables need their own grant and "own rows" policy.
- The Reselling module is permission-gated per-account (`resale_access` flag), currently enabled for the primary user only.

## Brand Commitments

- Name: **George**. No tagline: "Smart Spending Management" was dropped on 2026-12-17, as the app covers more than spending.
- Words under a heading earn their place: a live figure, an empty state, a warning before something that can't be undone, or a key you need to read the card. A sentence saying what the card plainly shows, or "hover or tap for more", goes. The How tabs and onboarding are where explanations live.
- Wordmark: "GEORGE" in Sofia Sans Extra Condensed black capitals beside a 2×2 square of the four kit colours (`src/components/Wordmark.jsx`).
- The look is **Matchday** (chosen by George on 2026-12-17 from four directions; DESIGN.md holds the tokens and rules). It's dark, on floodlit navy (#0A0F1C) with warm cream text (#F4EEE2). Sofia Sans Extra Condensed is used for titles and big figures, and Sofia Sans for everything else. There's no monospace.
- Each area wears its own kit colour: Money (Dashboard, Data Entry, Settings) is sky blue #59B7FF, Reselling is gold #F3B63F, Health is violet #B794FF, Betting (Bet Tracker, Greyhounds, Horses) is orange #FF7A45, and Social (Footy Sketched's TikTok, YouTube and Instagram numbers) is pink #FF6BD6. The kit colour is the main button, what's selected, the measure in charts, and one solid "plate" per page behind the headline number, set in navy like a shirt number.
- Colour meanings that don't change between areas: green (#46D39A) for profit, targets reached and "saved"; red (#FF6470) for losses and errors; amber (#F5B841) for something to do or a warning. Amber is close to Reselling's gold, so it always comes with words. A sold shirt waiting to complete is cream, not gold. No gradients, glows, shadows or count-up numbers.
- Matchday is colour and type only. No crests, pitches, badges or other football graphics; George turned down themed worlds in August (see below).
- Superseded (2026-12-16 to 2026-12-17): near-black #0A0B0E with Inter, Space Grotesk and JetBrains Mono, and a single periwinkle (#8EA2FF) accent for every area.
- Superseded visual direction (2026-08-26, kept for history): after trying a pure "refine, don't replace" pass and two literal metaphor-world concepts (postal/sorting-office, exercise-book) that the user rejected as too gimmicky, the locked direction is a genuinely bolder but non-metaphorical modern look: two distinct-but-related color identities in one app — Spending/Savings keeps pink (light) / emerald (dark), Reselling gets its own accent (amber/orange) — reflecting that these are "really two separate products." Color strategy moves from Restrained to Committed on headline moments (solid-color hero treatment behind top numbers, bigger/bolder display type) while staying data-dense and scannable elsewhere. Craft bar: Monzo/Cash App/Copilot Money tier. User explicitly invited new analytical tiles/graphs for both Spending and Reselling if they'd be useful — functionality is additive here, not fixed.

## Evidence on Hand

- No testimonials, case studies, or marketing copy — not applicable to a personal tool.
- Real financial figures exist in `src/data/config.js` (account balances, house-deposit target, milestone targets) and in the live Supabase data — treat these as real, consequential user data, not placeholder content, in any design work that surfaces them.

## Product Principles

1. This is a solo personal tool, not a market product — no growth, conversion, or acquisition-oriented design patterns.
2. The finance dashboard and the Reselling module are equally core; neither is the "main" feature with the other bolted on.
3. Mobile responsiveness is mandatory throughout, not an afterthought.
4. Figures shown are real and consequential (real savings goals, real resale profit) — correctness and clarity in data presentation outrank decorative flourish.
5. The accepted PIN + anon-key security model is a deliberate simplicity trade-off; don't propose auth/security hardening as part of design work.

## Accessibility & Inclusion

No specific accessibility requirement has been established beyond ordinary good practice (contrast, touch-target size, keyboard navigation).
