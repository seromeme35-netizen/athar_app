# عثر عليه (Athar)

Lost-and-found for pilgrimage crowds. Idea by Mohammed Saadoun. Arabic first, with Persian, Urdu and English.

- `src/` the app (plain JavaScript, bundled by esbuild). `src/store-firebase.js` is the only file that touches Firebase.
- `test/` a browser test against an in-memory store. Run `npm test`.
- `functions/` Cloud Functions: nearby alerts for child reports, statistics, hourly cleanup. Run `npm --prefix functions test`.
- `firestore.rules` access rules. `.github/workflows/` builds the APK, deploys the server and the web version.
- `SETUP-AR.md` how to set it up from a phone.
