import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { SvgXml } from "react-native-svg";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { AppLogo } from "@/src/components/logo";
import { backgroundSvg, chainSvg, cloudSvg, coinSvg, helperSvg, STAGE } from "@/src/intro/art";
import { markIntroSeen } from "@/src/intro/seen";
import { useI18n } from "@/src/i18n";

// One timeline drives the whole story. All times are in milliseconds.
// Every caption stays on screen 5 to 8 seconds so it can be read comfortably.
const TOTAL = 30000;
const SC = 0.9; // size of the hanging men and the helper on the stage
const COIN = 67; // the falling rupee, same size as the one the hero holds
const CHAIN_LEFT = STAGE.edgeX - 92 * SC;
const COIN_END = { x: CHAIN_LEFT + 114 * SC, y: STAGE.edgeY + 352 * SC };
const HELPER = { left: 140 - 91 * SC, top: STAGE.edgeY - 232 * SC };

// when each part of the story happens
const CAPTIONS: { key: string; from: number; to: number }[] = [
  { key: "intro.cap1", from: 800, to: 6200 },
  { key: "intro.cap2", from: 7000, to: 13400 },
  { key: "intro.cap3", from: 14600, to: 22400 },
];
const FADE = 500;

const kf = (p: Animated.Value, pairs: [number, number][]) =>
  p.interpolate({ inputRange: pairs.map(([t]) => t / TOTAL), outputRange: pairs.map(([, v]) => v), extrapolate: "clamp" });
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
  const drift1 = useRef(new Animated.Value(0)).current;
  const drift2 = useRef(new Animated.Value(0)).current;
  const [barW, setBarW] = useState(0);
  const done = useRef(false);

  const bg = useMemo(backgroundSvg, []);
  const chain = useMemo(chainSvg, []);
  const helper = useMemo(helperSvg, []);
  const coin = useMemo(() => coinSvg(COIN), []);
  const cloudBig = useMemo(() => cloudSvg(150, 0.95), []);
  const cloudSmall = useMemo(() => cloudSvg(96, 0.8), []);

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
    const loop = (v: Animated.Value, ms: number) =>
      Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true })).start();
    loop(drift1, 52000);
    loop(drift2, 34000);
    Animated.loop(
      Animated.sequence([
        Animated.timing(sway, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sway, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    ).start();
    Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]),
    ).start();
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

  // --- 0 - 6.5 s: the rupee rolls to the edge, hesitates, and falls ---
  const coinX = kf(progress, [[0, 150 - COIN / 2], [800, 150 - COIN / 2], [3000, STAGE.edgeX - COIN / 2 - 4], [3800, STAGE.edgeX - COIN / 2 - 4], [6000, COIN_END.x - COIN / 2]]);
  const coinY = kf(progress, [[0, STAGE.edgeY - COIN - 4], [3800, STAGE.edgeY - COIN - 4], [4600, STAGE.edgeY + 10], [6000, COIN_END.y - COIN / 2]]);
  const coinRot = deg(progress, [[800, 0], [3000, 380], [3800, 400], [6000, 1000]]);
  const coinOpacity = kf(progress, [[5800, 1], [6300, 0]]);
  // --- 6 - 8 s: the two men catch it ---
  const chainOpacity = kf(progress, [[5800, 0], [6300, 1]]);
  const jolt = kf(progress, [[6300, 0], [6700, 22], [7300, -6], [7900, 0]]);
  const swayDeg = sway.interpolate({ inputRange: [0, 1], outputRange: ["-3deg", "3deg"] });
  // --- 13.8 - 16.5 s: the helper walks in; 16.8 s: he "helps" ---
  const helperX = kf(progress, [[13800, -260], [16500, 0]]);
  const helperBob = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  const walking = kf(progress, [[13800, 1], [16500, 1], [16501, 0]]);
  const bubbleScale = kf(progress, [[16800, 0], [17300, 1.15], [17600, 1]]);
  const bubbleOpacity = kf(progress, [[16800, 0], [17000, 1], [22200, 1], [22800, 0]]);
  // --- 23 s: title card ---
  const cardOpacity = kf(progress, [[22600, 0], [24200, 1]]);
  const cardLift = kf(progress, [[22600, 30], [24200, 0]]);
  const startOpacity = kf(progress, [[25200, 0], [26000, 1]]);
  // clouds
  const c1x = drift1.interpolate({ inputRange: [0, 1], outputRange: [-220, 420] });
  const c2x = drift2.interpolate({ inputRange: [0, 1], outputRange: [420, -160] });
  // progress bar (slides in from the left)
  const barX = progress.interpolate({ inputRange: [0, 1], outputRange: [-Math.max(barW, 1), 0] });

  return (
    <View style={styles.root} testID="intro-screen">
      <View style={stageStyle} pointerEvents="none">
        <View style={{ position: "absolute", left: -200, top: -200 }}>
          <SvgXml xml={bg} width={760} height={1140} />
        </View>
        <Animated.View style={{ position: "absolute", top: 70, left: 0, transform: [{ translateX: c1x }] }}>
          <SvgXml xml={cloudBig} width={150} height={54} />
        </Animated.View>
        <Animated.View style={{ position: "absolute", top: 150, left: 0, transform: [{ translateX: c2x }] }}>
          <SvgXml xml={cloudSmall} width={96} height={35} />
        </Animated.View>

        <Animated.View style={{ position: "absolute", left: HELPER.left, top: HELPER.top, transform: [{ translateX: helperX }] }}>
          <Animated.View style={{ transform: [{ translateY: Animated.multiply(helperBob, walking) }] }}>
            <SvgXml xml={helper} width={200 * SC} height={240 * SC} />
          </Animated.View>
        </Animated.View>

        <Animated.View style={{ position: "absolute", left: CHAIN_LEFT, top: STAGE.edgeY, opacity: chainOpacity, transform: [{ translateY: jolt }] }}>
          <Animated.View style={{ transform: [{ translateY: -200 * SC }, { rotate: swayDeg }, { translateY: 200 * SC }] }}>
            <SvgXml xml={chain} width={160 * SC} height={400 * SC} />
          </Animated.View>
        </Animated.View>

        <Animated.View style={{ position: "absolute", left: 0, top: 0, opacity: coinOpacity, transform: [{ translateX: coinX }, { translateY: coinY }, { rotate: coinRot }] }}>
          <SvgXml xml={coin} width={COIN} height={COIN} />
        </Animated.View>

        <Animated.View style={[styles.bubble, { left: HELPER.left + 130 * SC, top: HELPER.top - 12, opacity: bubbleOpacity, transform: [{ scale: bubbleScale }] }]}>
          <AppText style={styles.bubbleText}>{t("intro.bubble")}</AppText>
        </Animated.View>
      </View>

      {/* captions: each fades in, stays long enough to read, fades out */}
      {CAPTIONS.map((c) => (
        <Animated.View
          key={c.key}
          pointerEvents="none"
          style={[styles.captionBox, { bottom: insets.bottom + 36, opacity: kf(progress, [[c.from - FADE, 0], [c.from, 1], [c.to, 1], [c.to + FADE, 0]]) }]}
        >
          <AppText style={styles.caption}>{t(c.key)}</AppText>
        </Animated.View>
      ))}

      {/* title card */}
      <Animated.View style={[styles.card, { opacity: cardOpacity, transform: [{ translateY: cardLift }] }]} pointerEvents="none">
        <AppLogo size={104} />
        <AppText style={styles.title}>{t("common.appName")}</AppText>
        <AppText style={styles.tagline}>{t("intro.tagline")}</AppText>
      </Animated.View>
      <Animated.View style={[styles.startWrap, { bottom: insets.bottom + 48, opacity: startOpacity }]}>
        <Pressable onPress={finish} style={styles.startBtn} testID="intro-start">
          <AppText style={styles.startText}>{t("intro.start")}</AppText>
        </Pressable>
      </Animated.View>

      {/* progress bar + skip */}
      <View style={[styles.barTrack, { top: insets.top + 4 }]} onLayout={(e) => setBarW(e.nativeEvent.layout.width)} pointerEvents="none">
        <Animated.View style={[styles.barFill, { transform: [{ translateX: barX }] }]} />
      </View>
      <Pressable onPress={finish} style={[styles.skip, { top: insets.top + 16 }]} hitSlop={10} testID="intro-skip">
        <AppText style={styles.skipText}>{t("intro.skip")}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#BAE6FD", overflow: "hidden" },
  barTrack: { position: "absolute", left: 16, right: 16, height: 4, borderRadius: 2, backgroundColor: "rgba(15,23,42,0.18)", overflow: "hidden" },
  barFill: { height: 4, width: "100%", backgroundColor: "#FFFFFF" },
  skip: { position: "absolute", right: 16, backgroundColor: "rgba(15,23,42,0.55)", paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  skipText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  captionBox: { position: "absolute", left: 20, right: 20, backgroundColor: "rgba(15,23,42,0.82)", borderRadius: 20, paddingHorizontal: 20, paddingVertical: 16 },
  caption: { color: "#FFFFFF", fontSize: 18, fontWeight: "700", textAlign: "center", lineHeight: 27 },
  bubble: { position: "absolute", backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 2, borderColor: "#1F2937" },
  bubbleText: { fontWeight: "800", color: "#1F2937", fontSize: 15 },
  card: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 14, backgroundColor: "rgba(239,246,255,0.97)" },
  title: { fontSize: 36, fontWeight: "800", color: "#1E3A8A" },
  tagline: { fontSize: 17, color: "#475569", textAlign: "center", paddingHorizontal: 32, lineHeight: 24 },
  startWrap: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  startBtn: { backgroundColor: "#2563EB", paddingHorizontal: 40, paddingVertical: 16, borderRadius: 999 },
  startText: { color: "#FFFFFF", fontWeight: "800", fontSize: 17 },
});
