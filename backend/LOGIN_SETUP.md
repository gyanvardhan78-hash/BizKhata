# Login setup for Dhan Rakshak

The app now has its own login. Nothing here depends on Emergent.

| Method | Works without setup? | What you must connect |
|---|---|---|
| Email + password (sign up / log in) | Yes | Nothing |
| Google sign-in | No | A free Google Cloud project (steps below) |
| "Forgot password" by email | No | An email account that can send mail (steps below) |
| Phone number (OTP) | Not built yet | Coming in Version 3B (needs an SMS service) |

Until you finish a step, the matching button is simply hidden (Google) or shows a friendly message (reset).

## A. Google sign-in (about 15 minutes, free)
1. Open https://console.cloud.google.com and sign in with the Gmail you use for this project.
2. Top bar > project list > **New Project** > name it `Dhan Rakshak` > Create.
3. Left menu > **APIs & Services > OAuth consent screen** (may be called "Google Auth Platform").
   - User type **External**. App name `Dhan Rakshak`. Support email = your Gmail. Developer contact = your Gmail. Save.
   - Add scopes: `openid`, `email`, `profile`.
   - While the app is in **Testing**, only the Gmail addresses you add under **Test users** can sign in
     (add yours and your test customers). Press **Publish app** when you are ready for everyone.
4. **APIs & Services > Credentials > Create credentials > OAuth client ID**.
   - Application type: **Web application**. Name: `Dhan Rakshak backend`.
   - **Authorized redirect URIs > Add URI**:
     `https://YOUR-RENDER-ADDRESS/api/auth/google/callback`
     (for you: `https://bizkhata.onrender.com/api/auth/google/callback` if you keep that Render address)
   - Create. Copy the **Client ID** and **Client secret**.
5. On Render (your backend > Environment) add:
   - `GOOGLE_CLIENT_ID` = the Client ID
   - `GOOGLE_CLIENT_SECRET` = the Client secret
   Save and redeploy.
6. Check: open `https://YOUR-RENDER-ADDRESS/api/auth/config`. You should see `"google": true`.

The admin account (your `OWNER_EMAIL`) can only sign in with Google, never with a password.

## B. "Forgot password" email (free with Gmail)
1. Gmail account > Manage your Google Account > Security > turn on **2-Step Verification**.
2. Same page > search **App passwords** > create one named `Dhan Rakshak` > copy the 16-letter password.
3. On Render add:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `587`
   - `SMTP_USER` = your Gmail address
   - `SMTP_PASSWORD` = the 16-letter app password
   - `SMTP_FROM` = your Gmail address (optional)
4. Redeploy. `/api/auth/config` will show `"email_reset": true`.
A free Gmail account can send roughly 500 emails a day, which is plenty at the start. Later you can move to a
sending service (for example Brevo or Resend) by changing only these variables.

## C. Existing users
People who used Google before (through Emergent) keep their data: signing in with the same Google email opens
the same account.

## D. Phone-number login (OTP)
Phone login is built, and it stays hidden in the app until one of these is set on Render.

**Free testing (no SMS, no cost):** add `PHONE_TEST_NUMBERS` = `9999900001:123456` (you can list several, separated
by commas). Those numbers always get that fixed code, so you can test the whole flow. Use numbers you control, and
remove this variable before you launch, because anyone who knows a test number and code can log in as it.

**Real SMS:** every Indian OTP SMS must go through an SMS company and be registered under TRAI's DLT rules.
This costs money (roughly 15 to 25 paise per SMS) and needs business paperwork, which may need an adult or a
registered business. Steps with MSG91 (one of the common choices):
1. Create an MSG91 account and complete KYC.
2. Register your business and a **sender ID** and an **OTP template** on a DLT portal (MSG91 guides you; approval can take days).
3. In MSG91, create an **OTP template**, copy its **Template ID** and your **Auth Key**.
4. On Render add `SMS_PROVIDER` = `msg91`, `MSG91_AUTH_KEY` = your key, `MSG91_TEMPLATE_ID` = the template id. Redeploy.
5. `/api/auth/config` will show `"phone": true`.
The MSG91 request is written from their documented OTP format. Test it with one real SMS before you rely on it,
and tell me if their response format differs.

Limits already built in: a code works for 5 minutes, 5 wrong tries burn it, one SMS per 30 seconds, at most 3 per hour per number.
My advice: launch with Email + Google first. Add phone login later, when paperwork and a small SMS budget are ready.
