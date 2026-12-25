# Zenvora Loop — notes for Claude

Multi-organization planner + feature platform (Abbi's Dental Care is the main org). Plain HTML/CSS/JS, no framework,
Firebase Auth + Firestore (Spark plan). Hosted on GitHub Pages at https://app.abbisdentalcare.com: `.github/workflows/pages.yml` deploys `public/` on every push to main (`noindex`). `firebase-hosting.yml` is a manual-only option for a private repo later.

## Layout: core + one folder per feature
```
core/                 the platform: sign-in, Super Admin (onboard / offboard organizations), Organization page,
                      Planning Board (tasks, team tasks), Home frame, the left "Features" menu, the feature registry
features/payroll/     Attendance & payroll: check-in/out, team attendance, regularization, work timing, pay
features/dental-clinic/  Dental clinic: patients, appointments, billing, accounts, reports, clinic reminders
features/_template/   copy this to start a new feature (README inside)
build.py              joins everything → public/index.html + firestore.rules (both GENERATED: never edit them)
```
Each feature folder: `feature.json` (name, order, enabled) · `tab.html` · `view.html` · `css/*.css` · `js/*.js`
(ending with `99-register.js`) · `rules.part` (its Firestore rules, placed inside `match /orgs/{o}`).

## Golden rules (read these first)
1. **Edit `core/` or `features/<name>/`, then run `python3 build.py`.** `python3 build.py --check` says if the
   generated files are out of date. Commit the rebuilt `public/index.html` and `firestore.rules` with your change.
2. **Core never calls a feature's functions by name.** It asks the registry (`core/js/03-feature-registry.js`):
   views, menu, route, home widgets, person fields, board panel, task links, reset/start hooks. A feature plugs in
   with `ZL.add({...})` in its `js/99-register.js`. Features may use anything in core (helpers, `cloud`, `state` …).
3. **One feature talks to another only through `api`:** `ZL.api('payroll')` / `ZL.api('dental-clinic')` (null when
   that feature isn't built). Example: Clinic → Accounts → Staff salary uses `PAY().attSummary(...)`.
4. **Prove a feature is removable** after changing links between parts:
   `python3 build.py --only payroll` / `--only dental-clinic` / `--only ""` (core only) write to `build/`.
   Lint each for undefined names (eslint `no-undef`): there must be none.
5. Everything is still ONE page and ONE script (one global scope). Order: core/js (file-name order) → each feature's
   js (feature `order`, then file name) → core/boot.js. CSS: core/css `NN < 50` → features' css → core/css `NN >= 50`.
   Only *top-level code that runs immediately* depends on this order.
6. **Look: Mint Glass** (`core/css/97-mint-glass.css`, loads last): teal `--accent` #0D7D72, mint `--mint` #3FBFAD, soft teal → white page, white 24px cards, pill buttons, Outfit font; dark mode tokens there too. Phones (≤760px): the top tabs become a floating bottom bar; the clinic menu a swipeable pill row. Style new parts with the tokens (`var(--accent)`, `--paper`, `--line`, `--muted`), never fixed indigo/teal hexes.
7. Keep the house style: compact one-line handlers, template strings for HTML, `esc()` on every user value, `inr()` for money.
8. Rules: edit `core/firestore.rules` or `features/<name>/rules.part`, rebuild, and tell the user to publish
   (`pbcopy < firestore.rules`, then Firebase console → Firestore → Rules → Publish).
9. The user deploys with `git add -A && git commit -m "…" && git push`.

## Core — `core/js/`
| File | What's inside |
|---|---|
| 01-core-utils-state | constants, `$`, `esc`, dates (`dayKey`, `shiftDay`, `parseDay`, `todayKey`), planner state, task logic |
| 02-shared-helpers | `inr`, `fullName`, `firstName`, `numberTables`, `kpi`, `tbl`, `docsOf`, `paidSum`, `hm`, `hm12`, `hms`, `tsMs`, `monthBounds`, `monthLabel`, `mShift`, `days`, `greet` |
| 03-feature-registry | `ZL` (add / api / each / part / views / linkOwner), `openLink`, `resetFeatures`; the list of hooks |
| 04-render-routing-menus | `render`, `setView`, `renderSoon`, URL routing (features add theirs via `route`), drag-to-reorder top tabs |
| 05-feature-menu | reorderable sub-menus (`ordered`, `saveOrd`), the left **Features** menu `renderSideNav` (built from `views` + `menu`) |
| 06-planner-board | Planning Board: kanban, calendar, all tasks, insights + charts, add form, task panel, reminders/notifications; minimal look (core/css/98-planner-minimal.css): "+ Add task" opens the `#addOv` pop-up (`openAdd(day)`, same `#addForm` fields), short column names `COL_SHORT`, cards = title · priority dot · tags · who |
| 07-toolbar-navigation | toolbar buttons, keyboard shortcuts (features add `key`), export/import |
| 08-cloud-auth-login | Firebase start-up (`boot`, `startUser`), `refreshTabs`, `plannerCfg`/`remOn`/`agendaOn`, sync (`pushChanges`), sign-in & passwords, `FEATURES` (Super Admin switches; features add `flags`) |
| 09-team-tasks | Jira-style assignment: `setAssignee`, shared tasks (`orgs/{id}/tasks`), people directory, avatars, assignee bar, Team dialog, `isMine` |
| 10-organization | People (List / Org chart; Add / Edit person pop-up `orgDialog` with a Details section plus one section per feature `person.sec`, e.g. Clinic access, Attendance) and Organization (`orgOrg`: sign-in link, Planning Board switches, who can give tasks, support access, plan & invoices). A feature may show both inside its own page via `orgHost` (the Clinic: first two tabs of Clinic setup; `orgHostHtml(sec)` into an element with class `orgbody`, `orgRefresh()`, `orgOpen(sec)`) |
| 11-super-admin | Super Admin: onboarding / offboarding organizations, features, plans, support view |
| 12-home | Home frame: layout, Customize, core widgets (tasks, team, quick actions, notes, Super Admin widgets); features add `home.widgets` |
| boot.js | starts the app, test hook `window.__zl` (features add via `expose`) |

## Payroll — `features/payroll/js/`
| File | What's inside |
|---|---|
| 01-attendance-regularization | leave + regularization requests: `regLoad`, `regSubmit`, `lvSubmit` (for `att.req.uid`), approvals (`attApprovals`, `reqTable`, `lvDecide`, `regDecide`, `reqPendingN`, Home `wRegs`); `leaveOn(uid, day)` = approved leave |
| 02-attendance | Attendance (`att`, check-in/out `punch`, team (today's counts + month list `attTeam`, per-person pop-up `attPop`, `att.pop`), tiles `attTiles`, calculation `attCalc`, month editor, work timing `wtFields`/`wtRead`, `attSummary`, pay, incentives). `attSummary(events, month, person)` picks the rules by month. **From Dec 2026** (`NEW_RULES_FROM`, `attSummaryNew`): Sundays are holidays and their number (from the joining date) is the leave allowed; any day without a check-in takes one; leave balance = allowed − taken; unused leave is paid as extra days once the month is over; **short days** (day rate) = leave beyond the balance, plus 0.5 for a day short by half the shift or more when no balance is left (then not also short hours); **short hours** (hour rate) = finished days' late check-in, early leaving and break longer than set, ignored up to `SHORT_GRACE_MIN` (10) a day; **OT** (hour rate × OT rate) = after the shift end + working through the break, not set off against short hours; a Sunday worked has no short hours, only time beyond the shift length is OT; not one day present = nothing paid; Attendance not required = full salary. The current month pays only what is earned so far (`ahead` / `aheadAmt`). **Before Dec 2026** (`attSummaryOld`, do not change: paid months): 4 leave days a month earned by working, short days/hours (over 15 min) count as leave, excess deducted, unused paid, overtime = beyond the shift length; screens say "old rules" |
| 03-home-widgets | Home: Check in / out, Mark attendance (`attHome`) |
| 04-attendance-summary | **Attendance summary** (`att.mode` 'me'): `atsHtml` one person's week, the month's five tiles (`attTiles`, no money), tabs week / Leave / Regularisation; Proxy attendance people and managers get the staff row (`atsTeam`, `att.sel`) and check in / out and request for the person picked; request dialog `reqOpen` |
| 99-register | flags attendance + payroll, view `attendance` (key 5), Home widgets, person fields, `api` for other features |

## Dental Clinic — `features/dental-clinic/js/`
| File | What's inside |
|---|---|
| 01-core-patient-list | clinic data (`cl`, `can`/`canW`, `CSECS` pages, `CI` icons, `PAY()`), `renderClinic`, Patients list & search |
| 02-patient-record | patient profile, treatments, medicines/Rx, billing tab, prescriptions and reports print (`printDoc`), visits, photos |
| 03-appointments | Appointments page, minimal: pinned bar (date, Day / Week, doctor multi-picker `cl.aDocs`, status filter `cl.aStat`, List / Timeline `cl.aView`); Timeline = 15-minute lines over clinic hours, booked lines tinted with `docColor`, tap a free time to book, drag a visit onto a free time (`.ap-line[data-drag]`); visit pop-up `apPop` (`cl.aOpen`: 6-step tracker, next step, back a step, reschedule / missed / cancel / change doctor); booking pop-up `clBookForm` (doctor chips, free-time chips from `bkTaken` with `cl.bkDay`, length chips; hidden `#bkDoc` / `#bkTime` / `#bkDur` feed `clSaveBook`); auto-missed; `apptDocForm` / `saveDocFix` (correct a visit's doctor) |
| 04-shared-ui | report date range bar, charts (`stackChart`, `hbarChart`) |
| 05-accounts-core-overview | Accounts: four tabs `ACC_GROUPS` (Overview · Expenses [All · Clinic · Lab · Materials · Pharma · Consultants · Staff salary] · Cash · Setup) with chips = pages `ACC_TABS` (`cl.acc.tab`, also the address), chip-row buttons `accActions`, one notice `accNotice`, view-only Overview (3 figures, 6-month chart + expenses by source `ovRows`), `commitStatus` (skips salary / consultant commitments), `clAccLoad`, payment-due helpers (`dueFor`, `svcMonth`, `payState`), audit (`withHist`, `auditDelete`), `expensesOf`, `consTot` (consultant balance = fees + To pay changes − payments, used everywhere), `catOf` (a vendor bill counts under its vendor's type) |
| 06-accounts-expenses-petty-vendors | expense form, Expenses → All / Clinic (`accExpenses`, "commitments not entered" card `commitCard`), Lab / Materials / Pharma vendors (add, edit incl. type) and bills |
| 07-accounts-consultants-salary | Consultants (list, selected doctor: To pay + **Change to pay** / Undo of the newest only, every fee of every month with Edit / Remove fee `consFeeEdit` (reason needed; `feeWarn` asks first when the fee's month is closed or To pay was changed by hand, the visit cost box too), figures re-read by `consFresh` before any of these are worked out, Pay / + Fee, payments with Edit / Delete via `payAsk` in 13-events), Staff salary (`loadStaffPay`, needs Payroll) |
| 08-accounts-setup-import | Commitments & categories (due day), past data, audit log view, year-end pack |
| 09-accounts-daily-tally | Daily tally |
| 10-accounts-forms-save | `accSubmit`: saving every Accounts form |
| 11-reports | Reports (collection, treatments, doctors, outstanding, appointments, new patients) |
| 12-setup | Clinic setup tabs (`cs`): Organization + People (core's, for the Account Manager), Clinic details + options + Planning Board switches (`csPlanner`, saved as the org's `planner`) + who earns incentives, Doctors (dialog), Treatment pricing, Medicine pricing, Treatment incentives, Import; drafts in `cs.d`, one **Save changes** per tab (`csSave`); `CMODS` / `modOn(k)` clinic options |
| 13-events | event handlers for all clinic pages, `clGoSec`, drag-to-reschedule, tooth chart, type-to-search, `clinicAccessHtml` |
| 14-visit-summary-docs | Visit summary (treatment and medicine rows: main line + details on tap in `<details class="sr-more">`; Book the next visit switch), patient documents |
| 15-planning-board-sync | `clinicSync` → Planning Board reminders (Organization reminders board: `OT_LANES` / `otLane` columns by kind), `payReminders`, `otMerge`, `renderOrgRem`, `clOpenLink` |
| 16-visit-billing | Billing after a visit, minimal: line items, To pay, payment form `payForm` / `payLive` (20-payments: Amount received → change to give back, only min(received, due) is saved), Paid in full strip, Recent payments (shown once this visit has a payment; Cancel → `cancelPayment`), then "Continue with the same bill" / "Cancel bill" (`cancelBill`) |
| 17-patient-assists | Patient assists: one record per assistant per treatment (`syncTreatmentAssists` from the visit's 👥 picker), treating-doctor approvals with filters, admin add / edit / void with reason + `history` + audit, incentives (`loadIncentives`, `asMoneySee`): month view, `asMoney(x, pay)` = ₹ per tooth (rate in Clinic setup, `cl.asRates`, or `assistPay/e-<id>`.unit; older entries' `amount` is the total) × `qty` (teeth, kept on the assist by `asQtySync` from the treatment's tooth numbers) |
| 18-dentee-import | Import tab: Dentee as before, or any software's Excel / CSV: sheets marked Patients / Appointments / Treatments / Payments, columns matched (`IMP_F`, guessed by name), turned into Dentee's shape (`impSheets`) and run through the same `dtPlan` / `dtImport` |
| 19-home-widgets | Home: Reminders, Today's appointments, Clinic today, quick actions (`clHome`) |
| 21-bills | Billing like Dentee: `treatCover` (each treatment: on a bill / settled earlier by no-bill payments + old earlier-balance bills, oldest first / open, with `part` paid earlier), `billableOf`, Treatments-tab tick boxes → `genBillSubmit` (bill final at once, status `ack`), `createBill`, `payableBills` + `unbilledOf` + `payForm(pre, ctx, sel)` (tick bills + "Not billed yet" `#<pre>NB`, which bills the unbilled treatments on the payment day) + `payBills(pre, ctx)` (oldest ticked first, one payment per bill), `cancelPayment`, `cancelBill`, `saveBillEdit`, tabs `clBills` / `clPayments` / `clLedger`, `billCleanup` (cancels never-issued drafts and unpaid earlier-balance bills once per patient). No drafts, no earlier-balance bills are made any more |
| 22-print-sheets | printed **Bill** / estimate (`printBill`), **Payment receipt** (`printReceipt`) and the combined receipt: header, patient block, one items table (treatments, then medicines), totals, amount in words, seal and signature, CANCELLED stamp; half A4, full A4 when it doesn't fit (Half / Full buttons in the print window); org logo and colour |
| 23-live-data | **Read budget** (Spark = 50,000 reads/day): `liveCol(c)` / `liveQ(key, query)` keep ONE listener per session on patients, treatments, payments, bills, appointments and the Planning Board sync's 90-day treatments / 14-day appointments; first load reads each doc once, then only changes. `inRange(c, from, to)` filters the live copy or runs a date-range query. Reports and the patient list must use these, never `getDocs` on a whole big collection. `liveStop` in `cl.reset`. Background tabs skip the 10-minute sync |
| 24-petty-cash | **Petty cash** page + form (`pt`): `pettyRun(entries)` replays top-ups / spends / corrections into the balance; top-up, spend, daily tally (Counted + tally password), admin-only edit / delete / edit cash in purse; `pettyStart()` = fresh start date; older entries with note counts show totals only |
| 20-payments | taking a payment: `payFig` / `payLive` (amount received, change to give back, part payment; only the due is recorded), `savePaymentDoc`, `cashLine` (old payments: received and change) |
| 25-tally-password | each person's tally password (`orgs/{o}/tallyPins/{uid}`, salted PBKDF2, checked on the device): `tallyAuth`, `ackText`, reset from People |
| 99-register | flag clinic, view + left menu with pages, routes `#/clinic/...`, board panel, task links, Home, person fields |

## Adding a feature
`cp -r features/_template features/<name>` → edit `feature.json` (`enabled: true`, `order`), ids in `tab.html`/`view.html`,
code in `js/`, hooks in `js/99-register.js`, rules in `rules.part` → `python3 build.py`. The Super Admin turns its flag on per organization.

## Data (Firestore) in one glance
- `brand/{link name}` (public, read without sign-in): orgId, name, color, logo, active, for the organization's sign-in link `<app>/<link name>` (`public/404.html` → `#/o/<link name>` → `authBrand`, which restores the short address). Link name = `orgs/{id}.link` or the org ID (`linkName`, `orgLink`, `LINK_RE`); set by the Super Admin; kept in step by `brandSync` (old link doc set `active:false`). Rules: an Account Manager may only write the brand doc named after their org ID or their `link`.
- Roles: `ADMIN_ROLES` = owner + orgadmin (`isAdminRole`, rules `isAdminRole` / `isOrgAdmin`); only an Owner changes an Owner (`hasOwner` on the org); `attRequired(m)` (members.attRequired, default off for admin roles). `orgs/{id}/audit` (write-once): role, attendance, assist and bill changes.
- `orgs/{orgId}`: org settings & features, `planner` {board, rem, assign:'all'|'mgr'|'off'} (Account Manager); `tasks/{id}` (a task given to a colleague: `createdBy`, `assigneeUid`, `assignee`{uid,name}, `shared:true`); `dir/{uid}` (name, title only, for picking assignees); `members/{uid}` (role orgadmin/manager/employee, `perms`, `att` work timing & salary, `isChief`).
- People without a login: `members/nl-<id>` with `noLogin:true` (`noLogin(m)`), no email / account; reception marks their attendance; left out of seats, task assignees and "Reports to".
- Payroll: `attendance/{uid}/events`, `attRegs` (regularization), `attLeaves` (leave requests: uid, from, to, reason, status pending/approved/rejected, approver = reportsTo or the Account Manager).
- Clinic: `patients` (+ docs/photos), `appointments`, `treatments` (`kind:'medicine'` for medicines), `payments`, `doctors`,
  `treatmentTypes`, `medicines`, `assists` (id `t-<treatmentId>-<uid>`, approverUid, status pending/approved/rejected/void, history), `assistPay` (amounts: admins + Chief doctor only), `bills` (status ack/partly/paid/cancelled; draft/pending only in old records, items, paid, lastPay; never deleted); treatments.billId locks a treatment; payments.billId + kind payment/refund (never edited or deleted); appointments.billId (one live bill per visit), doctorLog / transferReason; Accounts: `ledger` (kind `expense` | `income` | `petty` (top-up) | `pettyspend` | `cpayout` | `cadjust` (consultant "To pay" change: signed `amount`, `from`, `to`, `note`; not an expense); expenses carry
  `serviceMonth`, `dueDate`, `paid`, `paidDate`, `history`), `ledgerDocs`, `tallies/{date}`, `vendors`, `auditLog` (write-once);
  `clinicMeta`: `counter`, `settings`, `accounts`, `orgTasks` / `ownerTasks` (shared reminders).
- Clinic permissions: `can(p)` / `canW(p)` with p in patients, appointments, treatments, billing, accounts, petty, tally, reports,
  doctorReports, setup; `isOwnerLike()` = Account Manager or Chief doctor.
- Who adds treatments & medicines: `orgs/{id}.trtByFront` (Clinic setup → Clinic details, Account Manager; absent / true = Treatments access
  or Billing, false = Treatments access only). UI `canTrt()`, rules `trtIn(d, m)` / `canTrt(o)`: use these, not `canW('treatments')`, for treatment writes.

## Accounting rules (keep these true)
- Bills and payments are never deleted. A paid bill is corrected by cancelling its payments (`cancelPayment`: payment.reversedBy + a `kind:'reversal'` record of −amount, same date, bill `paid` down via `lastPay`), then `saveBillEdit` (only at paid 0, reason in `history`, treatments' cost / discount updated). `payBills`: one payment over the ticked unpaid bills, oldest first (a payment record per bill). Old payments without a bill settle the oldest treatments first (`treatCover`). Treatment-wise earnings shows Paid / Due per treatment (`paidByTreatment`: bill payments pro rata over items, no-bill payments oldest treatment first). `paid` on a bill moves only in the same batch as a new payment (`lastPay`); an issued bill's items never change: cancel + fresh bill (payments moved) or refund (negative payment). The patient balance stays treatments − payments.
- Each expense is recorded once, on its own page; Expenses → All only adds them up. Consultant payments, visit costs and manual consultant fees can be edited (`withHist`) or deleted (`auditDelete`, audit copy). Accounts may change or remove a treatment's `consultantFee` even when billed (one `feeHist` line per change; nothing else in that write). A To pay change is undone with `auditDelete`. Petty cash counts as an expense when the box is topped up (`pettyTopups`, openings excluded); petty spends are NOT added to Clinic expenses. Consultant payouts are not expenses (the fees are).
- A month's obligations are due on day `dueDayOf()` (default 15) of the next month; reminders come from `payReminders`.
- Never delete money records without `auditDelete`; changes append to `history`.
- No cash denominations any more (Batch F): a cash payment saves only min(received, due); the change to give back is shown, never recorded. Only older
  payments carry `cash` {in, out, …}, shown as plain amounts by `cashLine` and never written now. Old `chg-<paymentId>` petty-change entries are still
  deleted together with their payment when it is cancelled.
- Daily tally (09) and petty tally (24): per-mode expected totals, tick each, then Acknowledge with the user's own tally password (25-tally-password:
  PBKDF2-SHA-256 hash in `orgs/{o}/tallyPins/{uid}`, own uid only; Owner / Account Manager can delete it to reset). It is a device-side check, not a server lock;
  the rules only guarantee `ackBy == auth uid`.

## Planning Board rules (keep these true)
- A task with a colleague (another login) as assignee has `shared:true` and lives only in `orgs/{id}/tasks`; everything else stays in `users/{uid}/tasks`. `setAssignee` moves it; `pushChanges` writes each kind to its own place in separate batches.
- Only the reporter (or the Account Manager) deletes a shared task; carried-over notes use a fixed id (`co-<day>`) so two boards never duplicate them.
- `isMine(it)` decides reminders, the overdue count and Home "My tasks": a task you gave to someone else doesn't nag you.
- Reminder kinds: features list `remKinds:[[key, title, hint, group]]` in `ZL.add`; Organization → Planning Board shows a switch for each under *Organization reminders*, saved as `planner.remOff{key:true}`; `remKind(key)` (core) = reminders on and that kind not off. Clinic kinds: review, calls, notes, docs, billing, tally, money (`otLane` maps a reminder to its kind; the Accounts banners follow tally / money).
- New org-wide switches go in `orgs/{id}.planner` (the Account Manager may only change the fields listed in the `orgs/{o}` update rule).

## Security & money model (Dec 2026 audit)
- Salary / OT rate live in `orgs/{o}/pay/{uid}` (Owner / Account Manager only); moved out of `members/{uid}.att` on the first admin sign-in. Managers edit shift timing only, never their own record.
- A cash salary also writes a nameless ledger entry `co-<salary id>` (kind `cashout`, "Salary (cash)") in the same batch, so the Daily tally works for tally-only staff without seeing names. Salary ledger rows and their audit copies are Owner / Account Manager only.
- Ledger deletes write the audit copy in the same batch (`del-<collection>-<id>-<at>`); rules require it. Money amounts are rounded to paise (`r2`), inputs parsed with `parseAmt`, image/file sources go through `safeSrc`, CSV cells through `csvCell` (BOM + formula guard).
- Super Admin needs the org's approved support access to change its Account Manager and can never name itself.
- **Rules tests:** `cd tools/rules-tests && npm install && npx -y firebase-tools@13 emulators:exec --only firestore --project demo-zenvora "node test.mjs"` (Java 11+). Must say 0 failed before publishing. Rules have a 1000-expression budget per request: read org/member docs once (`liveIn`/`permIn` helpers take them as arguments), never call `perm()` repeatedly in one branch.
- **Release order:** publish rules and push the app back to back (after clinic hours), reload devices, then an Owner / Account Manager signs in and opens Clinic → Accounts once (pay migration + cash-out backfill).
