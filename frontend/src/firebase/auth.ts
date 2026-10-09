import { GoogleAuthProvider, getAuth, signInWithCredential, signOut } from "@react-native-firebase/auth";
import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";

import { GOOGLE_WEB_CLIENT_ID } from "@/src/config";

// Everything that talks to Firebase lives here (Google is the only sign-in method). It returns a Firebase "ID token";
// the app then sends that token to our own server (see auth.tsx), which opens the normal session.

let googleReady = false;
const ensureGoogle = () => {
  if (!googleReady) {
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
    googleReady = true;
  }
};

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
  if (code.includes("network")) return "auth.err_network";
  if (code.includes("user-disabled")) return "auth.err_disabled";
  if (code.includes("DEVELOPER_ERROR") || code === "10") return "auth.err_google_setup";
  if (/PLAY_SERVICES|SERVICE_NOT_AVAILABLE/i.test(code)) return "auth.err_play_services";
  return "auth.err_unknown";
}
