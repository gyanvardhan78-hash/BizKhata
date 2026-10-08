# Firebase login setup (Dhan Rakshak)

With Firebase connected, **Google, email + password, and phone-number** login all go through Firebase.
The app signs in with Firebase, sends Firebase's proof to your server, and your server opens its own normal
session (so plans, payments and data work exactly as before). If the Firebase variables are not set on Render,
the app falls back to the older built-in login automatically.

## Step 1 - Register the app's fingerprints (this is what is missing right now)
Your `google-services.json` has no Android client yet. Google sign-in and phone login will not work until the
app's signing fingerprints are added.
1. Firebase Console > your project > the gear icon > **Project settings** > **Your apps** > the Android app
   `com.dhanrakshak.app`.
2. **Add fingerprint** twice, with exactly these (they belong to the key the GitHub build signs with):
   - SHA-1:   `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`
   - SHA-256: `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`
3. Click **Download google-services.json** again and replace `frontend/google-services.json` in your repo.
   (The new file now contains an Android entry with `certificate_hash`.)
4. When you later publish on the Play Store, Google re-signs the app. Then also add the **App signing key
   SHA-1/SHA-256** shown in Play Console (Setup > App signing) and download the file again.

## Step 2 - Switch on the three sign-in methods
Firebase Console > **Authentication** > **Sign-in method**: enable **Email/Password**, **Google** (choose your
support email) and **Phone**.
- **Phone testing without SMS cost:** Phone provider > *Phone numbers for testing* > add a number and a code
  (for example +91 99999 00001 and 123456). Those work with no real SMS.
- **Real SMS:** Firebase may require the **Blaze (pay-as-you-go)** plan for real SMS beyond a small free quota.
  Check Firebase's current pricing page. Indian SMS rules (DLT) are handled by Firebase/Google, not by you.
- Authentication > **Templates**: set the sender name to "Dhan Rakshak" and choose Hindi/English for the
  verification and password-reset emails.

## Step 3 - Tell your server about Firebase (Render > Environment)
- `FIREBASE_PROJECT_ID` = `dhan-rakhsak`
- `FIREBASE_API_KEY` = a **server key**: Google Cloud Console > APIs & Services > Credentials > Create credentials >
  API key. Restrict it under *API restrictions* to **Identity Toolkit API** only (do not set an Android restriction,
  because your server is not an Android app). Paste that key here.
Redeploy, then open `https://YOUR-RENDER-ADDRESS/api/auth/config`. It must show `"firebase": true`.

## Step 4 - Build and test
Push the new files, run the APK build, install, and check:
1. Sign up with email and password; the verification email arrives; log out and log in again.
2. Forgot password: a reset link arrives by email (Firebase sends it; no SMTP needed any more).
3. Continue with Google: pick an account and land in the app once.
4. Phone: use a test number first, then a real one.
Stock shows `b11`, Settings shows "build 11".

## How the safety rules work
- Your admin email only becomes admin after it is **verified** (Google does this automatically). A password
  account on that address that was never verified is refused.
- An unverified email never opens someone else's existing account.
- Older users keep their data: signing in with the same verified Google email opens the same account.

## If something fails
- Google says "developer error" / "code 10": the fingerprints in Step 1 are missing or the old
  google-services.json is still in the repo.
- Phone says "app not authorized": same cause (SHA-256) or Phone is not enabled.
- `/api/auth/config` shows `"firebase": false`: the two Render variables are missing or Render was not redeployed.
