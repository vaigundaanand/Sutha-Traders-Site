# Sutha Traders Painter Rewards — Handoff

## Status

The first working version is in the Sutha Traders workspace. Start with `index.html`. Use the earlier preview pages as design references. The portal has passed Node and Chromium checks. The shop Mac smoke test remains to be confirmed, and the real paint catalogue is pending. The workspace is a local Git repository (branch `main`), and the app has been built for local use on the shop computer.

## Agreed scope

- **One shop computer and one designated Chrome profile.** Plain HTML, CSS, and JavaScript. Browser storage holds the records, and the launcher serves the static files on loopback.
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
| `rewards.test.mjs`, `order-helpers.test.mjs` | Automated tests for points, purchase history, retries, cancellations, consent, backup integrity, search, quick litres, and points summaries. |
| `docs/superpowers/specs/` | Design notes for the novice-friendly screens (2026-12-10). |
| `sudha-traders-logo.png` and `painter-colour-hero.jpg` | User-supplied logo and the original ImageGen photo used by the working portal. |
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
node --test rewards.test.mjs order-helpers.test.mjs
```

All 19 tests passed. The new screens were also checked in Chrome on 10 Dec 2026: adding a painter during an order, quick litre buttons, Enter not saving, the saved box, the points table, and cancelling. The earlier Chromium notes below apply to the first version. Chromium also verified keyboard dropdown selection, fractional points, persistence after reload, historical rates after an edit, voiding, WhatsApp drafts, backup download and recovery, and mobile overflow. The automated browser served the local files through intercepted requests. The execution sandbox blocked the real loopback listener, so the Mac launcher itself still needs its first successful run outside that sandbox. Chromium’s normal launch hit a macOS Mach port permission error. Single-process Chromium worked for the automated checks.

## Running on Windows

Not yet run on a Windows machine: written and tested on a Mac only (the server script, its file types, and the port-in-use message).

1. **Install Python 3 once** from https://www.python.org/downloads/. In the installer, tick **Add python.exe to PATH**, then click **Install Now**. If Python is missing, the launcher says so.
2. **Copy these files into one folder** on the Windows computer (for example `Documents\Sutha Traders Portal`): `index.html`, `portal.css`, `portal.mjs`, `rewards.mjs`, `order-helpers.mjs`, `combobox.mjs`, `sudha-traders-logo.png`, `painter-colour-hero.jpg`, `Start Portal.bat`, `serve_portal.py`. The other files (tests, design pages, docs, `.git`) aren't needed to run it.
3. **Double-click `Start Portal.bat`.** A black window opens and Chrome opens at `http://127.0.0.1:8765/`. Keep the window open while using the portal, and close it to stop. If Windows shows "Windows protected your PC", choose **More info → Run anyway**.
4. **Move existing records**: on the old computer use **Backup → Download JSON backup**; on Windows use **Backup → Restore** with that file. From then on, record orders on one computer only, because each computer and browser keeps its own records.
5. Run the Launch and verify checks above on Windows before entering real data.

The Windows screens use the Segoe UI font instead of Avenir Next; layout and behaviour are the same.

## Future scope

- **Automatic WhatsApp updates.** Send purchase-linked point updates only to painters who opted in. This requires Meta’s WhatsApp Business Platform, a registered business number, an approved template, billing, and a backend to keep credentials out of the browser. Confirm the approved message category and its applicable pricing before launch.
- **Redemption.** Agree on what points can buy and how staff record a redemption before implementing it. Record redemptions so the resulting balance remains traceable.

## Suggested skills

- `implement` for agreed changes to the working portal.
- `diagnosing-bugs` for launcher, Chrome, storage, or points defects that need reproduction.
- `imagegen` if a future design revision calls for new photography. Keep the supplied logo unless the user requests an update.
- `openai-docs` if the next session needs to troubleshoot Chrome extension access from Codex.
