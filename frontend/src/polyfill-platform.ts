import { Platform } from "react-native";

// react-native-gifted-charts reads Platform.constants.reactNativeVersion at
// import time, which is undefined on react-native-web and crashes. Patch it
// before the chart library is imported.
const p = Platform as any;
if (!p.constants || !p.constants.reactNativeVersion) {
  try {
    p.constants = { ...(p.constants ?? {}), reactNativeVersion: { major: 0, minor: 0, patch: 0 } };
  } catch {
    // ignore if non-writable
  }
}

export {};
