# Family Recipe Library

A private, invitation-only cookbook. The site is a static Progressive Web App. GitHub Pages can host the public pages. Firebase Authentication, Firestore, Storage rules, and Cloud Functions enforce who may register and who may read a recipe.

This repository does **not** claim that a Firebase project or a GitHub Pages site has already been created. Those steps are below, and they are still yours to do.

## What is already in the project

| Piece | Status |
| --- | --- |
| Public landing, install instructions, login, invitation screen, legal pages | Implemented. Usable without Firebase. |
| Private cookbook UI (library, editor, shopping list, speech, four languages) | Implemented. It stays closed until an active Firebase account exists. |
| Source-link privacy (`createShareableRecipe`) | Implemented and covered by automated tests. |
| Invitation state machine (invalid, expired, revoked, used, replay) | Implemented in shared code and covered by tests. |
| Firestore rules and Storage rules | Written in `firestore.rules` and `storage.rules`. Not deployed until you run the Firebase CLI. |
| Cloud Functions | Source is in `functions/`. Not deployed until you run the Firebase CLI. |
| GitHub Actions workflow | Written in `.github/workflows/pages.yml`. It runs after you push to `main` on GitHub and enable Pages. |
| Automated security tests | `src/lib/security/security.test.ts`. Run with `npm test`. |
| Firebase project, Auth providers, bootstrap secret, Pages URL | **Not configured here.** |
| Live invitation QR for a real family | **Needs** `PUBLIC_ORIGIN` and a deployed `adminCreateInvitation` function. |

## What a visitor can open

Without an active account they only get the landing page, the install page, the login page, an invitation link, and the legal pages. The address itself does not open recipes, shopping lists, friends, or the owner desk.

## Local preview

```bash
npm install
npm run dev
```

The dev server listens on port 8080. With no `VITE_FIREBASE_*` variables, private routes explain that Firebase is not connected. They do not invent a signed-in user.

## GitHub repository and Pages

1. Create an empty public repository on GitHub. Do not buy a domain.
2. Push this project to the `main` branch.
3. In the repository, open **Settings → Pages → Build and deployment** and choose **GitHub Actions**.
4. Add repository **Variables** (Settings → Secrets and variables → Actions → Variables), not a fictional URL in the code:

| Variable | Example shape | Notes |
| --- | --- | --- |
| `PUBLIC_ORIGIN` | `https://YOUR_NAME.github.io` | The origin GitHub assigns. No path, no localhost. |
| `VITE_FIREBASE_API_KEY` | from the Firebase web app | Public client config. Rules still deny private reads. |
| `VITE_FIREBASE_AUTH_DOMAIN` | `YOUR_PROJECT.firebaseapp.com` | |
| `VITE_FIREBASE_PROJECT_ID` | your project id | |
| `VITE_FIREBASE_APP_ID` | from the Firebase web app | |
| `VITE_FIREBASE_STORAGE_BUCKET` | `YOUR_PROJECT.appspot.com` | |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | numeric sender id | |
| `VITE_FIREBASE_FUNCTIONS_REGION` | `europe-west1` | Must match the functions region. |

5. Push to `main`. The workflow builds with base path `/{repository-name}/` and deploys the static files. The public site is `https://YOUR_NAME.github.io/{repository-name}/`.
6. Put that full address in nothing except `PUBLIC_ORIGIN` plus the repository name the workflow already appends. The install QR stays hidden until `PUBLIC_ORIGIN` is a real `https` origin.

Do not commit a `.env` file. Client values are injected by the workflow. Admin credentials never belong in the frontend.

## Firebase

1. Create a Firebase project on the free Spark plan.
2. Add a web app and copy the client config into the Actions variables above.
3. Authentication: enable **Email/Password** and **Google**. Add the GitHub Pages origin to **Authorized domains**.
4. Create Firestore in production mode and Storage.
5. Install the CLI, create the bootstrap secret, then deploy rules, indexes, and functions:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase functions:secrets:set BOOTSTRAP_SECRET
cd functions && npm install && cd ..
firebase deploy --only firestore:rules,firestore:indexes,storage,functions
```

`bootstrapOwner` declares `BOOTSTRAP_SECRET`, so that secret must exist before the functions deploy. `XAI_API_KEY` is optional. If you want recipe structuring, put it in `functions/.env` (never commit that file) and deploy again. Without it, page extraction still returns public text it can see, and structuring falls back to the manual editor. The app does not invent missing quantities.

### One-time owner

The first person who registers does **not** become the administrator.

1. Sign in on the site with the Google or email account that should own the cookbook.
2. Call `bootstrapOwner` once with the secret, while that account is signed in (the callable requires `request.auth`). A small script with the Firebase client, or the emulator shell, is enough. The function refuses a second owner.
3. From the owner desk, create a single-use invitation. The token is shown once. The database stores only its SHA-256 hash.
4. Send that invitation by the QR code, WhatsApp, email, SMS, or the device share sheet. Scanning the code does not grant access. The person still registers and verifies email. The function consumes the invitation in a transaction.

Suspend, revoke, and activate accounts from the same desk. Those buttons call Cloud Functions. A member cannot change `role` or `status`; the Firestore rules reject that write.

## Security model

- Unmatched Firestore and Storage paths are denied.
- `invitations` cannot be read or written by clients.
- `sharedRecipes` cannot be written by clients. A share is built in `buildShareDocument`, which drops the source URL, platform, private notes, extraction metadata, and owner id.
- A shared document that still contains `sourceUrl` cannot be read, even if a bug wrote it.
- Private recipes are readable only by `ownerId` and only when `users/{uid}.status == "active"`.
- Shopping lists are readable by the owner and `memberIds` only.
- Storage client writes are limited to `user-images/{uid}/...`. `shared-images` is read-only for clients.
- Logout deletes the per-account IndexedDB database `frl-private-v1-{uid}`. Firestore uses a memory cache so a shared browser does not keep the previous account's disk cache.
- The service worker caches the app shell only (scripts, styles, documents, images). It does not cache Firestore.

## Tests

```bash
npm test
```

The security file checks visitor denial, unapproved and suspended accounts, invitation rejection and replay, hashed tokens, the share allowlist, storage paths, logout cache isolation, and that the rules files still contain those constraints. It does not start the Firebase emulator. A rules change that deletes a required clause fails the test. Deployed rules are in force only after `firebase deploy`.

## PWA

`public/manifest.webmanifest`, `public/sw.js`, and icons at 192, 512, maskable 512, and the Apple touch icon are included. Paths are relative so they work under `/{repository}/`. Install behavior differs by browser; the install page says so. The install QR encodes only the configured GitHub Pages URL.

## Android later

The same web app can be wrapped with Capacitor when you choose to. Do not add a native project until then. Before a Play listing: confirm invitation login on a device, confirm the Pages origin is in Firebase authorized domains, ship a privacy policy URL (the in-app page), declare that recipe data is stored in your Firebase project, and do not upload social-media videos. This repository is not a Play Store submission.

## Limits

- Most social sites do not expose a recipe to a simple page fetch, and this app will not bypass logins, DRM, or anti-bot walls, and it will not download video files.
- If extraction fails, paste the caption, type the ingredients, or edit a partial result. Empty extractions are not saved as success.
- Email verification and password reset depend on Firebase's mail settings.
- Cloud Functions and security rules do nothing until they are deployed.
