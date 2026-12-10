# Lancaster Helper

Records a signup flow on the **staging** site once, lets you map every field to a data type, then replays it
as many times as you want with fresh test data and a fresh, isolated browser profile per run.

## Setup (once)

```bash
npm run setup        # npm install + downloads the bundled Chromium
```

## Start

**Option A: desktop app (.exe)**

```bash
npm run build:exe    # type-check, clean, bundle → release/LancasterHelper-<version>-portable.exe
```

Double-click the exe; no install needed. Data is stored in `%APPDATA%\Lancaster Helper\data`.
`npm run start:app` starts the same desktop window without building the exe.
On a PC without the bundled Chromium, the bot automatically uses Microsoft Edge (or Google Chrome).

**Option B: browser UI**

```bash
npm start            # → http://localhost:4400
```

Data is saved as JSON in `./data` (sites, flows, rules, bot setups, run results, screenshots).

## How to use it

**Take the tour** (bottom of the sidebar) walks through every screen. It starts by itself the first time the app opens.

1. **Sites**: add the staging site with the URL of the page where signup starts.
2. **Flows → Record**: a browser opens. Do the signup once by hand, including the final submit, then press **Stop & save**.
   The recorder guesses each field's type (email, password, DOB parts, mobile, province, job status…).
3. **Flows → edit**: check the mapping table:
   - **Field type**: where each value comes from (email, password, first/middle/last name, DOB, mobile, address, city, province, postal code, job status/industry/title, static value, or the recorded value).
   - **Value / format**: DOB `MM/DD/YYYY` (or `MM` / `DD` / `YYYY` for split fields), mobile mask `###-###-####`, postal `A1A 1A1` / `A1A1A1`, province `name` / `code`.
   - **Only if**: e.g. job industry / title only run when *Job status = Employed* (set automatically).
   - **Submit**: the final "create account" click. **Dry run** stops right before it.
   - **Rules**: check the edge-case rules after this step (e.g. a *Next* button on a multi-page form).
   - **Optional**: missing element doesn't fail the run (middle name, address 2).
   - **Type slowly**: types key by key, for masked inputs.
   - The coverage chips at the top show which of your fields are not mapped yet.
4. **▶ Dry run**: visible browser, highlights and fills every field with generated data, and does **not** submit.
5. **Edge-case rules**: e.g. *email already exists → generate a new email, re-fill it, click submit again* (up to N retries).
   Detect by visible text (plain or `/regex/i`) or by a CSS selector.
   **Result page** (after the last step of a real run, the bot keeps watching the page for up to 90 s):
   - *We couldn't verify you* / *We found another account* / *We found an account with that email.*: the run fails right away and the
     batch moves on to the next run. It never pauses for you. "Fail the run" texts are watched during the whole run, so a toast that only
     shows for a second is caught too.
   - *Select and agree to all Terms*: ticks the "agree to all" box (then any box still unticked), clicks **Continue**, then keeps waiting.
   - *Time for an information update*: picks the run's job status again (plus industry and title when they show up), clicks
     **Continue**, then **This information is correct**, then keeps waiting.
   - *Deposit now with no…*: clicks **Continue**, then keeps waiting.
   - *We've got an issue on our end… couldn't complete verification*: clicks **Verify my identity** again.
   - *Choose a deposit*: the run is successful. While this rule is on, a run only goes green once that page shows up.
     Turn it off on the Edge-case rules screen for sites that don't have that page.
6. **Test data** (optional): enter the accounts yourself, one row per run: email, password, first/middle/last name,
   DOB (MM/DD/YYYY), mobile, address, city, province, postal code, and optionally job status/industry/title.
   - 🎲 suggests a strong password or a mobile number (area code from the row's province), per row or for all empty rows.
   - Mistakes are marked red while you type (bad date, 10-digit phone, postal code vs province, duplicate email…); rows with errors are skipped by runs.
   - **Import Excel / CSV**: columns are matched by name (e.g. "E-mail", "Date of Birth", "Phone" all work); Excel dates, phone numbers
     stored as numbers and hyperlinked emails are handled. Use **⬇ Excel template** for a ready-made sheet with dropdowns.
   - **Export Excel / CSV** includes each row's run status (unused / used / failed) and last error.
   - In **Bot setup → Account data**, choose **Use my test data**. Each run takes the next unused row, then marks it used or failed.
     If a rule fires on your own data (e.g. email already exists) the row is marked failed with the reason; it is never changed silently.
7. **Bot setup**: choose site + flow, number of runs, how many in parallel, headless or not, a success check
   (e.g. URL contains `/welcome`), the email domain/pattern, password, age range, provinces, and the
   **job status / industry / title combinations** to use (random from the ticked options, or cycle through all of them).
   **Preview test data** shows sample identities.
8. **Runs**: live progress and log, per-run step log, screenshot of the final page, and **CSV export**
   (email, password and all generated data, so the test accounts can be found and cleaned up later).

## Temp mail (test tab)

**Test → Temp mail** makes throwaway inboxes with [mail.tm](https://mail.tm)'s free public API (no key or sign-up).
Pick how many (1-200 at a time), the domain, and optionally a name start and one password for all of them; blank gives each a random one.
Click an inbox to see its mail (it re-checks every 8 s while open), and click a mail to read it. Codes (4-8 digits) and links found in the mail
can be copied with one click. **Check all** counts the mail in every inbox, **Copy all** copies every address and password as CSV, and
deleting an inbox also deletes it on mail.tm. Inboxes are saved in `data/tempmail.json`.
mail.tm allows about 8 requests a second, so big batches are made one after another and slowed down automatically.

## Browser profiles

Every run gets a new browser context (no shared cookies or storage) with a unique combination of viewport, device
scale factor, locale, timezone and colour scheme (2,240 combinations). Combinations are never reused across runs
until you press **Reset profiles** on the Runs tab.

## Locked variants (a separate .exe for testers)

**Variants** (under *Share*) makes a copy of the app that only tests what you give it:

1. **New variant**: give it a name (it becomes the app's name and window title), then tick the **flows** it gets.
   Their sites come with them. Tick the **browsers** it may use; with more than one, pick the default.
   Optionally ship the current **edge-case rules** and some **bot setups** as a starting point.
2. **Build .exe**: builds `release/variants/<name>/<name>-<version>-portable.exe` (takes a few minutes; the log shows progress),
   then **Show in folder**. This works when the app runs from the project folder (`npm start` or `npm run start:app`).
   The packaged exe has no build tools, so there you use **⬇ Download** to get the variant file and build it on a dev PC with
   `npm run build:variant -- path\to\<name>.variant.json`.

People using the variant can test flows (dry run or real submit), run bot setups and batches, and use the live panel, run exports,
test data, rules and proxies, the same as in the main app. They **cannot** add, edit or delete sites. They **cannot** record, import, edit,
duplicate or delete flows, or pick other browsers. The server enforces this, not just the screens.
A variant shows only its own name: window, sidebar, its own tour, Excel files and reports. It keeps its own data in `%APPDATA%\<name>`.
Variants built before this change keep using their old `%APPDATA%\Lancaster Helper - <name>` folder. Its sites and flows are refreshed from the exe every start.
To ship changed flows, build the variant again.

Try a variant without building: `npx electron . --variant=variants\<name>.json` (after `npm run build`).

## Self-test

```bash
npm test             # or: npm run check  (type-check + test)
```

## All scripts

| Script | What it does |
|---|---|
| `npm run setup` | Install dependencies and download the bundled Chromium (first time) |
| `npm run setup:browsers` | Download / update only the bundled Chromium |
| `npm start` | Run the bot with the browser UI at http://localhost:4400 |
| `npm run dev` | Same, restarting automatically when source files change |
| `npm run start:app` | Build, then open the desktop window (no exe) |
| `npm run build` | Bundle the server into `dist/` (used by the desktop app) |
| `npm run build:exe` | Type-check, clean, build, then package `release/LancasterHelper-<version>-portable.exe` |
| `npm run build:dir` | Package to `release/win-unpacked/` without the single-file exe (faster, for testing) |
| `npm run build:variant -- <file>` | Build a locked variant exe from a variant file → `release/variants/<name>/` |
| `npm run clean` | Delete `dist/` and `release/` |
| `npm run check:types` | TypeScript type-check |
| `npm test` | End-to-end self-test against a local mock signup page |
| `npm run check` | Type-check + self-test |

Starts a local mock of the signup page and records a flow on it. It then runs a dry run and a 6-run batch that includes a
forced "email already registered" error, and checks the results.
