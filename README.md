# KH Delivery

KH Delivery is a web app for Kow Hock that tracks every delivery order from AutoCount to the customer's door.
Delivery orders sync from AutoCount every 5 minutes. Office staff plan routes and assign drivers and lorries.
Drivers use a phone app to navigate, mark jobs delivered with a photo, and the customer automatically gets a
WhatsApp confirmation. It also works out each driver's points and daily commission, and produces trip forms for payroll.

Built with Next.js, Supabase and Tailwind.

## What's inside

| Page | Who | What it does |
|---|---|---|
| `/dashboard` | office | Counts for today / this week / this month, month calendar of DOs; tap a day for its DOs by status with customer, driver and items. Admins also get **Activity**: every DO action (`status_events`) and lorry action (`lorry_events`) on that day (today until one is tapped), newest first, with who did it — filter by person; actions with no person are the AutoCount sync. An admin with branches sees only theirs: DOs they deliver, sold or help deliver, and lorries they own or borrow. Outstanding notes, account changes and points / commission aren't recorded yet (read only) |
| `/deliveries` | office | Board of DOs by status (today by default), assign drivers, updates live |
| `/drivers` | office | Driver status: each driver's orders from date to date, split into trips; drag orders to plan trips. Opens on your own branch's drivers; switch branch with the dropdown |
| `/lorries` | office | Each lorry's driver and what it's doing today; change driver (asks first if the lorry or driver is taken), book maintenance, history |
| `/trip-form` | office | A driver's daily (one day) or monthly (date range) trip form with points and commission; PDF via print, or Excel. A DO the driver didn't mark in the app can be typed into an empty box and saved to that day. What the office types (monthly Remarks such as OFF / MC, daily Lorry checking and Trip) saves as you leave each box (`trip_form_notes`), so it's kept day by day until month end |
| `/trip-form` (Pengerang) | office | A Pengerang driver's **daily** form is Pengerang's own paper form (landscape, `components/PengerangTripForm.tsx`): one row per trip with its DOs stacked (Debtor code, DO no., location, cement bags from the DO's `CEMENT (50KG/BAG)` lines), and the trip's OUT / BACK / KM from the driver app. Time in, cash, cement stock and lorry checks are left to fill in by hand. Rules: `lib/pengerang-trip.ts` |
| `/trip-form` (Pengerang, date range) | office | Pengerang's summary sheet (`components/PengerangSummary.tsx`), one row per DO; pick **All drivers (summary)** for every Pengerang driver on one sheet. Materials value = DO subtotal − transport charges (AutoCount amounts before tax); the office keys in each DO's **Cost** (saves on leaving the box, `delivery_orders.cost`); gross profit = materials − cost, margin = profit ÷ cost. Lorry meter Out = that lorry's previous KM, In = the KM keyed in at Time back to branch; Charges = the DO's TRANSPORT CHARGES line, else FREE. PDF and Excel. Rules: `lib/pengerang-summary.ts` |
| `/outstanding` | office | Notes on DOs that still need something done (CN, edit DO, …), until cleared |
| `/orders` | admins | SO list with search, status and date filters (SOs aren't synced from the API yet — see below) |
| `/orders/[id]` | admins | SO detail with AutoCount fields, its DOs (one SO can have many), POD photos, timeline |
| `/driver` | drivers | Phone view: today's jobs, Waze/Maps/Call, start → delivered with photo, or failed with reason, WhatsApp buttons |
| `/driver` (Pengerang) | drivers | Timed per trip: **Start delivery** on any DO starts every DO of its trip (time out from branch), **Delivered** per DO as usual (own time, photo, WhatsApp), then key in the lorry's KM and tap **Time back to branch** once for the trip (`trip_runs`) |

Roles: **admin** and **dispatcher** (office staff) with branches set on their profile (`KS` or `KS,MS`)
see only those branches and plan only DOs their branches deliver; with no branch (or `ALL`) they see
everything. An admin with a branch keeps every admin power (Admin access, void, DO history, points,
Sales orders) for that branch only — how a franchise's admin is set up. **driver** only sees their own jobs.

Franchises (`franchise: true` in `lib/branches.ts`, and `franchise_branches()` in the database: GLG, Wei
Chong) are kept apart in the database too: anyone whose branch includes one reads and changes only their
branches' DOs (only those their branch delivers — franchises never hand over or get handed DOs), SOs, lorries, people, trip forms and points switch, and their admin only edits their own
branch's users. A franchise admin can't give anyone a branch outside theirs, so new franchise accounts
get their branch from an HQ admin:

```sql
update profiles set role = 'admin', branch = 'GLG', full_name = 'GLG admin'
where id = (select id from auth.users where email = 'glg-admin@company.com');
```

## Setup (about 15 minutes)

1. **Install** [Node.js 20+](https://nodejs.org), then in VS Code's terminal:
   ```bash
   npm install
   ```
2. **Create a Supabase project** at [supabase.com](https://supabase.com) (pick the Singapore region, it's closest to Malaysia).
3. **Create the database**: Supabase → SQL Editor → paste all of `supabase/schema.sql` → Run.
   Changing the database later: put the change in `supabase/upgrade.sql`, run it, copy it into `schema.sql`, then empty `upgrade.sql` (steps at the top of that file).
4. **Connect the app**: copy `.env.example` to `.env.local` and fill in the URL and anon/publishable key from Supabase → Project Settings → API.
5. **Create users**: easiest from the app, once you're an admin with every branch: set `SUPABASE_SERVICE_ROLE_KEY`
   (Supabase → Project Settings → API → service_role; server only, in `.env.local` and on the host), then
   Deliveries → Admin access → **Accounts** makes a login with its role, branch and name, and resets forgotten
   passwords. Only admins with no branch (or `ALL`) see it; branch and franchise admins don't.
   Or by hand: Supabase → Authentication → Users → Add user → Create new user, tick *Auto Confirm User*.
   For a username login, use the email `<username>@khdelivery.my` (e.g. `ali@khdelivery.my` signs in as `ali`;
   lowercase, no spaces). It's never emailed, so reset forgotten passwords from that same Users page.
   Real emails also work — type the full email at sign-in. Everyone starts as a `driver`. Make yourself admin in the SQL Editor:
   ```sql
   update profiles set role = 'admin', full_name = 'Ying' where id = (select id from auth.users where email = 'you@company.com');
   -- office staff:
   update profiles set role = 'dispatcher' where id = (select id from auth.users where email = 'staff@company.com');
   -- drivers: just set their display name
   update profiles set full_name = 'Ali' where id = (select id from auth.users where email = 'ali@khdelivery.my');
   ```
6. **Run it**:
   ```bash
   npm run dev
   ```
   Open http://localhost:3000 and sign in. DOs arrive from the AutoCount sync (below).

## Deploy

Push to GitHub → import the repo on [vercel.com](https://vercel.com) → add the env variables from `.env.example`
(not the AutoCount or sync ones, those are only for the office PC) → Deploy.
Drivers open the link on their phone and use **Add to Home Screen** (Safari share menu on iPhone, ⋮ menu in Chrome on Android) so it behaves like an app.

## WhatsApp from the company number (optional)

When a driver taps **Delivered**, the server WhatsApps the customer "delivered" + the POD photo from one
company number (Meta's WhatsApp Cloud API). The driver's card then shows ✓ and the office sees
"WhatsApp sent" (or why it failed, with **Retry**) on the order page. Without these settings, drivers keep
using their own WhatsApp buttons, and they're also the fallback when a send fails.

1. **Number**: a SIM or landline that is *not* on the WhatsApp / WhatsApp Business app (delete that account first if it is).
   Once on the API you can't open it in the WhatsApp app.
2. **Meta Business account**: [business.facebook.com](https://business.facebook.com) → create it with the company's details.
   Later, Business Settings → Security Center → *Start verification* (SSM docs) to lift the 250-customers-a-day limit.
3. **App**: [developers.facebook.com](https://developers.facebook.com) → My Apps → Create app → *Business* type → add **WhatsApp**.
   WhatsApp → API Setup → *Add phone number*, verify it by SMS/call. Copy its **Phone number ID**.
4. **Permanent token**: Business Settings → Users → System users → Add (Admin) → *Assign assets*: the app (full control)
   and the WhatsApp account → *Generate token*, never expires, ticking `whatsapp_business_messaging` and
   `whatsapp_business_management`. (The token on the API Setup page expires in 24 hours: only for testing.)
5. **Template**: WhatsApp Manager → Message templates → Create → category **Utility**, name `delivered_photo`,
   language English. Header: **Image** (upload any sample). Body, e.g.:
   ```
   Hi {{1}}, your order {{2}} has been delivered. Thank you for choosing Kow Hock!
   ```
   {{1}} = customer name, {{2}} = SO (DO) number. Submit and wait for *Active*.
   Optional: the same body with no header as `delivered_text`, for deliveries without a photo.
   For Malay, create it in language Malay and set `WHATSAPP_TEMPLATE_LANG=ms`.
6. **Payment**: WhatsApp Manager → add a card (per message; utility messages cost a few sen in Malaysia).
7. **Settings**: put `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_DELIVERED`
   (and optionally `WHATSAPP_TEMPLATE_DELIVERED_NO_PHOTO`, `WHATSAPP_TEMPLATE_LANG`) in `.env.local` and in Vercel → Settings →
   Environment Variables, then redeploy.

Test: mark a test DO delivered with your own mobile number as its contact phone.

## AutoCount sync (office PC)

The office PC (on the same network as AutoCount) runs `scripts/autocount-sync.bat`, started by Windows Task Scheduler
at startup. Every 5 minutes it copies new and changed DOs from AutoCount into Supabase, and logs to `autocount-sync.log`.
Only DOs AutoCount actually changed are written (each write reloads every open office page), and SO ↔ DO
linking runs only for the DOs just saved (`sync_autocount_links_for`). The full linking pass over every DO and
SO runs once when the sync starts and once each evening from 20:00, as a safety net.
The project is cloned to `C:\kh-delivery`, with its own `.env.local` (not in git, so copy it there by hand).

**Getting new code onto the office PC.** Only needed when the sync changed (`scripts/autocount-sync.ts` or the `lib/` files it uses).
Page changes go live through Vercel and don't need the office PC.

1. On your own computer: commit and push to GitHub.
2. On the office PC, either:
   - **restart the PC** (or Task Scheduler → the sync task → *End*, then *Run*). The `.bat` runs `git pull` and
     `npm install` itself before it starts; or
   - update by hand, then restart the task as above:
     ```bat
     cd C:\kh-delivery
     git pull
     npm install
     ```
3. If the change came with database changes in `supabase/upgrade.sql`, run that in Supabase → SQL Editor **before** step 2.
4. Check `autocount-sync.log`: the newest `===== … starting` block should show the pull and a sync run without errors.

If `git pull` fails (usually because a file was edited on the office PC), run `git status` to see which file,
then `git checkout -- <file>` to throw that edit away and pull again. Task Scheduler doesn't need changing
when the code changes.

## How data gets in

The AutoCount sync (`scripts/autocount-sync.ts`) reads every **account book** on the same API and login:
the M book (`AUTOCOUNT_DB_NAME`: GP, PD, KS, MS, PT, SL; NB2's NBD- DOs are no longer used — skipped by the sync and hidden on Deliveries, see `RETIRED_DO_PREFIXES`) and the branches with a book of their own
(`accountBook` in `lib/branches.ts`: Ulu Tiram `AED_KHTIRAM`, Jaya Mas (Taman Timor) `AED_KHNJ`, Kuala Selangor
`AED_KHKS`, Pengerang `AED_KHPGR`, CG `AED_KHCG`; franchises GLG `AED_GLGBM`, Wei Chong `AED_WCHM`). A new book only needs a line there — no `.env.local` change.
From each book it reads two kinds of documents and saves both as DOs through `importAcDeliveryOrders()` in `lib/autocount.ts`:
- **Delivery orders** (`deliveryorder/select`): in the M book GPD-, PDD-, KSD-… — the prefix is the delivering branch.
  In a branch's own book every DO is that branch's (delivering and selling), whatever its number (UTDO-/DOKKC-, NJDO-/TTDO-…).
- **Inter-company invoices** (`invoice/select`): only Doc. Nos starting with `M-` in the M book (`M-PT-00000483` is a
  PT delivery), or the branch's `K-` prefix in its own book (`K-UT-`, `K-TT-`, `K-PR-`, `K-CG-`; Kuala Selangor has none,
  so its invoices aren't read). Between the group's companies the branches deliver on these instead of a DO. Every other invoice is ignored.
- A book that fails doesn't stop the others. Each keeps its own last-sync time (`sync_status` row `autocount:<database>`);
  "synced … ago" on the Deliveries page (`autocount`) only moves when every book synced.
- Check the logins: `npm run autocount:check` (every book) or `npm run autocount:check -- AED_KHCG`.

Rules:
- Matched by Doc. No., so syncing again updates AutoCount's fields but never the driver, trip,
  status or delivery date set in this app. `doc_date` keeps AutoCount's Doc Date.
- Contact phone follows AutoCount (the DO's Deliver Phone 1, else Deliver Contact, else the debtor's Phone 1),
  like the other AutoCount fields: a phone typed in the app is replaced the next time the DO changes in
  AutoCount. When it changes, the DO's history shows "Phone changed in AutoCount" (or "Customer changed in
  AutoCount" if the debtor changed too) with the old and new phone.
- Branches: DO prefix / `M-<branch>` = delivering branch, Sales Location = agent's branch. Mapping in `lib/branches.ts`.
- One-time backfill: `npm run autocount:sync -- --days 14` (goes one day at a time, because the API slows
  down on long results; days that fail are listed at the end so they can be run again). Add `--book UT,CG`
  (branch code, database name, or `M`) to backfill only some books.

What the IPS AutoCount API doesn't send (asked for; the app fills them in once it does):
- item lines on invoices (`M-` DOs have none: the office types them on the Deliveries card, one per line,
  saved in `item_note`, which syncs never touch — `lib/item-note.ts`), created time and created user, Transfer From / To
  (so SO ↔ DO links and SOs aren't synced yet), and the ICB fields.

`importAcSalesOrders()` is kept for the SO sync (`salesorder/select`) still to be built.

## Things to customise

- WhatsApp message wording: `lib/whatsapp.ts`
- Staff screens in English or 中文 (EN / 中文 toggle in the top bar, remembered per device): the words are in
  `lib/i18n-staff.ts`. So far: top bar and navigation, Deliveries and Driver status. Only the screens' own words change —
  customer names, addresses, remarks, items, special order reasons, DO / SO numbers and printed documents stay as they are.
  The driver app's EN / BM words are separate: `lib/i18n.ts`.
- Failure reasons for drivers: `FAIL_REASONS` in `components/JobCard.tsx`
- Accent colour: `--color-brand-*` in `app/globals.css`
- Special DO numbering (`SDO-000001`): the `do_no` default in `supabase/schema.sql`
- Special orders (reason, items, print as a Delivery Order, void), every branch (`SPECIAL_ORDER_BRANCHES`): `lib/special.ts`.
  Kurang Hantar, Ambil Barang and System Down have items (item / UOM / qty) and print. Kurang Hantar: only admins and the
  dispatchers ticked on Deliveries → Admin access make / edit / print it. Ambil Barang and System Down: any staff opens,
  edits and prints them. Once printed, only admins and those ticked dispatchers can edit any special order. No special
  DO is deleted: only admins void it (kept, shown as VOID). The letterhead on the printed sheet: `COMPANY` in
  `components/SpecialOrderSheet.tsx`.
- Who can change points: admins, plus dispatchers ticked **Edit points** on Deliveries → Admin access
  (`lib/access.ts`, enforced in the database by `guard_points`). They change them on Driver status, or on the
  Deliveries card (⭐ below the remarks; their own branches' DOs). "Calculate missing points" stays open to all staff,
  and anyone who can make / edit a special DO sets its points on the special DO form.
- Points per branch: Deliveries → Admin access → **Points per branch** (admins only, saved in `branch_settings`).
  Off = the branch's DOs earn 0 points (`lib/geo.ts`); switching updates its DOs not delivered yet, never delivered / failed ones.

## Development

Before every commit, run the same checks GitHub runs on every push (`.github/workflows/ci.yml`):
```bash
npm run typecheck && npm test && npm run build
```
- Business rules live in `lib/` with tests next to them (`*.test.ts`); server actions are in `app/actions/`, one file per area.
- Database changes: write them in `supabase/upgrade.sql`, run it in Supabase → SQL Editor, copy them into
  `schema.sql`, then empty `upgrade.sql` (steps at the top of that file). If the change goes with sync changes,
  run the SQL **before** the office PC pulls the new code.
- Commit messages start with what kind of change it is: `feat:`, `fix:`, `ui:`, `api:`, `refactor:`, `docs:`, `chore:`.

## Next ideas

- Sales order sync from the API (`salesorder/select`)
- Reports: on-time rate per driver, failed deliveries by reason
- An alert when the office PC sync stops (`sync_status` older than ~15 minutes)
