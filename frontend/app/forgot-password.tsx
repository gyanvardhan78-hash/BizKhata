import { Redirect } from "expo-router";

// Passwords no longer exist (Google is the only sign-in), so this old screen just sends people to Login.
export default function ForgotPasswordRetired() {
  return <Redirect href="/login" />;
}
