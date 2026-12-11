# Sutha Traders Painter Rewards — Handoff

## Status

The first working version is in the Sutha Traders workspace. Start with `index.html`. Use the earlier preview pages as design references. The portal has passed Node and Chromium checks. The shop Mac smoke test remains to be confirmed, and the real paint catalogue is pending. The workspace is a local Git repository (branch `main`), and it is pushed to GitHub (`vaigundaanand/Sutha-Traders-Site`). The app runs two ways: locally on the shop computer with records in Chrome, or online as a Cloudflare Worker with records shared through Neon Postgres (see **Online version**). Cloudflare replaces the earlier Vercel site (`https://suthatraderssite.vercel.app`), which only serves the browser-storage version. The online version passed local tests and an end-to-end test against a Neon test branch.

## Agreed scope

- **One shop computer and one designated Chrome profile.** Plain HTML, CSS, and JavaScript. Browser storage holds the records, and the launcher serves the static files on loopback.
- **Online accounts (optional).** Three staff accounts, each with its own name, password, colour theme, and **completely separate records** (paints, painters, orders, order numbers, backups): `sutha` (Sutha Traders, navy & coral), `naz` and `sat` (both KOLOR N SHINE; teal & amber, plum & rose). Devices signed in to the same account share its records, which refresh every 20 seconds. The Sudha Traders logo shows only for Sutha Traders; other shops see their shop name. WhatsApp messages use the account's shop name. Each new account starts with the shop's 16 paints and their points per litre (`server/default-paints.mjs`, from the list of 10 Dec 2026: SILK GLAMOR, EC SILKY TOUCH, the LONG LIFE range at 50; KOLOR+ GLOW, EASY CLEAN, WC, ROOF and PU ranges at 30; WALMASTA and BISON ranges at 20). This happens once, the first time the account is opened; after that each account edits its own list.
- **Paints and painters.** The screens call products **Paints**. Staff can add, edit, hide from orders, and show again each paint. Each product has a points-per-litre rate. Staff add painters with a name, a phone number, and their preference for WhatsApp updates. The live catalogue starts empty because the list of about 20 paint products and rates will be provided later.
- **Order entry and history.** Staff choose a painter, add paint products and litres, and save a dated order. Points calculate live. Fractional points are kept. History is searchable and can be filtered by painter and date. Cancelling an order (internally a void) requires a reason, retains the original record, and reverses its effect on the balance. **Delete permanently** (in the order window, after a warning box) removes an order from storage completely; use it for test or duplicate orders.
- **WhatsApp.** After saving an order, staff can open a prefilled message for a painter who wants updates. The draft includes the purchase date, order number, points earned, and current balance. Staff tap Send in WhatsApp. The portal is earn-only at launch.
- **Design and branding.** The user selected Navy & Colour with Google Material-style outlined dropdowns and tables. Use the supplied `sudha-traders-logo.png` as-is. The artwork reads **Sudha Traders**. The user separately approved **Sutha Traders** in the WhatsApp wording, so confirm any spelling change with them before applying it.

## Source map

Paths are relative to the project workspace.

| File | Role |
| --- | --- |
| `Start Portal.command` | Executable macOS launcher. Runs Python 3’s static server on `127.0.0.1:8765` and opens the portal in Chrome. |
| `Start Portal.bat` and `serve_portal.py` | Windows launcher. Finds Python 3, serves the portal on `127.0.0.1:8765` with correct script types, and opens it in Chrome (or the default browser if Chrome isn't installed). |
| `index.html` and `portal.css` | Working screens and the selected visual design. |
| `portal.mjs` | Browser UI: the three-step New order screen, painters' points table, history filters, order dialog, and backup download and restore. |
| `order-helpers.mjs` | Pure helpers for painter and paint search, quick litre buttons, painter points summaries, and phone display. |
| `combobox.mjs` | Accessible type-to-find list used for painter and paint search. |
| `rewards.mjs` | Business rules, points arithmetic, record validation, local storage, and WhatsApp draft generation. |
| `cloud-repository.mjs` | Online records in the browser. Loads and saves through `/api/data` and re-applies a change when another device saved first. When the site has no server (the launchers), the portal uses browser storage instead. |
| `server/api.mjs` | Server rules: staff sign-in, sessions, wrong-password lockout, and saving only on top of the latest revision. |
| `server/store.mjs` | Postgres tables and queries. Creates its tables on first use. |
| `server/neon-store.mjs` | Connects the Postgres store to Neon for the Worker. |
| `neon.ts`, `.neon` (ignored), `.env.local` (ignored) | Neon project link (`muddy-brook-51007948`, "sutha-traders-singapore", region Singapore) and local connection details. `.env.local` points at its **production** branch. The first project, `small-surf-94473756` in US East, was the live database until 11 Dec 2026 and is kept untouched as a backup; delete it in Neon once the Singapore one has run well for a few weeks. |
| `server/worker.mjs`, `wrangler.jsonc`, `.assetsignore` | Cloudflare Worker that serves the portal and runs `/api/*` on Neon. `.assetsignore` keeps the server code, tests, docs, and launchers off the public site. |
| `server/preview.mjs`, `server/pglite-store.mjs` | `npm run preview`: the online version on this computer, with Postgres running in PGlite. |
| `package.json` | npm packages (Neon driver; PGlite and Wrangler for tests and deploys) and the `test`, `preview`, and `check-deploy` scripts. |
| `rewards.test.mjs`, `order-helpers.test.mjs`, `cloud-repository.test.mjs`, `server/api.test.mjs` | Automated tests for points, purchase history, retries, cancellations, consent, backup integrity, search, quick litres, points summaries, sign-in, and two devices saving at once. |
| `docs/superpowers/specs/` | Design notes for the novice-friendly screens (2026-12-10). |
| `sudha-traders-logo.png`, `painter-banner-1200.webp`, `painter-banner-600.webp` | User-supplied logo, and the painter cutout from the user's design pack (design 04) shown in the New order banner. `painter-colour-hero.jpg` is the earlier banner photo, now used only by the design pages. |
| `design-options.html` and `rewards-preview.html` | Earlier design gallery and interactive preview. The gallery contains five layout concepts and two visual themes. The preview uses sample data. |

## Storage and business rules

- Live records use the origin `http://127.0.0.1:8765` and the Chrome Local Storage key `sutha-traders-rewards-v1`. Use the same address and Chrome profile for shop work. A different profile or address has its own data. The default macOS profile directory is `~/Library/Application Support/Google/Chrome/Default/Local Storage/`. The exact profile path is shown by `chrome://version`. To inspect the key, open DevTools on the portal and use **Application → Local Storage → http://127.0.0.1:8765**.
- The versioned record contains products, painters, and orders. Order lines retain the product name, litres, rate, and points at the time of purchase. Litres and rates are stored as integer hundredths, and their product represents ten-thousandths of a point. This keeps fractional calculations exact. Balances are derived from active orders. Preserve these rules when editing the catalogue, history, or backup format.
- A saved order receives an ID and order number. Numbers come from `lastOrderNumber`, the highest number ever issued, so a deleted order's number is never reused. Order numbers must increase through the list but may have gaps. Backups without `lastOrderNumber` (made before deletion existed) still restore. The same order ID can be retried without awarding points twice. The repository uses browser Web Locks when available to serialize writes across tabs.
- **Backup → Download JSON backup** exports all records. Restore validates the file, shows the counts, and requires confirmation because it replaces the current records. A valid backup can recover a damaged stored record. A stale restore is rejected if another tab changes the stored data after the file was reviewed. Keep an end-of-day copy somewhere outside the shop computer.

## Launch and verify

1. Double-click `Start Portal.command` on the shop Mac. Keep its Terminal window open and use the Chrome tab at `http://127.0.0.1:8765/`. Start with a separate Chrome profile for trial data.
2. On **Paints**, add a sample paint at 5 points per litre. On **New order**, type a new painter's name and mobile in step 1, choose **+ Add … as a new painter**, then add the paint in step 2 and enter 2.5 litres (or tap +1 twice and type the rest). Confirm 12.5 points, save, and check the green saved box, its WhatsApp message, and the **Painters' points** table. Reload and confirm the order is still in History.
3. Download a backup and restore it in the trial profile. Once the trial passes, switch to the designated shop profile and enter real products and painters as the list becomes available.

Run the automated tests from the project folder with:

```sh
npm install
npm test
```

All 31 tests passed (10 Dec 2026). The server tests run real Postgres SQL in PGlite. The new screens were also checked in Chrome on 10 Dec 2026: adding a painter during an order, quick litre buttons, Enter not saving, the saved box, the points table, and cancelling. The earlier Chromium notes below apply to the first version. Chromium also verified keyboard dropdown selection, fractional points, persistence after reload, historical rates after an edit, voiding, WhatsApp drafts, backup download and recovery, and mobile overflow. The automated browser served the local files through intercepted requests. The execution sandbox blocked the real loopback listener, so the Mac launcher itself still needs its first successful run outside that sandbox. Chromium’s normal launch hit a macOS Mach port permission error. Single-process Chromium worked for the automated checks.

## Running on Windows

Not yet run on a Windows machine: written and tested on a Mac only (the server script, its file types, and the port-in-use message).

1. **Install Python 3 once** from https://www.python.org/downloads/. In the installer, tick **Add python.exe to PATH**, then click **Install Now**. If Python is missing, the launcher says so.
2. **Copy these files into one folder** on the Windows computer (for example `Documents\Sutha Traders Portal`): `index.html`, `portal.css`, `portal.mjs`, `rewards.mjs`, `order-helpers.mjs`, `combobox.mjs`, `sudha-traders-logo.png`, `painter-banner-1200.webp`, `painter-banner-600.webp`, `Start Portal.bat`, `serve_portal.py`. The other files (tests, design pages, docs, `.git`) aren't needed to run it.
3. **Double-click `Start Portal.bat`.** A black window opens and Chrome opens at `http://127.0.0.1:8765/`. Keep the window open while using the portal, and close it to stop. If Windows shows "Windows protected your PC", choose **More info → Run anyway**.
4. **Move existing records**: on the old computer use **Backup → Download JSON backup**; on Windows use **Backup → Restore** with that file. From then on, record orders on one computer only, because each computer and browser keeps its own records.
5. Run the Launch and verify checks above on Windows before entering real data.

The Windows screens use the Segoe UI font instead of Avenir Next; layout and behaviour are the same.

## Online version (Cloudflare + Neon)

Each account's records are one JSON document (the backup format) in its row of the Neon table `account_records`. The server checks it on every save, and a save succeeds only on top of the latest revision. When two devices save at once, the second device reloads the newer records and applies its change again. Each day's last version per account is kept in `account_daily_copies` for 30 days. Staff sign in with their name and password. Sessions last 30 days, and 10 wrong tries from one address lock sign-in for 15 minutes. Records saved before accounts existed (the old shared `portal_data` row) moved to the first account, `sutha`; `portal_data` and `daily_copies` are left as untouched copies.

### One-time setup

1. **Neon.** Create a free account at neon.tech and a project (choose the region nearest the shop). Open **Connect** and copy the connection string (`postgresql://…`). Treat it like a password.
2. **Cloudflare.** Create a free account. Go to **Workers & Pages → Create → Import a repository**, connect GitHub, and choose `Sutha-Traders-Site`. Keep the project name `sutha-traders-rewards` (it must match `wrangler.jsonc`). Set the build command to `npm ci` and the deploy command to `npx wrangler deploy`. Deploy.
3. In the Worker, open **Settings → Variables and Secrets** and add two **Secrets**: `DATABASE_URL` (the Neon string) and `STAFF_ACCOUNTS` (below). Deploy again if asked.
4. Before switching, download a backup on the old Vercel site (**Backup → Download JSON backup**) in every browser that holds real records.
5. Open the `…workers.dev` address, sign in, and use **Backup → Restore** with that file. The tables are created on first sign-in.
6. Remove or pause the old Vercel project so staff use one address.

### Running it

- Pushing to `main` redeploys automatically. Secrets stay in Cloudflare.
- `STAFF_ACCOUNTS` is one line of JSON listing the accounts. Usernames ignore capital letters; passwords need 8+ characters (12+ recommended, not used anywhere else). `theme` is `navy`, `teal`, or `plum`. `location` (optional) shows under the shop name in the header and in the browser tab title. The first account receives any records from before accounts existed. A mistake in it shows a message naming the problem instead of the sign-in screen.

  ```json
  [{"username":"sutha","name":"Sutha","shop":"Sutha Traders","location":"Udangudi","theme":"navy","password":"…"},{"username":"naz","name":"NAZ","shop":"KOLOR N SHINE","location":"Nazareth","theme":"teal","password":"…"},{"username":"sat","name":"SAT","shop":"KOLOR N SHINE","location":"Sathankulam","theme":"plum","password":"…"}]
  ```

- Changing one account's password in `STAFF_ACCOUNTS` signs out only that account. Removing an account blocks its sign-in; its records stay in Neon.
- **Sign out** on shared or personal devices that should not keep access.
- Keep downloading a backup weekly. To recover a recent day, in Neon's **SQL Editor** run `SELECT day, data FROM account_daily_copies WHERE username = 'sutha' ORDER BY day DESC;` (with the right username), save the `data` of the wanted day as a `.json` file, and restore it.
- Neon's free database sleeps when idle, so the first load after a quiet spell can take about a second longer.

### Try it locally

`npm run preview` opens the online version at `http://localhost:8790` with the accounts `sutha`, `naz`, and `sat`, each with the password `preview-password`. Its records go in `.preview-data/` (ignored by Git). `npm run check-deploy` checks that the Worker bundles without deploying it.

Checked in Chrome on 10 Dec 2026 with the preview: sign-in (wrong and right password), adding paints and painters, a change from a second device appearing within 20 seconds, both devices saving at once, an order through the three steps, staying signed in after reload, and sign-out. The launcher version (no server) still opens without sign-in and uses browser storage. A local Wrangler run confirmed the public site serves only the page, scripts, styles, and pictures. Accounts were checked in the preview the same day: each account's theme, shop badge or logo, "Signed in as" label, separate paints and orders, the WhatsApp shop name, and the header at phone width. The live Worker (`https://sutha-traders.vaigunda-anand3.workers.dev`) runs the shared-password version until this change is pushed and `STAFF_ACCOUNTS` is set.

## Future scope

- **Automatic WhatsApp updates.** Send purchase-linked point updates only to painters who opted in. This requires Meta’s WhatsApp Business Platform, a registered business number, an approved template, billing, and a backend to keep credentials out of the browser. Confirm the approved message category and its applicable pricing before launch.
- **Redemption.** Agree on what points can buy and how staff record a redemption before implementing it. Record redemptions so the resulting balance remains traceable.

## Suggested skills

- `implement` for agreed changes to the working portal.
- `diagnosing-bugs` for launcher, Chrome, storage, or points defects that need reproduction.
- `imagegen` if a future design revision calls for new photography. Keep the supplied logo unless the user requests an update.
- `openai-docs` if the next session needs to troubleshoot Chrome extension access from Codex.
