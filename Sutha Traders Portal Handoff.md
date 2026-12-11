# Sutha Traders Painter Rewards — Handoff

Updated 11 Dec 2026.

## Status

The portal is **live at https://sutha-traders.vaigunda-anand3.workers.dev** as a Cloudflare Worker, with each account's records in Neon Postgres. Code is on GitHub at `vaigundaanand/Sutha-Traders-Site` (branch `main`); every push to `main` redeploys automatically. All 39 automated tests pass.

Three staff accounts are in use: `sutha` (Sutha Traders, Udangudi), `naz` (KOLOR N SHINE, Nazareth) and `sat` (KOLOR N SHINE, Sathankulam). Each has its own password, colour theme and completely separate records.

**One step is still open: the database move to Singapore.** The live site still uses the first Neon database in US East (Virginia). That makes each request a long round trip from India (sign-in took about 3 seconds on 11 Dec). A Singapore database is ready and holds an exact copy of all records (checked 11 Dec). To finish the move, follow **Finish the move to Singapore** below.

The same files also run offline on a shop computer, with records kept in Chrome (see **Shop computer version**). The old Vercel site (`https://suthatraderssite.vercel.app`) only serves that browser-storage version. Retire it so staff use one address.

## Finish the move to Singapore

1. In Cloudflare open **Workers & Pages → sutha-traders → Settings → Variables and Secrets**. Edit `DATABASE_URL` and paste the Singapore connection string. Keep the type **Secret**, then **Deploy**. Get the string from the Neon console: project **sutha-traders-singapore** → **Connect** → the **pooled** string. It is also in `.env.singapore` on the development Mac, a file ignored by Git.
2. On the development Mac, run `node server/copy-records.mjs .env.local .env.singapore` from the project folder. It copies anything saved in Virginia since the first copy: newer revisions win, and nothing is deleted. The two summary lines it prints must match.
3. Check the site: sign in to each account and confirm its paints, painters and orders. Opening the site should now take well under a second.
4. Point the development Mac at Singapore. Rename `.env.local` to `.env.virginia`, rename `.env.singapore` to `.env.local`, and run `neon link` (or edit `.neon`) to select project `muddy-brook-51007948`.
5. After a few weeks of normal use, delete the Virginia project (`small-surf-94473756`) in Neon.

Staff stay signed in through the move, because the sign-in key was copied too.

## What staff see

- **Loading screen.** While records load, the page shows the shop last used on that device: the Sudha logo, or the KOLOR N SHINE badge with its place. Only the shop name, place and colour are remembered (Local Storage key `sutha-traders-last-shop`).
- **Header.** On the left is the logo (Sutha) or the KOLOR N SHINE badge (NAZ, SAT), then **Sudha Traders** with the account's place underneath; this is the same for all three accounts. Then come the page menu, a round letter badge with "Signed in as …", and **Sign out**. On phones the menu and the account controls take one row each.
- **Home page (New order).** A banner in the shop's colours shows the painter cutout and **🏆 Reward program**. The three steps are **Who is buying?**, **What paint did they buy?** and **Check and save**, followed by **Painters' points**. The other pages have a smaller banner in the same colours.
- **Colours.** Sutha uses navy (`#142b59` → `#234e88`), NAZ teal (`#087f8c` → `#12636c`) and SAT plum (`#703b72` → `#965a99`), set by `data-theme` on `<html>` (`navy`, `teal`, `plum`).
- **Motion.**
  - The blue stroke paints on from the roller when the page opens.
  - The banner colours drift slowly, and a light shimmer sweeps across every 8 seconds.
  - Cards rise in one after another, and buttons lift and press.
  - Order points count up, and a saved order shows a drawn tick.
  - Confetti marks a painter passing a multiple of **500 points**. Change `REWARD_MILESTONE` in `portal.mjs` to alter this.
  - Opening animations wait until the loading screen lifts.
  - Devices set to reduce motion get none of this.
- **Design source.** The design pack "design 04" (`painter-rewards-design-04-transparent-assets` in Downloads) supplied the painter cutout, colours and icons. As the pack advised, the production logo and the KOLOR N SHINE badge were kept, and no notification bell was added.

## Agreed scope

- **Accounts.** Each account has its own paints, painters, orders, order numbers and backups. Devices signed in to the same account share its records, which refresh every 20 seconds. A new account starts once with the shop's 16 paints (`server/default-paints.mjs`, from the list of 10 Dec 2026): SILK GLAMOR, EC SILKY TOUCH and the LONG LIFE range at 50 points per litre; KOLOR+ GLOW, EASY CLEAN, WC ANTIDUST, WC SMOOTH GLOW and the ROOF and PU ranges at 30; WALMASTA and BISON ranges at 20.
- **Paints and painters.** The screens call products **Paints**. Staff add, edit, hide from orders and show again each paint, with a points-per-litre rate. Painters have a name, a phone number and a WhatsApp-updates preference.
- **Orders.** Staff choose a painter (or add one on the spot), add paints and litres, and save a dated order. Points calculate live, and fractional points are kept. History can be searched and filtered by painter and date.
- **Cancelling and deleting.** Cancelling an order requires a reason, keeps the record and reverses its points. **Delete permanently**, which asks for confirmation, removes test or duplicate orders.
- **WhatsApp.** After saving, staff can open a prefilled message (date, order number, points earned, balance) for painters who want updates, then tap Send in WhatsApp. Earn-only; there are no redemptions yet.
- **Spelling.** The logo and the header read **Sudha Traders**. The browser tab title and WhatsApp messages use the shop name from `STAFF_ACCOUNTS`, which is currently "Sutha Traders". To make those read "Sudha", change `shop` in that secret. The page shows the logo for either spelling only after a small code change in `showAccount` and `showLoading`, which compare against `'sutha traders'`. Confirm any spelling change with the owner first.

## Online version (Cloudflare + Neon)

- **Storage.** Each account's records are one JSON document (the backup format) in its row of the Neon table `account_records`.
- **Saving.** The server validates every save and accepts it only on top of the latest revision. If two devices save at once, the second reloads and re-applies its change.
- **Daily copies.** Each day's last version per account is kept in `account_daily_copies` for 30 days.
- **Sign-in.** Sessions last 30 days. Ten wrong tries from one address lock sign-in for 15 minutes.
- **Old records.** Records from before accounts existed (the `portal_data` row) went to `sutha`. `portal_data` and `daily_copies` are left as untouched copies.

**Settings in Cloudflare** (Worker **sutha-traders** → Settings → Variables and Secrets). Both must be type **Secret**. `wrangler.jsonc` has `keep_vars: true`, so deploys never remove dashboard values.

- `DATABASE_URL` is the Neon pooled connection string. Treat it like a password.
- `STAFF_ACCOUNTS` is one line of JSON. Usernames ignore capitals, and passwords need 8+ characters (12+ recommended). `theme` is `navy`, `teal` or `plum`. `location` shows under the shop name and in the tab title. A mistake in it shows a message naming the problem; the message never shows a password.

  ```json
  [{"username":"sutha","name":"Sutha","shop":"Sutha Traders","location":"Udangudi","theme":"navy","password":"…"},{"username":"naz","name":"NAZ","shop":"KOLOR N SHINE","location":"Nazareth","theme":"teal","password":"…"},{"username":"sat","name":"SAT","shop":"KOLOR N SHINE","location":"Sathankulam","theme":"plum","password":"…"}]
  ```

- Changing one account's password signs out only that account. Removing an account blocks its sign-in, and its records stay in Neon.
- The old `STAFF_PASSWORD` secret from the shared-password version is no longer used and can be deleted.

**Day-to-day.**
- Download a backup weekly (**Backup → Download JSON backup**).
- **Recover a recent day.** In Neon's SQL Editor run `SELECT day, data FROM account_daily_copies WHERE username = 'sutha' ORDER BY day DESC;` with the right username. Save the wanted day's `data` as a `.json` file, then restore it.
- **Errors.** If staff see "The server could not complete this request", look in **Workers & Pages → sutha-traders → Observability → Logs** for a line ending in `failed:`; it names the cause.
- **A browser shows errors that a private window doesn't.** Clear that browser's saved data for the site (address-bar icon → Site settings → Delete data). Records live online, so nothing is lost.
- **Waits.** Neon's free database sleeps after 5 idle minutes, so the first load after a quiet spell is a little slower. Every deploy keeps the old version running until the new one is ready. A failed build leaves the site as it was, and **Deployments** offers one-click rollback.

**Speed work done on 11 Dec.**
- A visit with no session answers without touching the database.
- Table set-up runs once per database (recorded as `schema_version` in `settings`), not on every server start.
- The loading screen covers the remaining wait.

## Shop computer version (no sign-in)

- **Launching.** `Start Portal.command` (Mac) or `Start Portal.bat` with `serve_portal.py` (Windows) serves the same files on `http://127.0.0.1:8765`. The page sees no `/api` and keeps records in Chrome Local Storage (key `sutha-traders-rewards-v1`), so use one address and one Chrome profile.
- **Windows.** Install Python 3 (tick **Add python.exe to PATH**). Copy `index.html`, `portal.css`, `portal.mjs`, `rewards.mjs`, `order-helpers.mjs`, `combobox.mjs`, `cloud-repository.mjs`, `sudha-traders-logo.png`, `painter-banner-1200.webp`, `painter-banner-600.webp`, `Start Portal.bat` and `serve_portal.py` into one folder, then double-click the `.bat`. It hasn't yet been run on a Windows machine.
- **Restart a running launcher** after updating files: the `.webp` banner type was added on 11 Dec.
- **Moving records** between this version and the online one uses **Backup → Download** and **Backup → Restore**.

## Record rules (both versions)

- Litres and rates are stored as integer hundredths, so points are exact in ten-thousandths.
- Order lines keep the paint name, litres, rate and points at the time of purchase. Balances are derived from active orders.
- Order numbers come from `lastOrderNumber`, so a deleted order's number is never reused.
- Retrying the same order ID never awards points twice.
- Restoring a backup validates the file, shows the counts and needs confirmation.

## Source map

| File | Role |
| --- | --- |
| `index.html`, `portal.css` | Screens, design 04 styles, themes, loading screen and animations. |
| `portal.mjs` | Browser UI: the order steps, points counter, saved tick, milestone confetti, loading screen, sign-in and account header. |
| `rewards.mjs`, `order-helpers.mjs`, `combobox.mjs` | Business rules and points arithmetic, search and summaries, and the type-to-find lists. |
| `cloud-repository.mjs` | Online records in the browser through `/api/data`, with retry when another device saved first. |
| `server/api.mjs` | Sign-in, sessions, lockout, per-account records, default paints, revision checks. Logs failures for Cloudflare. |
| `server/store.mjs`, `server/neon-store.mjs` | Postgres tables and queries, and the Neon connection. |
| `server/worker.mjs`, `wrangler.jsonc`, `.assetsignore` | The Cloudflare Worker. `.assetsignore` keeps server code, tests, docs and launchers off the public site. |
| `server/copy-records.mjs` | Copies all accounts' records between two Neon databases (newer wins, nothing deleted). |
| `server/preview.mjs`, `server/pglite-store.mjs` | `npm run preview`: the online version at `http://localhost:8790`, using PGlite. |
| `server/default-paints.mjs` | The 16 paints each new account starts with. |
| `*.test.mjs`, `server/api.test.mjs` | 39 automated tests. |
| `sudha-traders-logo.png`, `painter-banner-1200.webp`, `painter-banner-600.webp` | Logo and the design-04 painter cutout. `painter-colour-hero.jpg` and `painter-hero.jpg` are only used by the old design pages (`design-options.html`, `rewards-preview.html`). |
| `neon.ts`, `.neon`, `.env.local`, `.env.singapore` | Neon project link and connection strings. The `.neon` and `.env*` files are ignored by Git. Until step 4 above, `.env.local` and `.neon` point at Virginia (`small-surf-94473756`) and `.env.singapore` at Singapore (`muddy-brook-51007948`). |
| `Start Portal.command`, `Start Portal.bat`, `serve_portal.py` | Shop-computer launchers. |

## Develop and check

```sh
npm install
npm test               # 39 tests
npm run preview        # http://localhost:8790, accounts sutha / naz / sat, password preview-password
npm run check-deploy   # bundles the Worker without deploying
```

- **The preview's records** are kept in `.preview-data/`, which Git ignores. It holds test data, including a painter named "Milestone Test".
- **Checked on 11 Dec in Chrome with the preview.** All three themes, adding a paint and a new painter during an order, the points counter (it showed 427 on the way to 500), saving with the drawn tick, the milestone confetti at 500 points, phone and tablet widths, and the paint stroke starting only when a slow loading screen lifts.
- **Checked live.** The page and its pictures load, and the site asks for sign-in. Only the owner holds the live passwords.
- **Keep secrets private.** The GitHub repository is public, so never commit `.env*`, `.neon` or connection strings.

## Future scope

- **Milestone setting.** Let each shop set its own reward thresholds instead of the fixed 500 points.
- **Redemption.** Agree what points buy and how staff record it, keeping balances traceable.
- **Automatic WhatsApp updates.** This needs Meta's WhatsApp Business Platform: a business number, an approved template, billing, and a server to hold the credentials.
