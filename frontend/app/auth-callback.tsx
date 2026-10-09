import { Redirect } from "expo-router";

// The old browser-based Google flow was removed. If an old link opens this, go to the start.
export default function AuthCallbackRetired() {
  return <Redirect href="/" />;
}
