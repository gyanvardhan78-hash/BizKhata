import { Platform } from "react-native";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
} from "@react-native-firebase/auth";
import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";

import { GOOGLE_WEB_CLIENT_ID } from "@/src/config";

// Everything that talks to Firebase lives here. Each sign-in function returns a Firebase "ID token";
// the app then sends that token to our own server (see auth.tsx), which opens the normal session.

// The app always signs in through Firebase on a phone (no server round-trip decides this any more).
export const firebaseAvailable = Platform.OS !== "web";

let googleReady = false;
const ensureGoogle = () => {
  if (!googleReady) {
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
    googleReady = true;
  }
};

export async function fbEmailSignIn(email: string, password: string): Promise<string> {
  const cred = await signInWithEmailAndPassword(getAuth(), email.trim(), password);
  return cred.user.getIdToken();
}

export async function fbEmailRegister(email: string, password: string): Promise<string> {
  const cred = await createUserWithEmailAndPassword(getAuth(), email.trim(), password);
  try {
    await sendEmailVerification(cred.user); // a verification link is e-mailed by Firebase
  } catch {
    // not critical
  }
  return cred.user.getIdToken();
}

export async function fbSendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getAuth(), email.trim());
}

export async function fbGoogle(): Promise<string> {
  ensureGoogle();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
  const idToken = res.data.idToken;
  if (!idToken) throw Object.assign(new Error("no_id_token"), { code: "no_id_token" });
  const cred = await signInWithCredential(getAuth(), GoogleAuthProvider.credential(idToken));
  return cred.user.getIdToken();
}

// Phone: Firebase sends the SMS. `confirm(code)` finishes the sign-in. On many Android phones the SMS is read
// automatically and the user is signed in without typing; `fbOnUser` lets the screen notice that.
export type PhoneConfirmation = { confirm: (code: string) => Promise<string> };

export async function fbPhoneStart(e164: string): Promise<PhoneConfirmation> {
  // forget any earlier Firebase user (for example from a failed Google try) so it can never be mistaken for this phone
  try {
    await signOut(getAuth());
  } catch {
    // ignore
  }
  const conf = await signInWithPhoneNumber(getAuth(), e164);
  return {
    confirm: async (code: string) => {
      const cred = await conf.confirm(code);
      if (!cred) throw Object.assign(new Error("no_user"), { code: "auth/invalid-verification-code" });
      return cred.user.getIdToken();
    },
  };
}

export function fbOnUser(cb: (getToken: () => Promise<string>) => void): () => void {
  return onAuthStateChanged(getAuth(), (user) => {
    if (user && user.phoneNumber) cb(() => user.getIdToken()); // only a phone sign-in counts here
  });
}

export async function fbSignOut(): Promise<void> {
  try {
    await signOut(getAuth());
  } catch {
    // ignore
  }
  try {
    await GoogleSignin.signOut();
  } catch {
    // ignore
  }
}

// The raw error code, shown in small grey text so a problem can be named exactly.
export function firebaseErrorDetail(e: any): string {
  return String(e?.code ?? e?.detail ?? e?.message ?? "").slice(0, 120);
}

// Turns an error into one of our translated messages (returns the translation key).
export function firebaseErrorKey(e: any): string {
  const code = String(e?.code ?? e?.message ?? "");
  if (code.includes("cancelled") || code.includes("SIGN_IN_CANCELLED") || code === "12501") return "cancelled";
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return "auth.err_invalid";
  if (code.includes("email-already-in-use")) return "auth.err_exists";
  if (code.includes("weak-password")) return "auth.err_weak";
  if (code.includes("too-many-requests")) return "auth.err_too_many_fb";
  if (code.includes("network")) return "auth.err_network";
  if (code.includes("user-disabled")) return "auth.err_disabled";
  if (code.includes("invalid-phone-number")) return "phone.err_invalid";
  if (/invalid-verification-code|code-expired|session-expired/.test(code)) return "phone.err_code";
  if (code.includes("operation-not-allowed")) return "phone.err_not_enabled";
  if (/missing-client-identifier|app-not-authorized|invalid-app-credential|captcha-check-failed|app-check|play-integrity/i.test(code)) return "phone.err_app";
  if (/quota-exceeded|billing/.test(code)) return "phone.err_quota";
  if (code.includes("DEVELOPER_ERROR") || code === "10") return "auth.err_google_setup";
  return "auth.err_unknown";
}
