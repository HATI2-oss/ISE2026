# PBRental — Power Bank Rental System (prototype)

A working browser prototype of a shared power-bank rental network for the Introduction to Software Engineering
final project (Yunnan University, 2026 Spring). It is **vanilla HTML + CSS + JavaScript**, with no build step,
no server, no framework, no CDN and no network access. Everything persists in `localStorage`.

## Run it

1. Open `prototype\index.html` by double-clicking it (it runs from `file://`).
2. Sign in with a demo account, or create a new renter account.
3. Use the left navigation (or the bottom navigation on a phone-width window) to move between renter and operator screens.

Reset the whole demo at any time: **Operator → Settings → Reset demo data**. This restores the seed and signs you out.

> Payment, QR scanning, GPS/map distance, SMS reminders and wallet top-ups are **simulated**. No real money moves
> and no camera or network is used.

## Demo accounts

| Role | Name | Phone | Password | Notes |
| --- | --- | --- | --- | --- |
| Renter (main demo) | MHNIA HATIM | `13800138016` | `123456` | Wallet ¥200.00, 6 completed rentals, no active rental |
| Renter (second) | LIU WEI | `13900139002` | `123456` | Has an active rental, so the admin data looks alive |
| Renter (seed data) | ZHANG MIN | `13700137003` | `123456` | Has the overdue rental and the lost-bank case |
| Renter (seed data) | AHMED SALEM | `13600136004` | `123456` | Second active rental in the seed |

The login screen also has a **Use demo account** button that fills the main credentials.

## 6-step demonstration script

1. **Sign in** — open `index.html#/login`, click **Use demo account**, then **Sign in**.
2. **Find a station** — `#/stations`: search, sort, click a map pin or a station card. The map, distances and
   slot counts are seeded.
3. **Scan and rent** — on `#/scan?station=ST-01`, press **Simulate successful scan**, pick a charged power bank
   and confirm. The rental starts immediately and the ¥99.00 deposit is authorised.
4. **Watch the rental** — `#/session`: live timer, accrued fee and draining battery. Press
   **Demo: simulate 45 minutes passed** to fast-forward the clock and show the 30-minute block rule.
5. **Return and pay** — `#/return`: choose a station with a free slot, review the fee breakdown, then
   **Confirm return & pay**. The simulated gateway shows a 1-second processing state and the payment is approved
   from the wallet.
6. **Receipt, history, wallet and operator view** — the receipt opens automatically
   (`#/receipt?id=...`). Then check `#/history`, `#/wallet`, and the operator console:
   dashboard, station management, inventory, rentals and settings. Finish by opening `tests.html`.

Optional: on the payment sheet, tick **Demo tool: force the gateway to decline** to show the insufficient-wallet
error and the **Top up ¥100** recovery path.

## Hash routes (for screenshots)

| View | URL / hash |
| --- | --- |
| Login | `index.html#/login` |
| Stations list + map | `index.html#/stations` |
| Scan station ST-01 | `index.html#/scan?station=ST-01` |
| Active session | `index.html#/session` |
| Return + payment | `index.html#/return` |
| Receipt | `index.html#/receipt?id=R-1001` (or the id of a completed rental) |
| History | `index.html#/history` |
| Wallet | `index.html#/wallet` |
| Admin dashboard | `index.html#/admin` |
| Admin stations | `index.html#/admin/stations` |
| Admin power banks | `index.html#/admin/banks` |
| Admin rentals | `index.html#/admin/rentals` |
| Admin settings | `index.html#/admin/settings` |
| Automated tests | `tests.html` |

## File map

```
prototype/
  index.html          Renter app + operator console (single-page hash router)
  tests.html          Self-running automated test report page
  README.md           This file
  css/styles.css      Design tokens, components, layouts, responsive + print rules
  js/store.js         localStorage persistence, deterministic seed data, store helpers
  js/pricing.js       Pure pricing / business-rule engine (no DOM, no storage)
  js/ui.js            DOM helpers, formatting, icons, toasts, modals, hash parsing
  js/app.js           Renter flows and the hash router
  js/admin.js         Operator flows mounted on #/admin/*
  js/tests.js         Test runner: 64 assertions rendered as PASS/FAIL rows
```

Scripts use classic `<script src="...">` tags (no `type="module"`). Load order is
`pricing.js → store.js → ui.js → admin.js → app.js` so the seed can use the pricing engine.

## Business rules

| Rule | Value / behaviour |
| --- | --- |
| Grace period | First **5 minutes** are free (¥0.00) |
| Block price | **¥1.50 per started 30 minutes** after grace, `ceil((minutes − 5) / 30)` |
| Daily cap | **¥30.00 per calendar day**; a rental crossing midnight is split at local midnight |
| Deposit | **¥99.00** authorised at checkout and released in full on return |
| Overdue | More than **48 hours** since checkout |
| Lost | More than **72 hours**; the ¥99.00 deposit is forfeited as a lost-power-bank fee |
| Battery | A bank is rentable only when `status === 'available'` and `battery >= 20` |
| One rental | A renter can hold only one active rental at a time |
| Return slot | A station must have at least one empty slot, otherwise it shows **Full** and rejects returns |
| Wallet | Payments are debited from the simulated wallet; insufficient balance is declined with a top-up offer |

All of these rules live as small pure functions in `js/pricing.js` and are called by both the UI and `tests.html`.

## Seed data

- **6 stations** in Kunming: Green Lake Park North Gate, Kunming University Town Library, Wanda Plaza 3F Food Court,
  South Railway Station B1, Yunnan University Donglu Campus Canteen, Tongde Plaza Metro Exit C.
- **15 completed historical rentals** spread over the previous 7 days, plus **2 active**, **1 overdue** and
  **1 lost** rental.
- **40 power banks** with deterministic serials (`PB-2401-0001` … `PB-2401-0040`), batteries 20–100 %,
  most available, 3 rented, 1 maintenance and 1 lost. They are stocked across the 48 station slots so that
  **13 slots stay empty** — returns need free slots.
- One deposit/rental/lost payment per rental, plus wallet top-ups. Rental timestamps are relative to the moment
  the seed is created so “today’s revenue” and live timers look current; ids and structure are deterministic.

## Automated tests

Open `tests.html` directly (double-click). It loads `pricing.js`, `store.js` and `tests.js` and renders a
PASS/FAIL table with a summary bar. The suite contains **64 assertions** covering the grace boundary, block
rounding (30/31/35/36/60/61 minutes), the daily cap, midnight splitting, deposit refund, lost-bank forfeit,
the 48 h / 72 h boundaries, battery/status availability, single-active-rental, full-station returns, wallet
approval, seeded data and a store round-trip. The store tests back up and restore `localStorage["pbrental.v1"]`,
so running them does not remove your demo progress.

## Technology notes

- No build tools, npm, bundler, framework, external fonts, images or CDN links.
- Hash routing only, so the app also works when opened from a local folder.
- Data key: `localStorage["pbrental.v1"]`; the signed-in renter is kept in `localStorage["pbrental.session"]`.
- Accessibility: labelled form fields, `aria-label`s on icon-only buttons, visible focus rings, text status chips.
- Print stylesheet: the receipt’s **Download receipt** button calls `window.print()` and shows only the receipt.
