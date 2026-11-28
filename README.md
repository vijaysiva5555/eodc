# EODC Portal

Next.js 14 (App Router, TypeScript) + MongoDB (Mongoose). Covers all 22 screens in the mock-up deck.

## Run
```bash
npm install
cp .env.example .env.local      # fill MONGODB_URI, MONGODB_DB, SESSION_SECRET
npm run seed                    # dummy data from the deck (add -- --reset to wipe and reload)
npm run dev
```
Logins (dev):
- Importer: IEC `ABCDE1234F`; the OTP is printed in the server log and shown on the login page when NODE_ENV is not production.
- Demo login: set `DEMO_OTP=123456` (any 6 digits) and the IECs in `DEMO_IECS` (default `ABCDE1234F`) always get that OTP, in production too. It is shown on the login page after Send OTP. Other importers still get a random OTP. Unset it when the demo is over.
- Importer registration test: `PQRST6789K`, e-mail `info@meerapharma.in`, mobile `9800000001`.
- Officer: `rsharma` / `Officer@123` (admin; also `akhan`, `pnair`, `siyer`).
- Super admin (seeded): `superadmin` / `Officer@123`. On an existing database run `npm run create-superadmin` instead (see Roles).

## Screens
| Deck | Route |
|---|---|
| Importer 1 login, register | `/`, `/register` |
| Importer 2 home | `/importer` |
| Importer 3 licence list | `/importer/epcg`, `/importer/deec` |
| Importer 4 licence details | `/importer/licence/[no]` |
| Importer 5 submit (IC, EODC, DL reply, other) | `/importer/licence/[no]/submit/[ic|eodc|dl|ms]` |
| Importer 6 submissions and queries | `/importer/submissions` |
| Officer 1 home | `/officer` |
| Officer 2-3 active / closed lists | `/officer/epcg`, `/officer/deec` (`?tab=closed`) |
| Officer 4-5 add licence, OCR, check, save | `/officer/licence/new` |
| Officer 6-11 licence page, ten tabs | `/officer/licence/[no]?tab=details|bond|bg|attachments|ic|eodc|dl|alerts|notice|adjudication` |
| Officer 12 inbox | `/officer/inbox/[ic|eodc|dl|ms]` |
| Officer 13-14 take action / EODC closes licence | `/officer/inbox/[type]/[id]` |
| Officer 15 alerts and defaulters | `/officer/alerts?tab=ic|eo|bg|block` |
| Officer 16 reports (8 reports, Excel) | `/officer/reports` |
| Not in the deck: user management (admin, super admin), activity log (super admin only), change password | `/officer/admin/users`, `/officer/admin/audit`, `/officer/account` |

## Business rules (src/lib/rules.ts) — confirm these
Derived from the sample data in the deck; the deck does not state them:
- EPCG EO period = 6 years from licence date; EO = 6 x duty saved; first block due 4 years from licence date.
- IC due = 6 months after bond date. DEEC/AA EO period 18 months is an assumption.
- A licence is a defaulter when its EO period has ended with no EODC received (stage updates when officer pages load).
- EODC "Action over" closes the licence automatically and marks bonds Cancelled. IC "Action over" sets stage to IC received.
- Installation certificate is offered for EPCG licences only.

## OCR (src/lib/ocr.ts)
Reads the text layer of the three PDFs (unpdf) and extracts fields with regular expressions, flagging anything missing, malformed or inconsistent (for example IEC differs between licence and e-Bond) as "Check". The patterns are written from the field names in the deck: tune them against real DGFT, ICEGATE and e-BG PDFs. Scanned PDFs have no text layer; plug an image OCR engine into `runOcr` for those.

**BG bank contact.** Each BG also holds the bank's address and e-mail (both optional). OCR reads them from the e-BG: the branch where claims are payable, and the bank's BG confirmation e-mail. They are filled when a licence is added, and when a BG is added later with its PDF attached and the two boxes left blank. For a BG saved earlier, the BG tab reads them from the stored e-BG and pre-fills **+ Add bank contact**; nothing is saved until the officer saves it. Changes are in the correction log.

**Alternative e-mail.** An importer can have a second e-mail (Licence details › Contact details › Correct details, or the "Alternative email" row when adding a licence). It gets a copy of every notice sent to the importer. Registration and the login OTP still use the main e-mail only.

## Licence chat
Each licence has one conversation between the importer (IEC login) and the EODC cell (all officers).
- Importer: **Messages** box at the bottom of the licence page; "New message from the EODC cell" on the home page; **Messages** in the top bar lists all conversations.
- Officer: **Chat with party** tab on the licence page (with an unread count); **Messages** in the top bar and a **Chat messages** tile on Home list conversations, unread first.
- Text up to 4,000 characters, optional PDF/JPG/PNG attachment up to 10 MB (stored like other uploads, in S3). New messages appear within about 8 seconds; "Sent" turns to "Seen" when the other side opens the chat. A message from the party counts as read once any officer opens it.
- The importer is e-mailed (stub in `src/lib/notify.ts`) when the EODC cell writes. Every message is in the Activity log. Closed licences keep their conversation read-only.

## File storage (S3)
Every uploaded PDF (licence, e-Bond, e-BG, party submissions and replies, alert/notice letters, SCN/PH/OIO) is stored in S3 at `<AWS_S3_PREFIX>/<path>`, for example `import/licences/0711019337/licence_….pdf`, `import/submissions/ic_….pdf`. Settings in `.env.local`: `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_BUCKET`, `AWS_S3_PREFIX`. Objects are private and encrypted (SSE-S3); users open them through `/api/files`, which checks the login (importers see only their own files). Without `AWS_S3_BUCKET` the app keeps files in `./storage` (local dev). Files saved locally before S3 was switched on are still read from `./storage`; copy them with `npm run upload-storage-to-s3`.

## Before production
- Rotate the MongoDB root password; create an app user limited to the `eodc` database; restrict network access.
- Replace the OTP stub (`src/lib/otp.ts`) with a real SMS/e-mail gateway. E-mail (`src/lib/notify.ts`) is sent once `EMAIL_USER` and `EMAIL_PASS` (Gmail address and Google app password) or the `SMTP_*` settings in `.env.example` are set.
- Uploads are in S3 (see File storage). Add an S3 lifecycle rule that deletes `<prefix>/tmp/` objects after 1 day: they are OCR uploads that were never saved.
- Add rate limiting on login; set a strong SESSION_SECRET.
- User management: temporary password shown once, forced change at first login; edit designation, deactivate (immediate), reset password, unlock. Five wrong passwords lock an account for 15 minutes. Users are never deleted.

## Roles
| Role | Can do |
|---|---|
| Super admin | Everything an admin can, plus create and manage **admin** accounts, and the **Activity log** (`/officer/admin/audit`, filters, Excel export). Only role that sees the log. |
| Admin | Officer work, plus create and manage **officer** accounts. Cannot change admin or super admin accounts. |
| Officer | Day-to-day work (licences, inbox, alerts, reports). |

The super admin is not created from the screen. Create it, or reset its lost password, with:
```bash
npm run create-superadmin                         # user ID "superadmin"
npm run create-superadmin -- <userId> "<Name>"    # or choose the user ID and name
```
It prints a temporary password once; the super admin must set a new one at first login.

The Activity log records logins (and failed logins and lockouts), logouts, importer registration, OTP logins, submissions and query replies, licence adds and corrections, bond/BG adds, letter uploads, adjudication steps, inbox assignments, actions and queries, alert actions, and user and password changes.
- Role rules: all non-admin officers currently have the same rights. The deck does not say what Superintendent and DA may each do.

**Reminder notices.** "Send reminder notice" on an alert tab writes a notice that says what is due (IC overdue, EODC not received, BG expiring, EO block due). The notice is saved on the licence (Alerts and notices tab, for the officer and the importer), posted to the licence's Messages (so the importer sees the unread badge and a "New message" item on Home), and e-mailed to the importer's main and alternative e-mail when SMTP is set up. The officer is told whether the e-mail went out.
