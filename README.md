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

The sign-up has four screens:
**Email** → *Continue* → **Check your email** (6-digit code, one box per digit) → *Continue* → **What are you looking for?**
(always **Find a pet**) → *Continue* → **Account details** (first + last name) → **Create my account**.

1. **Sites**: add the staging site with the URL of the page where sign-up starts.
2. **Flows → Record**: a browser opens. Do the sign-up once by hand up to and including **Create my account**, then press **Stop & save**.
   Use an inbox from the **Temp mail** tab as the email, so you can read the code there while recording.
   The recorder detects **Email**, the **Verification code** (the 6 boxes become one step), **First name** and **Last name**;
   the *Continue* clicks and the **Find a pet** click are recorded as plain clicks, and **Create my account** is marked **Submit**.
3. **Flows → edit**: check the mapping table:
   - **Field type**: Email, Verification code (from the email), First name, Last name, a static value, or the recorded value / plain click.
   - **Value / format**: for the verification code, how many digits it has (default 6).
   - **Submit**: the final "Create my account" click. **Dry run** stops right before it.
   - **Rules**: check the edge-case rules after this step. **Optional**: a missing element doesn't fail the run. **Type slowly**: key by key.
   - The coverage chips at the top show which of the four fields are not mapped yet.
4. **▶ Dry run**: visible browser; enters the email, waits for the code to arrive in the run's Temp mail inbox and types it, picks
   **Find a pet**, fills first and last name, and stops before **Create my account**.
5. **Edge-case rules**: none are built in. Add your own, e.g. *email already exists → new email, re-fill it, click again*.
   Detect by visible text (plain or `/regex/i`) or by a CSS selector.
6. **Test data** (optional): one row per run with **email**, **first name** and **last name**. The email must be a Temp mail inbox
   (its code is read from there): **Add Temp mail inboxes** adds a row with random names for every inbox on the Temp mail tab.
   Import Excel / CSV (columns matched by name), export with each row's run status. In **Bot setup → Account data** choose **Use my test data**.
7. **Bot setup**: choose site + flow, number of runs, how many in parallel, headless or not, a success check, and where the data comes from.
   **Generate automatically** gives every run a **new Temp mail inbox** and random first and last names.
8. **Runs**: live progress and log, per-run step log (with the code that was typed), screenshot of the final page, and **CSV / Excel export**
   (email, verification code, first and last name).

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
