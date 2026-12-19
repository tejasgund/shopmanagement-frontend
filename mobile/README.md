# Android app — Shop & Tenant Management

One Android app for admins **and** tenants. It contains the same screens as the
website (login, Admin, Tenant portal); the login decides which side opens.
Built with [Capacitor](https://capacitorjs.com) from the files in this repo —
there is no second copy of the screens to maintain.

> **मराठी सारांश:** हे app वेबसाइटचेच screens वापरते. GitHub वर push केल्यावर
> APK आपोआप तयार होते. Phone वर पहिल्यांदा app उघडल्यावर तुमच्या server चा
> पत्ता एकदाच टाका.

## What is in this folder

| Path | What it is |
|---|---|
| `src/app-shell.js` | Runs first on every page **inside the app only**: "Connect to server" screen, Android back button, PDFs/receipts/Excel open the phone's share sheet, status bar colour. |
| `src/app.css` | App-only spacing for the phone's status bar and gesture bar. |
| `scripts/prepare-www.mjs` | Copies `index.html`, `root.css`, `ADMIN/`, `USER/` into `www/` and adds the two files above. The website itself is not changed. |
| `scripts/patch-android.mjs` | Adds camera permission (meter photos) and the version number to the Android project. |
| `resources/` | App icon and splash screen (source images). |
| `capacitor.config.json` | App id `com.tejasgund.shopmanagement`, name, settings. **Do not change the app id after the first install** — phones treat a new id as a different app. |
| `../.github/workflows/android-apk.yml` | GitHub Actions job that builds the APK. |

`www/`, `android/` and `node_modules/` are generated — never committed.

## 1. One-time: add the signing key to GitHub (5 minutes)

The signing key makes every new APK install **over** the old one (no uninstall,
no lost login). You get the key file and passwords separately — keep them safe
(e.g. on the D: drive and one backup). **Never commit them.**

1. Open the repo on GitHub → **Settings** → **Secrets and variables** → **Actions**.
2. Click **New repository secret** and add these four:

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | the whole text of `ANDROID_KEYSTORE_BASE64.txt` |
   | `ANDROID_KEYSTORE_PASSWORD` | the password from `KEY-PASSWORDS.txt` |
   | `ANDROID_KEY_ALIAS` | `shopmanagement` |
   | `ANDROID_KEY_PASSWORD` | the same password |

3. Optional — so the app connects without asking: **Variables** tab →
   **New repository variable** → name `SERVER_URL`, value your address, e.g.
   `https://rent.mybusiness.in`.

Without the secrets the build still works, but makes a *debug* APK: each new
one must be installed after uninstalling the old app.

## 2. Build the APK

Push to `main` (any change in `ADMIN/`, `USER/`, `index.html`, `root.css` or
`mobile/` builds automatically), **or** run it by hand:

1. GitHub → **Actions** → **Android APK** → **Run workflow** (you can type a
   server address there too) → **Run workflow**.
2. Wait about 5–8 minutes for the green tick.
3. Open the run → **Artifacts** → download `ShopManagement-android-v1.0.N`
   (a zip). Inside: `ShopManagement-v1.0.N.apk` (for phones) and
   `…-playstore.aab` (for the Play Store later).

**Common errors**

| Message in the log | Fix |
|---|---|
| `No signing key secrets — building a DEBUG apk` | Step 1 not done (or a secret name is misspelled). |
| `Keystore was tampered with, or password was incorrect` | `ANDROID_KEYSTORE_PASSWORD` is wrong — paste it again with no spaces. |
| `SERVER_URL must start with http:// or https://` | Fix the `SERVER_URL` variable / the address typed in "Run workflow". |

## 3. Install on a phone

1. Send the `.apk` on WhatsApp (or copy it to the phone).
2. Tap it → Android asks to **allow installing from this source** (WhatsApp /
   Files) → allow → **Install**.
3. Open the app → **Connect to your server** → type the same address you use in
   the browser → **Connect** → log in.

To update: install the new APK the same way — the app keeps the login.

## Download link for tenants (automatic)

Every **signed** build from `main` is also published as a GitHub Release
(`v1.0.<build>`, file `ShopManagement.apk`; the newest 10 are kept). Nothing to
upload by hand:

* the **sign-in page** of the website shows "Download the Android app" (version, size);
* the tenant's **⋮ menu** has the same button (in the app: version + Update);
* admin **Settings → Android app** shows the link to copy and send on WhatsApp;
* the **app itself** shows "New app version … → Update" when a newer one is out
  ("Later" hides it for 3 days).

Permanent link to the newest APK:
`https://github.com/tejasgund/shopmanagement-frontend/releases/latest/download/ShopManagement.apk`

The server reads the latest release from the repository in Settings → Branding →
"Android app: GitHub repository" (blank hides all the buttons). Debug builds
(no signing key) are not published, because they cannot update an installed app.

## Phone notifications (Firebase, free)

The app can show notifications on the phone (new bill, payment received,
reminders, announcements) even when it is closed. This needs a free Firebase
project, set up once:

1. **console.firebase.google.com** → *Add project* (any name; Analytics not needed).
2. *Add app → Android*, package name `com.tejasgund.shopmanagement` →
   download **google-services.json**.
3. GitHub → this repo → *Settings → Secrets and variables → Actions* →
   *New repository secret* `GOOGLE_SERVICES_JSON` → paste the whole file.
4. Build the APK again (section 2) and install it. The build log says
   "Firebase project …" when the secret was found.
5. Firebase → ⚙ *Project settings → Service accounts → Generate new private
   key*. In the admin website: **Notifications → Phone setup**, paste that
   file, switch on, *Save*.
6. Open the app, sign in, allow notifications, then press *Send a test to my
   phone* on the same screen.

The two Firebase files are different: `google-services.json` goes **into the
app** (GitHub secret, it is not secret-secret but keep it out of git); the
*private key* stays **on the server** (pasted in the admin screen, never in git).
Without the GitHub secret the app still builds and works — just without phone
notifications (the 🔔 inside the app works either way).

## 4. Play Store (later)

1. Create a Google Play developer account (one-time US$25).
2. Create the app, upload `…-playstore.aab` from a signed build.
3. Keep using the same signing key (or let Google manage it with "Play App
   Signing").

## Working on it on your PC (optional)

Needs Node 24, JDK 21 and Android Studio.

```bash
cd mobile
npm ci
npm run android:add          # first time: makes android/
npx capacitor-assets generate --android
npx cap open android         # opens Android Studio → Run on a phone/emulator
npm run sync                 # after changing ADMIN/USER files
```
