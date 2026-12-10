# Novice-friendly order, painter and paint screens — design

Date: 2026-12-10 · Status: approved in brainstorming, awaiting spec review

## Goal

Someone who has never used the portal can add paints, add a painter, and record an order without help, and an experienced staff member is no slower than today.

## Decisions made

| Question | Decision |
| --- | --- |
| Order screen shape | One page with three numbered parts (not a step-by-step wizard, which costs extra clicks per sale). |
| Painter not on the list | The add-painter form opens in place below the search, pre-filled from what was typed. No pop-up. |
| Picking paints | A type-to-find search box. Clicking it empty lists every paint. |
| Entering amounts | Litres stay; each line gets **+1 / +4 / +10 / +20** litre buttons that add to the current value. |
| Points summary on the home page | A painter points table under the order form, plus the chosen painter's figures in part ①. Shop-wide totals were not chosen. |
| Wording | Products → Paints, Pts/L → Points per litre, Archive → Hide from orders, Void → Cancel order. |

## 1. New order screen

### ① Who is buying?
- One search box: "Type painter name or phone".
- Matching (case-insensitive): the query is split into a **name part** (everything that is not a phone-like run) and a **digits part** (a run of digits, spaces, `+`, `-`, brackets). A painter matches when their name contains the name part (if any) and their stored phone contains the digits part (if it has 3 or more digits). Example: `Ravi 98765 43210` matches Ravi Kumar, +91 98765 43210.
- The list shows name, `+phone` and current points. Arrow keys move, Enter picks, Escape closes.
- When the search has text, the last list entry is **+ Add "…" as a new painter**. When nothing matches, it is the only entry.
- Choosing it opens the add-painter form **in place below the search**. Name and mobile are pre-filled from the name and digits parts of the query, and the WhatsApp box is ticked. Buttons: **Add & use this painter**, **Cancel**. It uses the existing `savePainter` rules and error messages (for example a duplicate phone).
- A painter added here is saved immediately, even if the order is then abandoned.
- Once a painter is chosen, part ① collapses to `✓ Ravi Kumar · +91 98765 43210 · Change`, followed by four small figures for that painter: **Total points**, **This month**, **Orders so far**, **Last purchase**. **Change** reopens the search. This answers "how many points do I have?" at the counter.

### ② What paint did they buy?
- A table of the paints in this order: paint name with "N points per litre" under it, a litres box, **+1 +4 +10 +20** buttons, points, and ✕ to remove.
- Below it, a search box: "Add a paint — type its name". It lists active paints whose name contains the text, each showing its points per litre. Clicking the box while it's empty lists all paints.
- Picking a paint adds a line and focuses its litres box. Picking a paint that is already in the order focuses that line's litres box instead of adding a second line.
- Quick buttons add to the current litres: empty counts as 0, an invalid value is replaced by the button's amount, and a result above 9,999.99 is not applied (the field keeps its value and shows the usual limit message).
- Hint under the table: "Two 4-litre cans? Tap +4 twice."

### ③ Check and save
- Total points, "*Name* has now", "After this order", and **Purchase date: Today · change** (change reveals the date field, latest date today).
- A large **Save order** button. Pressing Enter in any search or litres box never saves the order. Only the button saves.
- Save errors appear next to the button, as today.

### After saving
- A green box: `✓ Saved ST-00001 — Ravi earned 40 points` / `Ravi now has 40 points.` with **Send WhatsApp message** (only for painters who opted in), **View order**, and **Start next order**.
- The form underneath is already cleared, **including the painter** (today it keeps the painter). **Start next order** hides the green box and focuses the painter search. Editing the new order also hides it.

### Painters' points (below the order form)
- A **Painters' points** table under the order form with the columns Painter · This month · Total points · Last purchase.
- Sorted by total points, highest first (ties by name), with rank numbers 1, 2, 3…. It shows the top 10, plus a **See all painters** link to the Painters page.
- Clicking a painter's name opens History filtered to that painter.
- Painters with no purchases show 0 and "No purchases yet" and sort last. With no orders at all, the table says "Painters' points will appear here after the first order."
- It updates immediately after an order is saved or cancelled, and when another tab changes the records.

### Figure definitions (used by the table, part ① and the Painters page)
- **Total points**: the sum over the painter's orders that are not cancelled. This is the same as the current balance, because the portal only earns points.
- **This month**: the same sum, limited to orders whose purchase date is in the current calendar month in shop time (India).
- **Orders so far**: the number of orders that are not cancelled.
- **Last purchase**: the latest purchase date among orders that are not cancelled, shown as "Today", "Yesterday" or a date such as "8 Dec 2026". "No purchases yet" if there are none.

### First time ever
- When there are no active paints, New order shows a "Welcome! Three steps to your first order" box instead of the form: 1 Add your paints (button to the Paints page), 2 Add a painter (can be done during the order), 3 Record the order and send WhatsApp.
- Having no painters no longer blocks the form, because painters can be added in part ①.

## 2. Other pages and wording

- Navigation: New order · **Paints** · Painters · History · Backup. The Paints page's address becomes `#paints`.
- Paints page: Archive/Reactivate become **Hide from orders**/**Show in orders**. Badges are **In use**/**Hidden**. The rate column and field are labelled **Points per litre**.
- Orders: the dialog's Void becomes **Cancel order**, "Reason for voiding" becomes **Why is this order cancelled?**, and the badge becomes **Cancelled**. A reason is still required and the record is kept.
- Every add form gets examples: "e.g. Premium Interior Emulsion", "e.g. 5", "e.g. Ravi Kumar", "e.g. 98765 43210".
- The Painters page table gains **This month** and **Last purchase** columns, so "See all painters" shows the same figures for everyone.
- On narrow screens, the Paints and Painters add forms appear above the list.
- The WhatsApp message wording is unchanged (already approved).

## 3. Structure

- **`rewards.mjs`**: unchanged. The data format, points rules and backups stay as they are, and existing records keep working.
- **`order-helpers.mjs`** (new, no browser APIs, unit-tested): `matchPainters(painters, query)`, `matchPaints(products, query)`, `splitNameAndPhone(query)`, `addLitres(text, step)`, and `painterSummaries(data, today)`, which returns each painter's total, this month, orders so far and last purchase, already sorted.
- **`combobox.mjs`** (new): one accessible type-to-find list used for both painter and paint search. It follows the ARIA combobox pattern (`role="combobox"`, a `listbox`, `aria-expanded`, `aria-activedescendant`, arrow keys, Enter and Escape).
- **`portal.mjs`, `index.html`, `portal.css`**: the new order screen, renames, welcome box and saved box.

## 4. Testing

- New Node tests in `order-helpers.test.mjs`: name, phone and mixed matching, the split pre-fill, hidden paints excluded, and `addLitres` exactness (two +4 taps give exactly 8, empty and invalid input, the upper limit), and `painterSummaries` (cancelled orders excluded, the month boundary, sort order and ties, painters with no purchases last).
- Existing `rewards.test.mjs` must still pass unchanged.
- Manual Chrome check: a fresh profile shows the welcome box; add a paint; record an order for a new painter from part ①; use the quick buttons; Enter never saves; the saved box and WhatsApp link work; Cancel order works; reload keeps everything.
- The handoff note's smoke test and wording are updated to match.

## Out of scope

Can sizes per paint, points redemption, automatic WhatsApp sending, and any change to the stored data format.
