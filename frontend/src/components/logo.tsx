import { Image } from "expo-image";

// The app logo shown inside the app. To use your own logo, replace assets/images/logo.png (keep the file name).
export function AppLogo({ size = 88 }: { size?: number }) {
  return <Image source={require("../../assets/images/logo.png")} style={{ width: size, height: size }} contentFit="contain" />;
}
