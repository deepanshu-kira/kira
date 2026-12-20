// ScaleAra cast: three ORIGINAL characters drawn in code (no franchise characters). Used by the brand reels (brandmedia/reel.py + templates/brand_reel.html).
//   bizCharacter(id, t, {mouth: 0..1, emotion, talk: bool}) -> SVG string (viewBox 0 0 400 520, feet at y = 504)
//   ids: ara (ScaleAra's guide), raju (dukaan wale bhaiya), meera (online seller). Emotions: neutral, happy, worried, surprised, thinking.
// Keep ids and emotions in sync with brandmedia/content.py.
(function () {
  const INK = "#140f0c";
  const f = (n) => (Math.round(n * 10) / 10).toString();
  const NAMES = { ara: "Ara", raju: "Raju bhaiya", meera: "Meera" };
  const EMO = {
    neutral:   { raise: 0,   tilt: 0,   smile: 0.25, eye: 1,    arm: 0 },
    happy:     { raise: -4,  tilt: -4,  smile: 1,    eye: 1,    arm: 1 },
    worried:   { raise: -6,  tilt: 12,  smile: -0.8, eye: 1.05, arm: 2 },
    surprised: { raise: -14, tilt: 0,   smile: 0.1,  eye: 1.3,  arm: 3 },
    thinking:  { raise: -2,  tilt: 6,   smile: 0,    eye: 0.95, arm: 4 },
  };
  const LOOKS = {
    raju:  { skin: "#c98a55", hair: "#1a1210", outfit: "#e8b04a", pants: "#3a2f28", style: "short", extra: "moustache" },
    meera: { skin: "#d9a07a", hair: "#1c1210", outfit: "#2fb5a0", pants: "#2a2521", style: "bun", extra: "bindi" },
  };

  function mouthPath(m, smile) {
    if (m < 0.08) { const c = 214 + smile * 12; return `<path d="M172 214 Q200 ${f(c)} 228 214" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`; }
    const h = 5 + m * 20, w = 20 + m * 6;
    return `<ellipse cx="200" cy="${f(218 + h / 4)}" rx="${f(w)}" ry="${f(h)}" fill="#3a0f12" stroke="${INK}" stroke-width="5"/><ellipse cx="200" cy="${f(218 + h * 0.7)}" rx="${f(w * 0.55)}" ry="${f(h * 0.35)}" fill="#ff7a8a"/>`;
  }

  function arms(pose, t, talk, color, hand) {
    const sway = Math.sin(t * 2) * 4, gest = talk ? Math.sin(t * 5.2) * 14 : 0;
    let l = 8 + sway, r = -8 - sway;
    if (pose === 1) { r = -150 + Math.sin(t * 7) * 16; l = 12 + sway; }
    else if (pose === 2) { l = -120; r = -120 + 10 * Math.sin(t * 9); }
    else if (pose === 3) { l = -75; r = 75; }
    else if (pose === 4) { r = -125; l = 10 + sway; }
    else { l += gest * 0.6; r -= gest; }
    const arm = (x, a) => `<g transform="rotate(${f(a)} ${x} 292)"><rect x="${x - 15}" y="284" width="30" height="86" rx="15" fill="${color}" stroke="${INK}" stroke-width="7"/><circle cx="${x}" cy="378" r="17" fill="${hand}" stroke="${INK}" stroke-width="7"/></g>`;
    return { left: arm(108, l), right: arm(292, r) };
  }

  function human(id, t, o) {
    const L = LOOKS[id], e = EMO[o.emotion] || EMO.neutral, m = Math.max(0, Math.min(1, o.mouth || 0));
    const blink = ((t + (id === "raju" ? 0.7 : 1.9)) % 3.4) > 3.27 ? 0.1 : 1, breathe = 1 + Math.sin(t * 2.1) * 0.012;
    const look = Math.sin(t * 0.9) * 5;
    const a = arms(e.arm, t, o.talk, L.outfit, L.skin);
    const hair = L.style === "bun"
      ? `<circle cx="200" cy="64" r="34" fill="${L.hair}" stroke="${INK}" stroke-width="7"/><path d="M118 168 C108 80 150 62 200 62 C250 62 292 80 282 168 C270 132 240 112 200 112 C160 112 130 132 118 168Z" fill="${L.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`
      : `<path d="M120 160 C110 86 152 70 200 70 C248 70 290 86 280 160 C268 124 238 110 200 110 C162 110 132 124 120 160Z" fill="${L.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;
    const extra = L.extra === "moustache"
      ? `<path d="M158 200 Q180 186 200 198 Q220 186 242 200 Q222 212 200 204 Q178 212 158 200Z" fill="${L.hair}" stroke="${INK}" stroke-width="4"/>`
      : `<circle cx="200" cy="122" r="6" fill="#e0245e"/><circle cx="118" cy="190" r="7" fill="#ffd93d" stroke="${INK}" stroke-width="3"/><circle cx="282" cy="190" r="7" fill="#ffd93d" stroke="${INK}" stroke-width="3"/>`;
    const eye = (x) => `<g><ellipse cx="${x}" cy="168" rx="17" ry="${f(21 * blink * e.eye)}" fill="#fff" stroke="${INK}" stroke-width="5"/><circle cx="${f(x + look)}" cy="169" r="${f(8 * Math.min(1, blink + 0.2))}" fill="${INK}"/></g>`;
    const brow = (x, dir) => `<path d="M${x - 20} ${f(140 + e.raise + dir * e.tilt * 0.5)} L${x + 20} ${f(140 + e.raise - dir * e.tilt * 0.5)}" stroke="${L.hair}" stroke-width="9" stroke-linecap="round"/>`;
    const apron = id === "raju" ? `<path d="M150 300 H250 V428 H150Z" fill="#f1ebe3" stroke="${INK}" stroke-width="6" opacity=".95"/><rect x="170" y="330" width="60" height="38" rx="8" fill="none" stroke="${INK}" stroke-width="4" opacity=".5"/>` : `<path d="M120 292 Q200 330 280 292 L280 310 Q200 350 120 310Z" fill="#ff5a2c" stroke="${INK}" stroke-width="5"/>`;
    return `<ellipse cx="200" cy="506" rx="120" ry="12" fill="#000" opacity=".35"/>
    <g stroke="${INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
      <rect x="146" y="418" width="46" height="86" rx="18" fill="${L.pants}"/><rect x="208" y="418" width="46" height="86" rx="18" fill="${L.pants}"/>
      <rect x="132" y="490" width="68" height="16" rx="8" fill="${INK}"/><rect x="200" y="490" width="68" height="16" rx="8" fill="${INK}"/>
    </g>
    ${a.left}
    <g transform="translate(0 ${f((1 - breathe) * 300)}) scale(1 ${f(breathe)})">
      <rect x="116" y="270" width="168" height="170" rx="52" fill="${L.outfit}" stroke="${INK}" stroke-width="7"/>${apron}
      <rect x="180" y="248" width="40" height="34" rx="14" fill="${L.skin}" stroke="${INK}" stroke-width="7"/>
    </g>
    ${a.right}
    <g transform="translate(0 ${f(Math.sin(t * 2.1) * -2)})">
      <ellipse cx="124" cy="176" rx="14" ry="20" fill="${L.skin}" stroke="${INK}" stroke-width="6"/><ellipse cx="276" cy="176" rx="14" ry="20" fill="${L.skin}" stroke="${INK}" stroke-width="6"/>
      <circle cx="200" cy="170" r="82" fill="${L.skin}" stroke="${INK}" stroke-width="7"/>
      ${hair}${eye(166)}${eye(234)}${brow(166, 1)}${brow(234, -1)}
      <path d="M200 176 q-8 22 4 26" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" opacity=".7"/>
      ${mouthPath(m, e.smile)}${extra}
    </g>`;
  }

  function ara(t, o) {
    const e = EMO[o.emotion] || EMO.neutral, m = Math.max(0, Math.min(1, o.mouth || 0));
    const blink = (t % 3.1) > 2.97 ? 0.12 : 1, bob = Math.sin(t * 2.4) * 3;
    const wave = e.arm === 1 ? Math.sin(t * 8) * 18 - 140 : e.arm === 3 ? -100 : (o.talk ? 22 + Math.sin(t * 5) * 22 : 8 + Math.sin(t * 2) * 5);
    const happyEye = e.arm === 1 ? 0.55 : 1;
    return `<ellipse cx="200" cy="506" rx="118" ry="12" fill="#000" opacity=".35"/>
    <g stroke="${INK}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round" transform="translate(0 ${f(bob)})">
      <path d="M200 70 V34" fill="none"/><circle cx="200" cy="28" r="18" fill="#ffd93d"/>
      <rect x="146" y="410" width="44" height="94" rx="18" fill="#2a2521"/><rect x="210" y="410" width="44" height="94" rx="18" fill="#2a2521"/>
      <rect x="132" y="490" width="68" height="16" rx="8" fill="#ff5a2c"/><rect x="200" y="490" width="68" height="16" rx="8" fill="#ff5a2c"/>
      <g transform="rotate(${f(o.talk ? -20 - Math.sin(t * 4) * 10 : -6)} 112 300)"><rect x="96" y="288" width="32" height="92" rx="16" fill="#ff5a2c"/><circle cx="112" cy="386" r="18" fill="#f1ebe3"/></g>
      <rect x="112" y="268" width="176" height="160" rx="56" fill="#ff5a2c"/>
      <circle cx="200" cy="346" r="34" fill="#f1ebe3"/><path d="M186 362 L200 328 L214 362 M191 352 H209" fill="none" stroke="#ff5a2c" stroke-width="9"/>
      <g transform="rotate(${f(wave)} 288 300)"><rect x="272" y="288" width="32" height="92" rx="16" fill="#ff5a2c"/><circle cx="288" cy="386" r="18" fill="#f1ebe3"/></g>
      <rect x="58" y="62" width="284" height="214" rx="88" fill="#f1ebe3"/>
      <rect x="36" y="128" width="40" height="82" rx="18" fill="#ffd93d"/><rect x="324" y="128" width="40" height="82" rx="18" fill="#ffd93d"/>
      <rect x="90" y="96" width="220" height="146" rx="62" fill="#171412"/>
    </g>
    <g fill="#ff5a2c"><ellipse cx="152" cy="158" rx="20" ry="${f(26 * blink * happyEye * e.eye)}"/><ellipse cx="248" cy="158" rx="20" ry="${f(26 * blink * happyEye * e.eye)}"/></g>
    <g fill="#f1ebe3"><circle cx="${f(158 + Math.sin(t * 1.2) * 5)}" cy="152" r="${f(6 * blink)}"/><circle cx="${f(254 + Math.sin(t * 1.2) * 5)}" cy="152" r="${f(6 * blink)}"/></g>
    <path d="M128 ${f(122 + e.raise * 0.6)} L176 ${f(116 + e.raise * 0.6 + e.tilt * 0.4)} M224 ${f(116 + e.raise * 0.6 + e.tilt * 0.4)} L272 ${f(122 + e.raise * 0.6)}" stroke="#ff5a2c" stroke-width="7" stroke-linecap="round" fill="none" opacity=".9"/>
    ${m < 0.08
      ? `<path d="M172 206 Q200 ${f(212 + e.smile * 16)} 228 206" fill="none" stroke="#ff5a2c" stroke-width="8" stroke-linecap="round"/>`
      : `<rect x="${f(188 - m * 10)}" y="198" width="${f(24 + m * 20)}" height="${f(8 + m * 24)}" rx="${f(6 + m * 10)}" fill="#ff5a2c"/>`}`;
  }

  function bizCharacter(id, t, o) {
    o = o || {};
    const body = id === "ara" ? ara(t, o) : human(LOOKS[id] ? id : "raju", t, o);
    return `<svg viewBox="0 0 400 520" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  }
  const g = typeof window !== "undefined" ? window : globalThis;
  g.bizCharacter = bizCharacter;
  g.BIZ_NAMES = NAMES;
  g.BIZ_IDS = Object.keys(NAMES);
  g.BIZ_EMOTIONS = Object.keys(EMO);
})();
