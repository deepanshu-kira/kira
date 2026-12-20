// HeroVerse cast: four ORIGINAL characters drawn in code (no franchise characters), each with emotions, poses, blinking, breathing and lip-sync.
//   drawCharacter(id, t, {mouth: 0..1, emotion, pose, uid, look: [x, y]})  -> SVG string (viewBox 0 0 400 520, feet at y = 504)
// Keep the ids / emotions / poses in sync with engine/cast.py (tests/test_cast.py checks it).
(function () {
  const INK = "#140b33";
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const f = (n) => (Math.round(n * 10) / 10).toString();

  const CHARACTERS = {
    vee:   { kind: "robot", name: "Vee",   role: "friendly robot host: intros, outros, explaining, calm facts" },
    spark: { kind: "human", name: "Spark", role: "young hero: hype, power, action, good news", skin: "#c98a55", hair: "#1c1233", hairStyle: "spiky", suit: "#18b4ff", suit2: "#0b63d6", trim: "#ffd93d", boots: "#ff3b5c", cape: "#ff3b5c", mask: "#ff3b5c", emblem: "bolt", eyes: "normal", brow: "#1c1233" },
    shade: { kind: "human", name: "Shade", role: "hooded villain: threats, dark secrets, danger, the other side", skin: "#3b2d6b", hair: "#1a0f33", hairStyle: "hood", suit: "#2a1a52", suit2: "#190e38", trim: "#ff4d6d", boots: "#120a26", cape: "#3a1c70", mask: null, emblem: "claw", eyes: "glow", brow: "#ff4d6d" },
    pixel: { kind: "human", name: "Pixel", role: "nerdy theory detective: clues, hidden details, 'did you notice', numbers", skin: "#e0a878", hair: "#5a2d16", hairStyle: "curly", suit: "#ff8a3d", suit2: "#c9531a", trim: "#fff2c4", boots: "#3a2a6e", cape: null, mask: null, emblem: "question", eyes: "normal", brow: "#5a2d16", glasses: true, prop: "magnifier" },
  };

  // emotion -> numbers. eye: height scale, lid: fraction of the eye hidden from the top, brow: y offset (negative = up),
  // tilt: inner brow end lower (+ angry, - sad), asym: extra lift of the right brow, corner: mouth corner raise (+ smile),
  // base: resting mouth opening, look: pupil offset, pupil: size
  const EMO = {
    neutral: { eye: 1,    lid: 0,    brow: 0,   tilt: 0,   asym: 0,  corner: 1,  base: 0,    look: [0, 0],     pupil: 1,    blush: 0 },
    happy:   { eye: 0.95, lid: 0,    brow: -6,  tilt: -2,  asym: 0,  corner: 9,  base: 0.1,  look: [0, 0],     pupil: 1.05, blush: 0.5 },
    excited: { eye: 1.18, lid: 0,    brow: -14, tilt: -4,  asym: 0,  corner: 11, base: 0.45, look: [0, -1],    pupil: 1.15, blush: 0.6 },
    shock:   { eye: 1.3,  lid: 0,    brow: -20, tilt: -3,  asym: 0,  corner: -2, base: 0.85, look: [0, 0],     pupil: 0.55, blush: 0 },
    angry:   { eye: 0.85, lid: 0.28, brow: 4,   tilt: 17,  asym: 0,  corner: -7, base: 0.18, look: [0, 1],     pupil: 0.95, blush: 0 },
    sad:     { eye: 0.92, lid: 0.14, brow: -2,  tilt: -15, asym: 0,  corner: -9, base: 0.05, look: [0, 2],     pupil: 1.05, blush: 0 },
    think:   { eye: 0.95, lid: 0.08, brow: -3,  tilt: 3,   asym: -9, corner: -1, base: 0.04, look: [-1.6, -2], pupil: 1,    blush: 0 },
    smug:    { eye: 0.9,  lid: 0.42, brow: -2,  tilt: 5,   asym: -8, corner: 8,  base: 0.04, look: [1, 0],     pupil: 1,    blush: 0.2 },
    scared:  { eye: 1.22, lid: 0,    brow: -16, tilt: -11, asym: 0,  corner: -6, base: 0.4,  look: [0, 0.5],   pupil: 0.7,  blush: 0 },
  };
  const EMOTIONS = Object.keys(EMO);
  const POSES = ["idle", "wave", "point_up", "cheer", "think", "present", "fists", "shrug", "explain", "hold"];
  // what a hand can hold (keep equal to engine/cast.py PROPS) and the look options of a saved character (keep equal to engine/characters.py)
  const PROPS = ["magnifier", "phone", "coin", "book", "key", "trophy", "bulb", "rocket", "heart", "sword", "torch", "staff", "gift", "laptop"];
  const LOOK = {
    hairStyle: ["spiky", "curly", "hood", "none", "short", "long", "bun", "ponytail", "bald"],
    beard: ["none", "stubble", "mustache", "goatee", "full"], headgear: ["none", "crown", "turban", "cap", "hat", "headband"],
    outfit: ["suit", "robe", "coat"], age: ["kid", "young", "adult", "old"], build: ["slim", "normal", "broad"],
    accessory: ["none", "scarf", "necklace", "earrings"], mark: ["none", "scar", "freckles"],
  };
  // head attitude per emotion: [tilt degrees, drop px] (sad looks down, smug tilts back, shock rears up)
  const HEAD = { neutral: [0, 0], happy: [2, -1], excited: [0, -3], shock: [0, -6], angry: [0, 5], sad: [-2, 9], think: [6, 0], smug: [-6, -1], scared: [0, -4] };

  // hand targets relative to each shoulder (x: outward is +), [left, right] as the viewer sees them
  function handTargets(pose, t) {
    const idle = [24 + Math.sin(t * 1.7) * 4, 100 + Math.sin(t * 2.3) * 3];
    const bounce = Math.sin(t * 9) * 8;
    switch (pose) {
      case "wave":     return [idle, [46 + Math.sin(t * 9) * 22, -92 + Math.abs(Math.sin(t * 9)) * 10]];
      case "point_up": return [idle, [22, -128 + Math.sin(t * 4) * 5]];
      case "cheer":    return [[44, -112 + bounce], [44, -112 - bounce]];
      case "think":    return [idle, [-62, -44]];
      case "present":  return [idle, [112, 14 + Math.sin(t * 2) * 6]];
      case "fists":    return [[36, 44 + Math.sin(t * 7) * 4], [36, 44 - Math.sin(t * 7) * 4]];
      case "explain":  return [idle, [70 + Math.sin(t * 3) * 14, -20 + Math.sin(t * 4) * 10]];
      case "hold":     return [idle, [60, -34 + Math.sin(t * 2) * 4]];
      case "shrug":    return [[66, 34 + Math.sin(t * 3) * 3], [66, 34 + Math.sin(t * 3) * 3]];
      default:         return [idle, [idle[0], idle[1] + Math.sin(t * 2 + 1) * 3]];
    }
  }

  // two-bone IK: shoulder -> elbow -> hand
  function arm(sx, sy, tx, ty, l1, l2) {
    let dx = tx - sx, dy = ty - sy;
    let d = clamp(Math.hypot(dx, dy), 18, l1 + l2 - 1);
    const a = Math.atan2(dy, dx);
    const A = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const c1 = [sx + l1 * Math.cos(a + A), sy + l1 * Math.sin(a + A)];
    const c2 = [sx + l1 * Math.cos(a - A), sy + l1 * Math.sin(a - A)];
    const e = c1[1] > c2[1] ? c1 : c2;  // the elbow hangs low
    const h = [sx + d * Math.cos(a), sy + d * Math.sin(a)];
    return { e, h };
  }

  function limb(sx, sy, side, target, L, color, handFill, handR, thick) {
    const { e, h } = arm(sx, sy, sx + side * target[0], sy + target[1], L, L);
    const p = `M${f(sx)} ${f(sy)}L${f(e[0])} ${f(e[1])}L${f(h[0])} ${f(h[1])}`;
    return { h, svg: `<path d="${p}" fill="none" stroke="${INK}" stroke-width="${thick + 12}" stroke-linecap="round" stroke-linejoin="round"/><path d="${p}" fill="none" stroke="${color}" stroke-width="${thick}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="${f(h[0])}" cy="${f(h[1])}" r="${handR}" fill="${handFill}" stroke="${INK}" stroke-width="7"/>` };
  }

  function emblem(kind, x, y, color) {
    const s = `fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
    if (kind === "bolt") return `<path d="M${x + 6} ${y - 26}L${x - 16} ${y + 4}H${x - 2}L${x - 8} ${y + 26}L${x + 18} ${y - 6}H${x + 3}Z" ${s}/>`;
    if (kind === "claw") return `<path d="M${x - 18} ${y - 24}Q${x - 6} ${y} ${x - 10} ${y + 24}M${x} ${y - 28}Q${x + 12} ${y} ${x + 6} ${y + 28}M${x + 18} ${y - 24}Q${x + 26} ${y} ${x + 20} ${y + 24}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"/>`;
    if (kind === "star") return `<path d="M${x} ${y - 27}L${x + 8} ${y - 9}L${x + 27} ${y - 7}L${x + 13} ${y + 7}L${x + 17} ${y + 27}L${x} ${y + 17}L${x - 17} ${y + 27}L${x - 13} ${y + 7}L${x - 27} ${y - 7}L${x - 8} ${y - 9}Z" ${s}/>`;
    if (kind === "shield") return `<path d="M${x - 22} ${y - 24}H${x + 22}V${y + 4}Q${x + 22} ${y + 22} ${x} ${y + 30}Q${x - 22} ${y + 22} ${x - 22} ${y + 4}Z" ${s}/>`;
    return `<circle cx="${x}" cy="${y}" r="22" ${s}/><text x="${x}" y="${y + 13}" text-anchor="middle" font-family="Impact,Anton,sans-serif" font-size="36" fill="${INK}">?</text>`;
  }

  function mouth(cx, cy, w, e, open, color, tongue) {
    const c = e.corner;
    w = w * shapeW(); open = Math.min(1, open * (SHAPE > 0 ? 1.1 : 1 - 0.12 * -SHAPE));
    if (open < 0.08) return `<path d="M${f(cx - w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + c * 1.1 + 2)} ${f(cx + w)} ${f(cy - c * 0.45)}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
    const depth = 6 + open * 34;
    return `<path d="M${f(cx - w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + c * 0.5)} ${f(cx + w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + depth * 1.9)} ${f(cx - w)} ${f(cy - c * 0.45)}Z" fill="${color}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
      (open > 0.3 ? `<ellipse cx="${f(cx)}" cy="${f(cy + depth * 0.72)}" rx="${f(w * 0.5)}" ry="${f(depth * 0.22)}" fill="#ff7a93"/>` : "");
  }


  // ---------------------------------------------------------------- v5.21 finer look + props (all drawn in code)
  let SHAPE = 0; // mouth shape of the current call: -1 spread (ee) .. +1 round (oo)
  const shapeW = () => (SHAPE > 0 ? 1 - 0.42 * SHAPE : 1 - 0.22 * SHAPE);
  function heldAt(kind, h, t) {
    if (!kind || !h) return "";
    const g = (inner, rot) => `<g transform="translate(${f(h[0])} ${f(h[1])})${rot ? ` rotate(${rot})` : ""}" stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${inner}</g>`;
    const glow = 0.55 + 0.3 * Math.sin(t * 4);
    switch (kind) {
      case "magnifier": return g(`<rect x="-5" y="-6" width="10" height="46" rx="5" fill="#5a3a1a"/><circle cx="0" cy="-30" r="26" fill="#bff3ff" fill-opacity=".55"/>`, -35);
      case "phone": return g(`<rect x="-20" y="-70" width="40" height="72" rx="9" fill="#1b1b2f"/><rect x="-15" y="-63" width="30" height="54" rx="4" fill="#4dfcff" fill-opacity="${f(glow)}" stroke="none"/><circle cx="0" cy="-5" r="2.5" fill="#fff" stroke="none"/>`, -8);
      case "coin": { const rx = 6 + 22 * Math.abs(Math.cos(t * 3)); return g(`<ellipse cx="0" cy="-36" rx="${f(rx)}" ry="28" fill="#ffd93d"/><ellipse cx="0" cy="-36" rx="${f(rx * 0.7)}" ry="20" fill="none" stroke="#c9961a" stroke-width="3"/>${rx > 16 ? `<text x="0" y="-27" text-anchor="middle" font-family="Impact,Anton,sans-serif" font-size="26" fill="#8a5a00" stroke="none">\u20b9</text>` : ""}`); }
      case "book": return g(`<rect x="-32" y="-56" width="64" height="48" rx="5" fill="#7b5cff"/><rect x="-27" y="-51" width="54" height="38" rx="3" fill="#fff8e1" stroke-width="3"/><path d="M0 -51V-13" stroke-width="3"/><path d="M-20 -40H-6M-20 -30H-6M6 -40H20M6 -30H20" stroke-width="3"/>`, -6);
      case "key": return g(`<circle cx="0" cy="-58" r="15" fill="none" stroke="#ffd93d" stroke-width="10"/><circle cx="0" cy="-58" r="15" fill="none"/><rect x="-4" y="-44" width="8" height="48" rx="3" fill="#ffd93d"/><path d="M4 -8H18M4 0H14" stroke="#ffd93d" stroke-width="7"/>`);
      case "trophy": return g(`<path d="M-24 -74H24V-52Q24 -32 0 -28Q-24 -32 -24 -52Z" fill="#ffd93d"/><path d="M-24 -66Q-42 -66 -38 -52Q-34 -42 -22 -42M24 -66Q42 -66 38 -52Q34 -42 22 -42" fill="none"/><rect x="-5" y="-28" width="10" height="16" fill="#ffd93d"/><rect x="-18" y="-12" width="36" height="12" rx="3" fill="#c9961a"/>`);
      case "bulb": { let r = ""; for (let k = 0; k < 7; k++) { const a = Math.PI * (1.1 + k * 0.133), L1 = 34, L2 = 46 + 6 * Math.sin(t * 6 + k); r += `<path d="M${f(Math.cos(a) * L1)} ${f(-54 + Math.sin(a) * L1)}L${f(Math.cos(a) * L2)} ${f(-54 + Math.sin(a) * L2)}" stroke="#ffd93d" stroke-width="5" fill="none"/>`; } return g(r + `<circle cx="0" cy="-54" r="24" fill="#fff3a0" fill-opacity="${f(0.75 + 0.2 * Math.sin(t * 5))}"/><rect x="-11" y="-32" width="22" height="16" rx="4" fill="#9aa3b5"/>`); }
      case "rocket": return g(`<path d="M0 -92Q22 -66 18 -30H-18Q-22 -66 0 -92Z" fill="#f4f6ff"/><circle cx="0" cy="-60" r="8" fill="#4dfcff"/><path d="M-18 -42L-32 -22L-18 -26ZM18 -42L32 -22L18 -26Z" fill="#ff3b5c"/><path d="M-9 -30Q0 ${f(-6 + Math.sin(t * 20) * 8)} 9 -30Z" fill="#ff8a3d"/>`, 12);
      case "heart": { const s = 1 + 0.08 * Math.sin(t * 7); return g(`<g transform="scale(${f(s)})"><path d="M0 -14C-34 -48 -36 -72 -17 -74C-7 -74 0 -66 0 -61C0 -66 7 -74 17 -74C36 -72 34 -48 0 -14Z" fill="#ff3b6e"/></g>`); }
      case "sword": return g(`<rect x="-6" y="-112" width="12" height="90" rx="4" fill="#dfe9ff"/><path d="M-6 -112L0 -128L6 -112Z" fill="#dfe9ff"/><rect x="-24" y="-24" width="48" height="10" rx="4" fill="#ffd93d"/><rect x="-5" y="-14" width="10" height="26" rx="4" fill="#5a3a1a"/>`, 14);
      case "torch": return g(`<rect x="-6" y="-60" width="12" height="62" rx="5" fill="#5a3a1a"/><path d="M0 ${f(-98 - Math.sin(t * 14) * 5)}Q22 -76 12 -62H-12Q-22 -76 0 ${f(-98 - Math.sin(t * 14) * 5)}Z" fill="#ff8a3d"/><path d="M0 -84Q9 -72 5 -62H-5Q-9 -72 0 -84Z" fill="#ffd93d" stroke="none"/>`);
      case "staff": return g(`<rect x="-4" y="-130" width="8" height="140" rx="4" fill="#7a4a1c"/><circle cx="0" cy="-138" r="13" fill="#7bffd4" fill-opacity="${f(0.7 + 0.25 * Math.sin(t * 4))}"/>`);
      case "gift": return g(`<rect x="-28" y="-54" width="56" height="46" rx="5" fill="#ff5d8f"/><rect x="-5" y="-54" width="10" height="46" fill="#ffd93d" stroke-width="3"/><rect x="-28" y="-36" width="56" height="9" fill="#ffd93d" stroke-width="3"/><path d="M0 -54Q-22 -80 -10 -62ZM0 -54Q22 -80 10 -62Z" fill="#ffd93d"/>`, -6);
      case "laptop": return g(`<rect x="-36" y="-14" width="72" height="10" rx="3" fill="#9aa3b5"/><rect x="-30" y="-66" width="60" height="52" rx="4" fill="#222"/><rect x="-25" y="-61" width="50" height="42" rx="2" fill="#4dfcff" fill-opacity="${f(0.6 + 0.25 * Math.sin(t * 3))}" stroke="none"/>`);
    }
    return "";
  }
  const hatColor = (c) => c.hat || (c.headgear === "crown" ? "#ffd23f" : c.headgear === "cap" ? c.suit : c.headgear === "hat" ? c.suit2 : c.headgear === "headband" ? "#ff3b5c" : c.trim);
  function hairBack(c) {
    const st = `fill="${c.hair}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"`;
    if (c.hairStyle === "long") return `<path d="M102 160C80 250 92 332 128 344L152 254L248 254L272 344C308 332 320 250 298 160Z" ${st}/>`;
    if (c.hairStyle === "ponytail") return `<path d="M288 118Q356 124 346 226Q340 272 312 292Q326 224 284 172Z" ${st}/>`;
    if (c.hairStyle === "bun") return `<circle cx="200" cy="58" r="34" ${st}/>`;
    return "";
  }
  function hairFront(c) {
    const st = `fill="${c.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"`;
    if (["short", "long", "bun", "ponytail"].includes(c.hairStyle)) return `<path d="M108 164Q108 90 200 84Q292 90 292 164Q266 118 200 122Q134 118 108 164Z" ${st}/>`;
    if (c.hairStyle === "bald") return `<path d="M150 108Q200 88 250 108" fill="none" stroke="#fff" stroke-width="6" opacity=".35" stroke-linecap="round"/>`;
    return "";
  }
  function beardSvg(c) {
    const st = `fill="${c.hair}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`, b = c.beard || "none";
    const must = `<path d="M164 214Q184 198 200 210Q216 198 236 214Q216 224 200 218Q184 224 164 214Z" ${st}/>`;
    if (b === "stubble") return `<path d="M116 190Q130 262 200 270Q270 262 284 190Q268 232 200 240Q132 232 116 190Z" fill="${c.hair}" opacity=".3"/>`;
    if (b === "mustache") return must;
    if (b === "goatee") return `<path d="M176 244Q200 236 224 244Q222 274 200 282Q178 274 176 244Z" ${st}/>` + must;
    if (b === "full") return `<path d="M108 184Q100 266 200 298Q300 266 292 184Q272 228 236 224Q200 214 164 224Q128 228 108 184Z" ${st}/>` + must;
    return "";
  }
  function faceExtras(c) {
    let s = "";
    if (c.age === "old") s += `<path d="M146 116Q200 104 254 116M140 214Q147 224 143 236M260 214Q253 224 257 236" fill="none" stroke="${INK}" stroke-width="4" opacity=".35" stroke-linecap="round"/>`;
    if (c.mark === "scar") s += `<path d="M150 136L174 210M143 160L161 154M150 184L168 178" fill="none" stroke="#c0392b" stroke-width="5" stroke-linecap="round"/>`;
    if (c.mark === "freckles") { for (const [x, y] of [[150, 204], [162, 210], [172, 202], [228, 202], [238, 210], [250, 204]]) s += `<circle cx="${x}" cy="${y}" r="3.2" fill="#a05a2c" opacity=".7"/>`; }
    if (c.accessory === "earrings") s += `<circle cx="112" cy="200" r="7" fill="#ffd93d" stroke="${INK}" stroke-width="3"/><circle cx="288" cy="200" r="7" fill="#ffd93d" stroke="${INK}" stroke-width="3"/>`;
    return s;
  }
  function headgearSvg(c) {
    const hg = c.headgear || "none", col = hatColor(c), st = `fill="${col}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"`;
    if (hg === "crown") return `<path d="M124 108L132 50L164 82L200 36L236 82L268 50L276 108Z" ${st}/><circle cx="200" cy="62" r="8" fill="#ff3b5c" stroke="${INK}" stroke-width="4"/><circle cx="140" cy="84" r="5" fill="#4dfcff"/><circle cx="260" cy="84" r="5" fill="#4dfcff"/><rect x="124" y="98" width="152" height="14" rx="6" fill="${col}" stroke="${INK}" stroke-width="6"/>`;
    if (hg === "turban") return `<path d="M102 130C98 54 156 28 200 30C244 28 302 54 298 130C262 100 138 100 102 130Z" ${st}/><path d="M118 112Q200 66 284 106M126 90Q200 52 276 86" fill="none" stroke="${INK}" stroke-width="4" opacity=".5"/><circle cx="200" cy="82" r="10" fill="${c.trim}" stroke="${INK}" stroke-width="4"/>`;
    if (hg === "cap") return `<path d="M108 132Q110 64 200 60Q290 64 292 132Z" ${st}/><path d="M200 120Q272 112 326 134Q292 150 200 136Z" fill="${c.suit2}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;
    if (hg === "hat") return `<ellipse cx="200" cy="114" rx="122" ry="18" ${st}/><path d="M138 112Q140 50 200 48Q260 50 262 112Z" ${st}/><rect x="140" y="92" width="120" height="12" fill="${c.trim}" stroke="${INK}" stroke-width="4"/>`;
    if (hg === "headband") return `<path d="M108 130Q200 98 292 130L290 148Q200 120 110 148Z" ${st}/>`;
    return "";
  }
  function robeSvg(c) {
    return `<path d="M132 330L96 488Q200 508 304 488L268 330Z" fill="${c.suit2}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M200 340V500" stroke="${c.trim}" stroke-width="6" opacity=".8"/><path d="M100 474Q200 494 300 474" fill="none" stroke="${c.trim}" stroke-width="9" stroke-linecap="round"/><ellipse cx="168" cy="502" rx="26" ry="9" fill="${c.boots}" stroke="${INK}" stroke-width="6"/><ellipse cx="232" cy="502" rx="26" ry="9" fill="${c.boots}" stroke="${INK}" stroke-width="6"/>`;
  }
  function coatSvg(c) {
    const col = c.coat || "#f4f6ff", st = `fill="${col}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"`;
    return `<path d="M128 284Q122 430 136 440H186L188 300L170 262Z" ${st}/><path d="M272 284Q278 430 264 440H214L212 300L230 262Z" ${st}/><path d="M170 262L188 300L176 318ZM230 262L212 300L224 318Z" fill="#fff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  }
  function neckExtras(c) {
    if (c.accessory === "scarf") return `<path d="M154 262Q200 296 246 262L252 284Q200 316 148 284Z" fill="${c.trim}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M226 282L240 330L222 326Z" fill="${c.trim}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
    if (c.accessory === "necklace") return `<path d="M158 268Q200 322 242 268" fill="none" stroke="#ffd93d" stroke-width="5"/><circle cx="200" cy="308" r="8" fill="#ff3b5c" stroke="${INK}" stroke-width="4"/>`;
    return "";
  }

  function blinkAmount(t, uid) {
    const p = (t + uid * 1.37) % 3.4;
    return p > 3.22 ? Math.sin(((p - 3.22) / 0.18) * Math.PI) : 0;
  }

  function human(c, t, o, e, open, bl) {
    const bob = Math.sin(t * 2.1 + o.uid) * (2 + 2.5 * (o.energy == null ? 0.7 : o.energy));
    const [tl, tr] = handTargets(o.pose, t);
    const lookX = (e.look[0] + o.look[0]) * 3.2, lookY = (e.look[1] + o.look[1]) * 3;
    const en = o.energy == null ? 0.5 : o.energy, kid = c.age === "kid", bw = ({ slim: 0.92, normal: 1, broad: 1.13 })[c.build] || 1;
    const hd = HEAD[o.emotion] || [0, 0], headT = hd[0] + (o.tilt || 0) + Math.sin(t * 0.9 + o.uid) * 1.6 * en, headY = hd[1] + (o.nod || 0), headX = Math.sin(t * 1.3 + o.uid) * 2 * en;
    const sk = kid ? 0.84 : 1;
    let s = `<g transform="translate(0 ${f(bob)}) translate(200 504) scale(${f(bw * sk)} ${f(sk)}) translate(-200 -504)">`;
    if (c.cape) s += `<path d="M138 276Q${f(92 + Math.sin(t * 2.6) * 10)} 390 ${f(98 + Math.sin(t * 2.2) * 14)} 470Q${f(200 + Math.sin(t * 2) * 8)} 440 ${f(302 + Math.sin(t * 2.2 + 1) * 14)} 470Q${f(308 + Math.sin(t * 2.6) * 10)} 390 262 276Z" fill="${c.cape}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    // legs + boots
    s += `<rect x="150" y="380" width="40" height="100" rx="18" fill="${c.suit2}" stroke="${INK}" stroke-width="8"/><rect x="210" y="380" width="40" height="100" rx="18" fill="${c.suit2}" stroke="${INK}" stroke-width="8"/>` +
      `<path d="M140 470h58v34H134Q130 484 140 470ZM202 470h58q10 14 6 34H202Z" fill="${c.boots}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    if (c.outfit === "robe") s += robeSvg(c);
    // torso
    s += `<rect x="126" y="258" width="148" height="142" rx="46" fill="${c.suit}" stroke="${INK}" stroke-width="8"/><rect x="132" y="378" width="136" height="16" rx="8" fill="${c.trim}" stroke="${INK}" stroke-width="5"/>` + emblem(c.emblem, 200, 322, c.trim);
    if (c.outfit === "coat") s += coatSvg(c);
    s += neckExtras(c);
    // arms (back arm first so the front one overlaps)
    const L = limb(144, 292, -1, tl, 64, c.suit, c.skin, 17, 24), R = limb(256, 292, 1, tr, 64, c.suit, c.skin, 17, 24);
    s += L.svg;
    // neck + head
    s += `<g transform="translate(${f(headX)} ${f(headY)}) rotate(${f(headT)} 200 262)">`;
    s += hairBack(c);
    s += `<rect x="178" y="236" width="44" height="40" rx="14" fill="${c.skin}" stroke="${INK}" stroke-width="7"/>`;
    const hood = c.hairStyle === "hood";
    if (hood) s += `<path d="M96 250C56 134 108 36 200 34C292 36 344 134 304 250L290 286Q200 330 110 286Z" fill="${c.suit}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    if (c.hairStyle === "spiky") s += `<path d="M110 150L92 84L136 112L146 52L184 98L214 40L238 96L282 60L276 112L316 100L290 160Z" fill="${c.hair}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    s += `<ellipse cx="200" cy="168" rx="90" ry="88" fill="${c.skin}" stroke="${INK}" stroke-width="8"/><circle cx="112" cy="178" r="15" fill="${c.skin}" stroke="${INK}" stroke-width="6"/><circle cx="288" cy="178" r="15" fill="${c.skin}" stroke="${INK}" stroke-width="6"/>`;
    if (c.hairStyle === "spiky") s += `<path d="M112 150Q124 98 200 92Q276 98 288 150Q252 112 200 118Q148 112 112 150Z" fill="${c.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;
    if (c.hairStyle === "curly") { let b = ""; for (let k = 0; k < 9; k++) { const a = Math.PI * (1.08 + k * 0.105); b += `<circle cx="${f(200 + Math.cos(a) * 88)}" cy="${f(166 + Math.sin(a) * 88)}" r="${k % 2 ? 24 : 28}" fill="${c.hair}" stroke="${INK}" stroke-width="6"/>`; } s = s.replace(/<ellipse cx="200" cy="168" rx="90" ry="88"[^>]*\/>/, (m) => b + m); s += `<path d="M118 138Q200 74 282 138Q250 104 200 102Q150 104 118 138Z" fill="${c.hair}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`; }
    if (!(c.headgear === "turban" || c.headgear === "cap" || c.headgear === "hat")) s += hairFront(c);
    if (hood) s += `<path d="M104 168C98 78 150 56 200 54C250 56 302 78 296 168C268 120 132 120 104 168Z" fill="${c.suit}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M122 70L98 8L160 50M278 70L302 8L240 50" fill="${c.suit}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    // eyes
    const lid = clamp(e.lid + bl * (1 - e.lid), 0, 1);
    for (const sd of [-1, 1]) {
      const ex = 200 + sd * 40, ey = 172, ry = 25 * e.eye, rx = 21;
      const id = `c${o.uid}${sd > 0 ? "r" : "l"}`;
      s += `<clipPath id="${id}"><ellipse cx="${ex}" cy="${ey}" rx="${rx}" ry="${f(ry)}"/></clipPath>`;
      if (c.eyes === "glow") s += `<ellipse cx="${ex}" cy="${ey}" rx="${rx + 6}" ry="${f(ry + 6)}" fill="${c.trim}" opacity=".35"/><ellipse cx="${ex}" cy="${ey}" rx="${rx}" ry="${f(ry)}" fill="#fff6f8" stroke="${INK}" stroke-width="6"/>`;
      else s += `<ellipse cx="${ex}" cy="${ey}" rx="${rx}" ry="${f(ry)}" fill="#fff" stroke="${INK}" stroke-width="6"/>`;
      s += `<g clip-path="url(#${id})"><circle cx="${f(ex + lookX)}" cy="${f(ey + lookY)}" r="${f(11 * e.pupil)}" fill="${c.eyes === "glow" ? c.trim : INK}"/><circle cx="${f(ex + lookX + 4)}" cy="${f(ey + lookY - 4)}" r="3.4" fill="#fff"/>` +
        `<rect x="${ex - rx - 2}" y="${f(ey - ry - 2)}" width="${rx * 2 + 4}" height="${f((ry * 2 + 4) * lid)}" fill="${c.skin}"/></g>` +
        `<ellipse cx="${ex}" cy="${ey}" rx="${rx}" ry="${f(ry)}" fill="none" stroke="${INK}" stroke-width="6"/>`;
      const by = 130 + e.brow + (sd > 0 ? e.asym * 0.35 : 0) - 2;
      const inner = [200 + sd * 14, by + e.tilt * 0.55], outer = [200 + sd * 64, by - e.tilt * 0.35];
      s += `<path d="M${f(outer[0])} ${f(outer[1])}L${f(inner[0])} ${f(inner[1])}" stroke="${c.brow}" stroke-width="11" stroke-linecap="round"/>`;
      if (e.blush) s += `<ellipse cx="${200 + sd * 62}" cy="206" rx="18" ry="10" fill="#ff5d8f" opacity="${f(e.blush * 0.55)}"/>`;
    }
    if (c.mask) s += `<path d="M104 150Q200 118 296 150L290 190Q244 174 200 192Q156 174 110 190Z" fill="${c.mask}" opacity=".0"/>`;
    if (c.glasses) s += `<g fill="none" stroke="${INK}" stroke-width="7"><circle cx="160" cy="172" r="34" fill="#9fe8ff" fill-opacity=".2"/><circle cx="240" cy="172" r="34" fill="#9fe8ff" fill-opacity=".2"/><path d="M194 170h12M126 166L108 158M274 166L292 158"/></g>`;
    s += faceExtras(c) + beardSvg(c);
    s += `<path d="M196 190Q202 204 210 200" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" opacity=".6"/>` + mouth(200, 226, 26 + Math.max(0, e.corner) * 0.6, e, open, "#5a1230");
    if (c.mask) s += `<path d="M112 160Q200 134 288 160L282 150Q200 126 118 150Z" fill="${c.mask}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
    s += headgearSvg(c) + "</g>";
    s += R.svg;
    s += heldAt(o.prop || c.prop, R.h, t);
    if (false && c.prop === "magnifier") s += `<g transform="translate(${f(R.h[0])} ${f(R.h[1])}) rotate(-35)"><rect x="-5" y="-6" width="10" height="46" rx="5" fill="#5a3a1a" stroke="${INK}" stroke-width="5"/><circle cx="0" cy="-30" r="26" fill="#bff3ff" fill-opacity=".55" stroke="${INK}" stroke-width="8"/></g>`;
    return s + "</g>";
  }

  function robot(c, t, o, e, open, bl) {
    const bob = Math.sin(t * 2.1 + o.uid) * 3, dy = 96;
    const [tl, tr] = handTargets(o.pose, t);
    const lookX = (e.look[0] + o.look[0]) * 3, lookY = (e.look[1] + o.look[1]) * 2;
    const lid = clamp(e.lid + bl * (1 - e.lid), 0, 1), eh = 24 * e.eye;
    let s = `<g transform="translate(0 ${f(bob)})"><ellipse cx="200" cy="500" rx="110" ry="12" fill="#000" opacity=".22"/><g transform="translate(0 ${dy})">`;
    const Ls = limb(112, 300, -1, tl.map((v) => v * 0.85), 44, "#00d9c0", "#ffd93d", 16, 28), Rs = limb(288, 300, 1, tr.map((v) => v * 0.85), 44, "#00d9c0", "#ffd93d", 16, 28);
    s += `<g stroke="${INK}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"><path d="M200 62V28" fill="none"/><circle cx="200" cy="${f(26 + Math.sin(t * 5) * 2)}" r="17" fill="${e === EMO.angry ? "#ff4d6d" : "#ffd93d"}"/>` +
      `<rect x="144" y="368" width="36" height="34" rx="14" fill="#00d9c0"/><rect x="220" y="368" width="36" height="34" rx="14" fill="#00d9c0"/><rect x="118" y="270" width="164" height="112" rx="46" fill="#7b5cff"/><circle cx="200" cy="322" r="25" fill="#ffd93d"/></g>`;
    s += Ls.svg + Rs.svg + heldAt(o.prop, Rs.h, t);
    s += `<g stroke="${INK}" stroke-width="10" stroke-linejoin="round"><rect x="62" y="60" width="276" height="212" rx="86" fill="#f7f4ff"/><rect x="40" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/><rect x="320" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/><rect x="94" y="102" width="212" height="134" rx="56" fill="#1d1147"/></g>`;
    for (const sd of [-1, 1]) {
      const ex = 200 + sd * 48, ey = 152, id = `r${o.uid}${sd > 0 ? "r" : "l"}`;
      s += `<clipPath id="${id}"><ellipse cx="${ex}" cy="${ey}" rx="19" ry="${f(eh)}"/></clipPath><g clip-path="url(#${id})"><ellipse cx="${ex}" cy="${ey}" rx="19" ry="${f(eh)}" fill="#4dfcff"/><circle cx="${f(ex + lookX)}" cy="${f(ey + lookY)}" r="${f(8 * e.pupil)}" fill="${INK}"/><rect x="${ex - 22}" y="${f(ey - eh - 2)}" width="44" height="${f((eh * 2 + 4) * lid)}" fill="#1d1147"/></g>`;
      const by = 118 + e.brow * 0.8;
      s += `<path d="M${f(200 + sd * 66)} ${f(by - e.tilt * 0.35)}L${f(200 + sd * 30)} ${f(by + e.tilt * 0.55 + (sd > 0 ? e.asym * 0.3 : 0))}" stroke="#4dfcff" stroke-width="7" stroke-linecap="round"/>`;
      if (e.blush) s += `<circle cx="${200 + sd * 76}" cy="196" r="9" fill="#ff5d8f" opacity="${f(e.blush * 0.7)}"/>`;
    }
    const w = (26 + Math.max(0, e.corner) * 0.5) * shapeW();
    if (open < 0.1) s += `<path d="M${f(200 - w)} ${f(205 - e.corner * 0.5)}Q200 ${f(205 + e.corner * 1.1 + 3)} ${f(200 + w)} ${f(205 - e.corner * 0.5)}" fill="none" stroke="#4dfcff" stroke-width="8" stroke-linecap="round"/>`;
    else s += `<rect x="${f(200 - w)}" y="196" width="${f(w * 2)}" height="${f(10 + open * 26)}" rx="${f(5 + open * 10)}" fill="#4dfcff"/>`;
    return s + "</g></g>";
  }

  // uid: unique per character on one page (clip-path ids); look: extra pupil offset
  // custom: the saved drawing style of a library character (engine/characters.py): colours, hair, emblem... laid over a human body
  function drawCharacter(id, t, opts) {
    const o = Object.assign({ mouth: 0, emotion: "neutral", pose: "idle", uid: 0, look: [0, 0] }, opts || {});
    SHAPE = clamp(Number(o.shape) || 0, -1, 1);
    let c = CHARACTERS[id] || CHARACTERS.vee;
    if (o.custom && typeof o.custom === "object") c = Object.assign({}, CHARACTERS.spark, o.custom, { kind: "human" });
    const e = EMO[o.emotion] || EMO.neutral;
    const open = clamp(e.base + o.mouth * (1 - e.base * 0.4), 0, 1);
    const body = c.kind === "robot" ? robot(c, t, o, e, open, blinkAmount(t, o.uid)) : human(c, t, o, e, open, blinkAmount(t, o.uid));
    return `<svg viewBox="0 0 400 520" width="100%" height="100%" overflow="visible">${body}</svg>`;
  }

  window.CHARACTERS = CHARACTERS;
  window.CHARACTER_EMOTIONS = EMOTIONS;
  window.CHARACTER_POSES = POSES;
  window.CHARACTER_PROPS = PROPS;
  window.CHARACTER_LOOK = LOOK;
  window.drawCharacter = drawCharacter;
})();
