// Vector art for the intro story. Everything is plain SVG text, so it is small and sharp on every phone.
// Stage size is 360 x 740. The cliff edge is at x=226, y=250.

const SKIN = "#F2C29B";
const SKIN2 = "#C98E5F";
const INK = "#1F2937";

export const STAGE = { w: 360, h: 740, edgeX: 226, edgeY: 250 };

// ₹ drawn with strokes so it never depends on a phone font
const rupee = (cx: number, cy: number, s: number, color = "#FFFFFF") => {
  const k = s / 40;
  const p = (x: number, y: number) => `${(cx + (x - 20) * k).toFixed(1)} ${(cy + (y - 20) * k).toFixed(1)}`;
  return `<path d="M${p(8, 9)}H${p(32, 9).split(" ")[0]} M${p(8, 18)}H${p(32, 18).split(" ")[0]} M${p(12, 9)}C${p(33, 9)} ${p(33, 28)} ${p(12, 28)} L${p(30, 44)}" stroke="${color}" stroke-width="${(4.2 * k).toFixed(1)}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
};

export const coinSvg = (size = 80) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 80 80">
<circle cx="40" cy="40" r="37" fill="#1D4ED8"/><circle cx="40" cy="40" r="32" fill="#2563EB"/><circle cx="40" cy="40" r="28" fill="none" stroke="#93C5FD" stroke-width="2" opacity=".7"/>
${rupee(40, 40, 46)}</svg>`;

export const backgroundSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="1140" viewBox="-200 -200 760 1140">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#60A5FA"/><stop offset=".55" stop-color="#BAE6FD"/><stop offset="1" stop-color="#FEF3C7"/></linearGradient>
<linearGradient id="rock" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8B6B4A"/><stop offset="1" stop-color="#6B4F36"/></linearGradient>
</defs>
<rect x="-200" y="-200" width="760" height="1140" fill="url(#sky)"/>
<circle cx="300" cy="90" r="56" fill="#FDE68A" opacity=".45"/><circle cx="300" cy="90" r="36" fill="#FDE047"/>
<polygon points="226,520 300,430 350,490 420,400 560,540 560,740 226,740" fill="#A5B4FC" opacity=".55"/>
<polygon points="226,600 320,520 400,610 560,560 560,740 226,740" fill="#818CF8" opacity=".45"/>
<ellipse cx="380" cy="700" rx="200" ry="40" fill="#E0F2FE" opacity=".8"/>
<polygon points="-200,258 120,246 226,250 236,740 -200,740" fill="url(#rock)"/>
<g stroke="#5B422B" stroke-width="3" opacity=".35" stroke-linecap="round"><path d="M200 300 L214 360"/><path d="M170 420 L190 470"/><path d="M205 520 L216 590"/><path d="M130 340 L150 380"/><path d="M60 450 L90 500"/></g>
<polygon points="-200,238 120,226 226,230 228,262 120,258 -200,268" fill="#4ADE80"/>
<polygon points="-200,238 120,226 226,230 226,238 120,234 -200,246" fill="#86EFAC"/>
<g fill="#16A34A"><ellipse cx="20" cy="236" rx="16" ry="9"/><ellipse cx="60" cy="238" rx="10" ry="6"/></g>
</svg>`;

// Friend (top, holding the edge) + hero (upside down, holding the rupee). Anchor = top centre-right (92, 0).
export const chainSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="400" viewBox="0 0 160 400">
<!-- friend -->
<line x1="88" y1="16" x2="80" y2="66" stroke="#16A34A" stroke-width="13" stroke-linecap="round"/>
<circle cx="97" cy="5" r="8" fill="${SKIN}"/>
<line x1="80" y1="68" x2="80" y2="132" stroke="#16A34A" stroke-width="30" stroke-linecap="round"/>
<line x1="73" y1="134" x2="52" y2="180" stroke="#374151" stroke-width="14" stroke-linecap="round"/>
<line x1="88" y1="134" x2="70" y2="188" stroke="#374151" stroke-width="14" stroke-linecap="round"/>
<ellipse cx="49" cy="184" rx="9" ry="5" fill="${INK}"/><ellipse cx="66" cy="192" rx="9" ry="5" fill="${INK}"/>
<line x1="90" y1="78" x2="112" y2="146" stroke="#16A34A" stroke-width="12" stroke-linecap="round"/>
<circle cx="113" cy="150" r="8" fill="${SKIN}"/>
<circle cx="74" cy="46" r="17" fill="${SKIN}"/>
<path d="M57 42 Q60 26 76 28 Q92 28 91 44 Q82 34 70 36 Q62 37 57 42Z" fill="#3F2A1D"/>
<circle cx="68" cy="46" r="2.4" fill="${INK}"/><circle cx="82" cy="46" r="2.4" fill="${INK}"/>
<path d="M66 57 Q75 50 84 57" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
<path d="M94 34 Q99 42 94 46 Q89 42 94 34Z" fill="#7DD3FC"/>
<!-- hero (upside down) -->
<line x1="108" y1="150" x2="108" y2="212" stroke="#1E3A8A" stroke-width="14" stroke-linecap="round"/>
<line x1="120" y1="150" x2="120" y2="212" stroke="#1E3A8A" stroke-width="14" stroke-linecap="round"/>
<ellipse cx="108" cy="144" rx="9" ry="5" fill="${INK}"/><ellipse cx="121" cy="144" rx="9" ry="5" fill="${INK}"/>
<line x1="114" y1="212" x2="114" y2="270" stroke="#F97316" stroke-width="32" stroke-linecap="round"/>
<line x1="104" y1="268" x2="96" y2="318" stroke="#F97316" stroke-width="11" stroke-linecap="round"/>
<line x1="124" y1="268" x2="132" y2="318" stroke="#F97316" stroke-width="11" stroke-linecap="round"/>
<circle cx="114" cy="292" r="18" fill="${SKIN2}"/>
<path d="M96 296 Q99 316 114 314 Q130 316 132 296 Q124 308 114 306 Q104 308 96 296Z" fill="#1F1209"/>
<circle cx="107" cy="290" r="2.4" fill="${INK}"/><circle cx="121" cy="290" r="2.4" fill="${INK}"/>
<path d="M105 281 Q114 288 123 281" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
<!-- coin -->
<circle cx="114" cy="352" r="37" fill="#1D4ED8"/><circle cx="114" cy="352" r="32" fill="#2563EB"/><circle cx="114" cy="352" r="28" fill="none" stroke="#93C5FD" stroke-width="2" opacity=".7"/>
${rupee(114, 352, 46)}
<circle cx="97" cy="321" r="7" fill="${SKIN2}"/><circle cx="132" cy="321" r="7" fill="${SKIN2}"/>
</svg>`;

// Man at the top: one hand stretched out "to help", the rope lies unused beside his feet.
export const helperSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240" viewBox="0 0 200 240">
<ellipse cx="30" cy="229" rx="28" ry="8" fill="none" stroke="#A16207" stroke-width="6"/>
<ellipse cx="30" cy="219" rx="22" ry="7" fill="none" stroke="#A16207" stroke-width="6"/>
<ellipse cx="30" cy="210" rx="16" ry="6" fill="none" stroke="#B45309" stroke-width="6"/>
<path d="M50 230 C74 240 96 226 118 236" stroke="#A16207" stroke-width="6" fill="none" stroke-linecap="round"/>
<line x1="82" y1="172" x2="76" y2="224" stroke="#1F2937" stroke-width="15" stroke-linecap="round"/>
<line x1="100" y1="172" x2="108" y2="224" stroke="#1F2937" stroke-width="15" stroke-linecap="round"/>
<ellipse cx="74" cy="229" rx="11" ry="5.5" fill="${INK}"/><ellipse cx="112" cy="229" rx="11" ry="5.5" fill="${INK}"/>
<line x1="91" y1="104" x2="91" y2="174" stroke="#7C3AED" stroke-width="34" stroke-linecap="round"/>
<polyline points="78,112 60,142 84,154" fill="none" stroke="#7C3AED" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
<line x1="102" y1="112" x2="172" y2="96" stroke="#7C3AED" stroke-width="12" stroke-linecap="round"/>
<circle cx="179" cy="94" r="9" fill="${SKIN}"/>
<g stroke="${SKIN}" stroke-width="3" stroke-linecap="round"><line x1="184" y1="88" x2="192" y2="82"/><line x1="186" y1="93" x2="195" y2="91"/><line x1="184" y1="99" x2="192" y2="102"/></g>
<circle cx="91" cy="70" r="19" fill="${SKIN}"/>
<path d="M72 66 Q74 48 92 50 Q110 50 110 66 Q100 56 88 58 Q78 58 72 66Z" fill="#1F2937"/>
<circle cx="96" cy="70" r="2.5" fill="${INK}"/><circle cx="107" cy="70" r="2.5" fill="${INK}"/>
<path d="M92 63 L101 60" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
<path d="M86 81 Q97 89 108 79" stroke="${INK}" stroke-width="2.8" fill="none" stroke-linecap="round"/>
</svg>`;

// Drifting clouds (two layers move at different speeds for depth)
export const cloudSvg = (w = 150, opacity = 0.95) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.round(w * 0.36)}" viewBox="0 0 150 54">
<g fill="#FFFFFF" opacity="${opacity}"><ellipse cx="46" cy="38" rx="44" ry="14"/><ellipse cx="78" cy="26" rx="32" ry="18"/><ellipse cx="108" cy="38" rx="38" ry="14"/><ellipse cx="62" cy="20" rx="20" ry="13"/></g></svg>`;
