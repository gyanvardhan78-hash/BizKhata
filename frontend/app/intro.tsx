import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { SvgXml } from "react-native-svg";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { AppLogo } from "@/src/components/logo";
import { backgroundSvg, chainSvg, coinSvg, helperSvg, STAGE } from "@/src/intro/art";
import { markIntroSeen } from "@/src/intro/seen";
import { useI18n } from "@/src/i18n";

// One timeline drives everything. Times are in milliseconds.
const TOTAL = 14000;
const SC = 0.9; // size of the hanging men and the helper on the stage
const COIN = 67; // the falling rupee, same size as the one the hero holds
const CHAIN_LEFT = STAGE.edgeX - 92 * SC;
const COIN_END = { x: CHAIN_LEFT + 114 * SC, y: STAGE.edgeY + 352 * SC };
const HELPER = { left: 140 - 91 * SC, top: STAGE.edgeY - 232 * SC };

// builds an Animated interpolation from [time, value] pairs
const kf = (p: Animated.Value, pairs: [number, number][], extrapolate: "clamp" | "extend" = "clamp") =>
  p.interpolate({ inputRange: pairs.map(([t]) => t / TOTAL), outputRange: pairs.map(([, v]) => v), extrapolate });
const deg = (p: Animated.Value, pairs: [number, number][]) =>
  p.interpolate({ inputRange: pairs.map(([t]) => t / TOTAL), outputRange: pairs.map(([, v]) => `${v}deg`), extrapolate: "clamp" });

export default function Intro() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const progress = useRef(new Animated.Value(0)).current;
  const sway = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const [cap, setCap] = useState(0);
  const done = useRef(false);

  const bg = useMemo(backgroundSvg, []);
  const chain = useMemo(chainSvg, []);
  const helper = useMemo(helperSvg, []);
  const coin = useMemo(() => coinSvg(COIN), []);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    progress.stopAnimation();
    markIntroSeen().finally(() => router.replace("/login"));
  };

  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: TOTAL, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
      if (finished) finish();
    });
    Animated.loop(
      Animated.sequence([
        Animated.timing(sway, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sway, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    ).start();
    Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 260, useNativeDriver: true }),
      ]),
    ).start();
    const timers = [setTimeout(() => setCap(1), 300), setTimeout(() => setCap(2), 3500), setTimeout(() => setCap(3), 5700), setTimeout(() => setCap(0), 9900)];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scale = Math.min(width / STAGE.w, height / STAGE.h);
  const stageStyle = {
    position: "absolute" as const,
    width: STAGE.w,
    height: STAGE.h,
    left: (width - STAGE.w) / 2,
    top: (height - STAGE.h) / 2,
    transform: [{ scale }],
  };

  // --- falling rupee (0 - 3.3 s) ---
  const coinX = kf(progress, [[0, 150 - COIN / 2], [400, 150 - COIN / 2], [1600, STAGE.edgeX - COIN / 2], [3200, COIN_END.x - COIN / 2]]);
  const coinY = kf(progress, [[0, STAGE.edgeY - COIN - 4], [1600, STAGE.edgeY - COIN - 4], [2300, STAGE.edgeY + 40], [3200, COIN_END.y - COIN / 2]]);
  const coinRot = deg(progress, [[400, 0], [1600, 300], [3200, 900]]);
  const coinOpacity = kf(progress, [[3000, 1], [3300, 0]]);
  // --- the two men catch it (3.1 s) ---
  const chainOpacity = kf(progress, [[3000, 0], [3300, 1]]);
  const jolt = kf(progress, [[3300, 0], [3500, 22], [3800, -6], [4100, 0]]);
  const swayDeg = sway.interpolate({ inputRange: [0, 1], outputRange: ["-3deg", "3deg"] });
  // --- the helper walks in (5.5 s) and "helps" (7.3 s) ---
  const helperX = kf(progress, [[5400, -260], [7000, 0]]);
  const helperBob = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  const walking = kf(progress, [[5400, 1], [7000, 1], [7001, 0]]);
  const bubbleScale = kf(progress, [[7300, 0], [7700, 1.15], [7900, 1]]);
  const bubbleOpacity = kf(progress, [[7300, 0], [7400, 1], [9800, 1], [10200, 0]]);
  // --- title card (10 s) ---
  const cardOpacity = kf(progress, [[9900, 0], [10700, 1]]);
  const cardLift = kf(progress, [[9900, 30], [10700, 0]]);

  const caption = cap === 1 ? t("intro.cap1") : cap === 2 ? t("intro.cap2") : cap === 3 ? t("intro.cap3") : "";

  return (
    <View style={styles.root} testID="intro-screen">
      <View style={stageStyle} pointerEvents="none">
        <View style={{ position: "absolute", left: -200, top: -200 }}>
          <SvgXml xml={bg} width={760} height={1140} />
        </View>

        {/* helper at the top */}
        <Animated.View style={{ position: "absolute", left: HELPER.left, top: HELPER.top, transform: [{ translateX: helperX }] }}>
          <Animated.View style={{ transform: [{ translateY: Animated.multiply(helperBob, walking) }] }}>
            <SvgXml xml={helper} width={200 * SC} height={240 * SC} />
          </Animated.View>
        </Animated.View>

        {/* the two men hanging; they swing from the cliff edge */}
        <Animated.View style={{ position: "absolute", left: CHAIN_LEFT, top: STAGE.edgeY, opacity: chainOpacity, transform: [{ translateY: jolt }] }}>
          <Animated.View style={{ transform: [{ translateY: -200 * SC }, { rotate: swayDeg }, { translateY: 200 * SC }] }}>
            <SvgXml xml={chain} width={160 * SC} height={400 * SC} />
          </Animated.View>
        </Animated.View>

        {/* the falling rupee */}
        <Animated.View style={{ position: "absolute", left: 0, top: 0, opacity: coinOpacity, transform: [{ translateX: coinX }, { translateY: coinY }, { rotate: coinRot }] }}>
          <SvgXml xml={coin} width={COIN} height={COIN} />
        </Animated.View>

        {/* speech bubble of the "helper" */}
        <Animated.View style={[styles.bubble, { left: HELPER.left + 130 * SC, top: HELPER.top - 12, opacity: bubbleOpacity, transform: [{ scale: bubbleScale }] }]}>
          <AppText style={styles.bubbleText}>{t("intro.bubble")}</AppText>
        </Animated.View>
      </View>

      {/* captions */}
      {caption ? (
        <Animated.View style={[styles.captionBox, { bottom: insets.bottom + 28 }]} key={cap}>
          <AppText style={styles.caption}>{caption}</AppText>
        </Animated.View>
      ) : null}

      {/* title card */}
      <Animated.View style={[styles.card, { opacity: cardOpacity, transform: [{ translateY: cardLift }] }]} pointerEvents="none">
        <AppLogo size={96} />
        <AppText style={styles.title}>{t("common.appName")}</AppText>
        <AppText style={styles.tagline}>{t("intro.tagline")}</AppText>
      </Animated.View>

      <Pressable onPress={finish} style={[styles.skip, { top: insets.top + 12 }]} hitSlop={10} testID="intro-skip">
        <AppText style={styles.skipText}>{t("intro.skip")}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#BAE6FD", overflow: "hidden" },
  skip: { position: "absolute", right: 16, backgroundColor: "rgba(15,23,42,0.55)", paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  skipText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  captionBox: { position: "absolute", left: 20, right: 20, backgroundColor: "rgba(15,23,42,0.78)", borderRadius: 18, paddingHorizontal: 18, paddingVertical: 14 },
  caption: { color: "#FFFFFF", fontSize: 17, fontWeight: "700", textAlign: "center", lineHeight: 24 },
  bubble: { position: "absolute", backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 2, borderColor: "#1F2937" },
  bubbleText: { fontWeight: "800", color: "#1F2937", fontSize: 15 },
  card: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 14, backgroundColor: "rgba(239,246,255,0.96)" },
  title: { fontSize: 34, fontWeight: "800", color: "#1E3A8A" },
  tagline: { fontSize: 16, color: "#475569", textAlign: "center", paddingHorizontal: 32 },
});
