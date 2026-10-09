# Firebase login setup (Dhan Rakshak) - updated

Google, email + password and phone login all go through Firebase. The app signs in with Firebase, then sends
Firebase's proof to your server. The server checks the proof using **Google's public keys** (it downloads them
itself), so **nothing has to be set on Render for Firebase any more**. No API key, no project id.

## What to do on Render
- **Delete** `FIREBASE_API_KEY` (it is not used any more).
- `FIREBASE_PROJECT_ID`: delete it, or leave it exactly as `dhan-rakhsak`. A wrong value can no longer break login.
- Redeploy, then open `https://YOUR-RENDER-ADDRESS/api/auth/firebase/check` in a browser. You want:
  `"certs_reachable": true` and `"certs_readable": true`.

## Still needed in the Firebase Console (one time)
1. **Fingerprints** (Project settings > Your apps > Android `com.dhanrakshak.app` > Add fingerprint):
   - SHA-1:   `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`
   - SHA-256: `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`
   Then **download google-services.json again** and replace `frontend/google-services.json` in your repo.
   It must now contain an Android entry with `certificate_hash`. Rebuild the APK after replacing it.
2. Authentication > Sign-in method: enable **Email/Password**, **Google** and **Phone**.
3. Phone testing with no SMS: Phone provider > *Phone numbers for testing* > add `+91 99999 00001` with code `123456`.
   Real SMS can need Firebase's pay-as-you-go plan; test numbers are free. Test with a test number first.
4. Authentication > Templates: set the sender name to "Dhan Rakshak" and the language.

## If a login fails: read the small grey "Technical detail" line under the red message
| Detail shown | Meaning | Fix |
|---|---|---|
| `auth/missing-client-identifier`, `app-not-authorized`, `invalid-app-credential` | Firebase does not recognise this app build | Step 1 above: add SHA-1 and SHA-256, re-download google-services.json, rebuild |
| `auth/operation-not-allowed` | Phone (or the method) is switched off / region blocked | Step 2; Authentication > Settings > SMS region policy |
| `auth/quota-exceeded`, `billing...` | SMS limit or billing | Use a test number, or enable billing |
| `DEVELOPER_ERROR` or `10` (Google) | Fingerprint missing for Google sign-in | Step 1 |
| `auth/invalid-credential` | Wrong email/password | Retype; or this email only has a Google login (no password) |
| `firebase_token_invalid` / `firebase_wrong_project` | Our server refused Firebase's proof | Open the `/api/auth/firebase/check` page; send me the Render log line "Firebase token rejected" |
| `firebase_certs_unreachable` | Render could not download Google's keys | Wait a minute and retry; check the check page |

## Good to know
- **Forgot password only works for accounts that HAVE a password.** If you created your account with
  "Continue with Google", there is no password and Firebase sends no email. Use Continue with Google.
  (Firebase also hides whether an email exists, so it says "sent" either way.)
- Reset and verification emails come from Firebase and often land in **spam** the first time.
- Your admin email only becomes admin after it is verified (Google does this automatically).
- Keep the GitHub repo private.
