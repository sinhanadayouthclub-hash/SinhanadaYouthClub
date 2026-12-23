# Sihanada Youth Club: Website and Admin System

Plain HTML, CSS and JavaScript. Firebase Authentication + Cloud Firestore (+ Storage where your plan allows). Hosted on GitHub Pages. Old records are archived to Google Sheets with Google Apps Script. No build step.

## Folder structure
```
index.html about.html contact.html page.html     Public pages (page.html shows admin-made pages)
events.html news.html projects.html gallery.html join.html
admin/index.html            Admin sign in (not linked from the public site)
admin/dashboard.html        Admin panel
assets/css/                 site.css, admin.css, admin-extra.css
assets/js/firebase-config.js   <- you edit this
assets/js/firebase-init.js  ui.js  sanitize.js  storage.js
assets/js/site/             Public page scripts (core, home, events, join, notifications, ...)
assets/js/admin/            Admin scripts; modules/ holds one file per admin section
firebase/                   firestore.rules  storage.rules  firestore.indexes.json
google-apps-script/Code.gs  Archive + email service for Google Sheets
docs/                       ARCHIVE-SETUP.md  PHASE3-SETUP.md  TESTING-CHECKLIST.md  SETUP-GUIDE-SI.md (Sinhala step-by-step guide)  PAYMENTS-SI.md (payments and donations)
```

## 1. Firebase setup
1. Firebase console > **Add project**.
2. **Authentication** > Get started > enable **Email/Password** and **Google**. Under Settings > Authorized domains add `YOUR_USERNAME.github.io` (and any custom domain).
3. **Firestore Database** > Create database (production mode, region near you, for example `asia-south1`).
4. **Rules** tab: paste `firebase/firestore.rules` and Publish.
5. **Indexes** tab: create the two indexes in `docs/PHASE3-SETUP.md` (or deploy `firebase/firestore.indexes.json` with the Firebase CLI).
6. Project settings > Your apps > Web app: copy the config into `assets/js/firebase-config.js`.
7. Google Cloud console > APIs & Services > Credentials: restrict the browser API key to the HTTP referrer `https://YOUR_USERNAME.github.io/*`. (Do not reuse this key in Apps Script; it needs its own key, see `docs/ARCHIVE-SETUP.md`.)
8. Optional, needs the pay-as-you-go (Blaze) plan: enable **Storage** and publish `firebase/storage.rules`. Without Storage everything still works; images are pasted as links or committed to the repository, and payment slips cannot be uploaded.

## 2. First administrator
Rules stop anyone adding themselves, so the first admin is created by hand.
1. Firestore > Start collection `admins` > Document ID = your email in lower case.
2. Fields: `email` (string, same as the ID), `addedBy` (string, `setup`), `addedAt` (timestamp).
3. Open `/admin/`, choose **Continue with Google**, or **First time? Activate…**, set a password and open the verification email, then sign in.

More admins: Admin > Administrators > add their email. They activate the same way. **Every admin has identical full access.** There are no roles.

## 3. Deploy to GitHub Pages
1. Push the project to a GitHub repository (`.nojekyll` is included).
2. Settings > Pages > Deploy from a branch > `main` / root.
3. Site: `https://YOUR_USERNAME.github.io/REPO/`. Admin: `/admin/`.

## Gallery (a GitHub folder, no database)
The gallery page reads the `gallery/` folder of your repository directly. Nothing is stored in Firestore.
- Each folder inside `gallery/` becomes a tab (`gallery/events`, `gallery/projects`). Photos in it are shown in the tab.
- A sub-folder inside a tab becomes an album (`gallery/events/camp-2026/photo1.jpg`).
- Videos: a `videos.txt` file in a tab folder with lines like `Opening day | https://youtu.be/xxxx`, or `.mp4` files.
- A leading number (`01-events`) sets the order and is hidden on the site.
- The repository must be public. On GitHub Pages it is detected automatically; otherwise set `repo` in `assets/js/site/gallery-config.js`.
- Add or delete photos on GitHub (or push from your computer). Admin > Gallery shows what was found and has a tool that shrinks photos before you upload them.
- Visitors' browsers keep the folder list for 10 minutes. GitHub allows about 60 requests an hour per visitor IP, which is plenty with this caching.

## 4. Google Sheets archive
Follow `docs/ARCHIVE-SETUP.md` (about 10 minutes). Code is in `google-apps-script/Code.gs`.

## 5. Security rules at a glance
- **Admin = verified email with a document in `/admins`.** The same check is used in Firestore and Storage rules. Nothing relies on a JavaScript email list.
- Admins can add or remove admins. Nobody can self-promote. The audit log cannot be edited; an admin can only remove entries older than 180 days (Storage & cleanup).
- Visitors can only: read published content; create one registration per email per event (refused if the event is full, closed or off); create one membership application with strict field checks; read a status record by its unguessable ID.
- Payment slips are private: anyone may upload a photo or PDF (max 5 MB) with a payment note; only admins can read, rename or delete it.
- Archive settings, announcement history and archive runs are admin-only.

## 6. What stays inside the free (Spark) plan
Authentication, Firestore, GitHub Pages, Google Sheets and Apps Script work without paying. Reads and writes are kept low by: paginated lists, no live listeners, a one-document homepage feed, a 5 to 10 minute browser cache for settings, menu, banners and bank details, on-demand reports and archive scans, and image compression before upload. Free quotas are limited, not unlimited. If the club outgrows them, Firebase will stop serving requests until the next day or until you upgrade.

## 7. Paid or extra services
| Feature | Needs |
|---|---|
| Image and payment-slip uploads | Firebase Storage (normally the Blaze plan; it has a free monthly allowance but requires a billing account) |
| Automatic scheduled archiving | Cloud Functions (Blaze). Today archiving is one button in the admin panel |
| Email to people who register for events | An email service. Not included because visitors are not signed in |
| Approval emails to applicants | Included and optional. Uses the Google account that owns the Apps Script (about 100 emails a day) |
| Phone push notifications | Firebase Cloud Messaging plus visitor sign-in. Not included |
| Stronger spam protection | Firebase App Check (reCAPTCHA) |

## 8. Where the build differs from the requirements, and why
| Requirement | What was built | Reason |
|---|---|---|
| Nested menus | Two levels (a top item and its children) | Keeps the side menu usable on phones |
| Clean page URLs | Pages open at `page.html?p=slug` | GitHub Pages cannot rewrite URLs |
| Schedule news publication | Shows on the site when the time passes, checked in the visitor's browser | No server-side clock on the free plan. The text of a scheduled article could be read earlier by someone querying Firestore directly |
| Notifications for registered users | In-site bell for visitors, stored per browser. Membership notices follow the application ID | Visitors do not have accounts. Email and push are separate services (see section 7) |
| Event registration confirmation | Confirmation on screen plus a bell entry on that browser | Same reason |
| Payments and donations | Bank transfer details, a separate Pay or Donate form (minimum amount, repeat payments, slip as photo or PDF up to 5 MB). When an admin confirms a payment the slip is saved to the admin's computer as `payer - event.ext`, the running total is updated, and the record and slip are deleted | A payment gateway needs a merchant account and a server |
| Contact page | Contact details and call, WhatsApp, email, map buttons. No message form | A form needs a place to store and review messages, which the requirements do not list |
| Gallery upload and delete in the admin panel | Done on GitHub (website upload page, or push from a computer) | A browser cannot safely write to a repository without a secret token, and you asked for no database |
| Delete event | Blocked while it has registrations | Registrations must not be deleted before they are archived |
| Keep one admin at least | Checked in the admin page only | Firestore rules cannot count documents. Keep two admins |
| Archive "after retention" | Admin presses Scan and Archive | No scheduler on the free plan |
| Delete a rejected applicant's status record | Done at archive time | Keeps only the minimum necessary data |

## Testing
See `docs/TESTING-CHECKLIST.md`.
