# Google sign-in (through Firebase) - Dhan Rakshak

**Google is the only way to sign in.** There is no password, no SMS and no email login to look after.
Nothing has to be set on Render for sign-in. The server checks Google's proof using Google's public keys.

## One-time setup in the Firebase Console
1. **Fingerprints**: Project settings > Your apps > Android `com.dhanrakshak.app` > Add fingerprint:
   - SHA-1:   `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`
   - SHA-256: `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`
   Download `google-services.json` again and replace `frontend/google-services.json`. (You already did this: Google login works.)
2. Authentication > Sign-in method: keep **Google** enabled.
3. *Recommended:* switch **Email/Password** and **Phone** to **Disabled**. The app never uses them, and the server
   refuses their tokens anyway ("google_only"), but switching them off leaves nothing extra to attack.
4. When you publish on the Play Store, also add the **App signing key** SHA-1 and SHA-256 from Play Console
   (Setup > App signing), then download `google-services.json` again.

## On Render
- You can delete `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `SMTP_*`, `SMS_PROVIDER`, `MSG91_*` and `PHONE_TEST_NUMBERS`. None of them is used any more.
- Health page: `https://YOUR-RENDER-ADDRESS/api/auth/firebase/check` should show `"certs_reachable": true`.

## Your admin account
The email in `OWNER_EMAIL` becomes admin when that Google account signs in. Nobody else can become admin.

## If sign-in fails, read the small grey "Technical detail" under the red message
| Detail | Meaning | Fix |
|---|---|---|
| `DEVELOPER_ERROR` or `10` | Fingerprint missing | Step 1, re-download the file, rebuild |
| `firebase_token_invalid` / `firebase_wrong_project` | The server refused Firebase's proof | Open the health page; send me the Render log line "Firebase token rejected" |
| `firebase_certs_unreachable` | Render could not download Google's keys | Wait a minute and retry |
| `google_only` | A non-Google token was sent | Only Continue with Google works |
