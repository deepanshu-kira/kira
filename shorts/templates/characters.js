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
  const POSES = ["idle", "wave", "point_up", "cheer", "think", "present", "fists", "shrug"];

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
    if (open < 0.08) return `<path d="M${f(cx - w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + c * 1.1 + 2)} ${f(cx + w)} ${f(cy - c * 0.45)}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
    const depth = 6 + open * 34;
    return `<path d="M${f(cx - w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + c * 0.5)} ${f(cx + w)} ${f(cy - c * 0.45)}Q${f(cx)} ${f(cy + depth * 1.9)} ${f(cx - w)} ${f(cy - c * 0.45)}Z" fill="${color}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>` +
      (open > 0.3 ? `<ellipse cx="${f(cx)}" cy="${f(cy + depth * 0.72)}" rx="${f(w * 0.5)}" ry="${f(depth * 0.22)}" fill="#ff7a93"/>` : "");
  }

  function blinkAmount(t, uid) {
    const p = (t + uid * 1.37) % 3.4;
    return p > 3.22 ? Math.sin(((p - 3.22) / 0.18) * Math.PI) : 0;
  }

  function human(c, t, o, e, open, bl) {
    const bob = Math.sin(t * 2.1 + o.uid) * 3;
    const [tl, tr] = handTargets(o.pose, t);
    const lookX = (e.look[0] + o.look[0]) * 3.2, lookY = (e.look[1] + o.look[1]) * 3;
    let s = `<g transform="translate(0 ${f(bob)})">`;
    if (c.cape) s += `<path d="M138 276Q${f(92 + Math.sin(t * 2.6) * 10)} 390 ${f(98 + Math.sin(t * 2.2) * 14)} 470Q${f(200 + Math.sin(t * 2) * 8)} 440 ${f(302 + Math.sin(t * 2.2 + 1) * 14)} 470Q${f(308 + Math.sin(t * 2.6) * 10)} 390 262 276Z" fill="${c.cape}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    // legs + boots
    s += `<rect x="150" y="380" width="40" height="100" rx="18" fill="${c.suit2}" stroke="${INK}" stroke-width="8"/><rect x="210" y="380" width="40" height="100" rx="18" fill="${c.suit2}" stroke="${INK}" stroke-width="8"/>` +
      `<path d="M140 470h58v34H134Q130 484 140 470ZM202 470h58q10 14 6 34H202Z" fill="${c.boots}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    // torso
    s += `<rect x="126" y="258" width="148" height="142" rx="46" fill="${c.suit}" stroke="${INK}" stroke-width="8"/><rect x="132" y="378" width="136" height="16" rx="8" fill="${c.trim}" stroke="${INK}" stroke-width="5"/>` + emblem(c.emblem, 200, 322, c.trim);
    // arms (back arm first so the front one overlaps)
    const L = limb(144, 292, -1, tl, 64, c.suit, c.skin, 17, 24), R = limb(256, 292, 1, tr, 64, c.suit, c.skin, 17, 24);
    s += L.svg;
    // neck + head
    s += `<rect x="178" y="236" width="44" height="40" rx="14" fill="${c.skin}" stroke="${INK}" stroke-width="7"/>`;
    const hood = c.hairStyle === "hood";
    if (hood) s += `<path d="M96 250C56 134 108 36 200 34C292 36 344 134 304 250L290 286Q200 330 110 286Z" fill="${c.suit}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    if (c.hairStyle === "spiky") s += `<path d="M110 150L92 84L136 112L146 52L184 98L214 40L238 96L282 60L276 112L316 100L290 160Z" fill="${c.hair}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
    s += `<ellipse cx="200" cy="168" rx="90" ry="88" fill="${c.skin}" stroke="${INK}" stroke-width="8"/><circle cx="112" cy="178" r="15" fill="${c.skin}" stroke="${INK}" stroke-width="6"/><circle cx="288" cy="178" r="15" fill="${c.skin}" stroke="${INK}" stroke-width="6"/>`;
    if (c.hairStyle === "spiky") s += `<path d="M112 150Q124 98 200 92Q276 98 288 150Q252 112 200 118Q148 112 112 150Z" fill="${c.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;
    if (c.hairStyle === "curly") { let b = ""; for (let k = 0; k < 9; k++) { const a = Math.PI * (1.08 + k * 0.105); b += `<circle cx="${f(200 + Math.cos(a) * 88)}" cy="${f(166 + Math.sin(a) * 88)}" r="${k % 2 ? 24 : 28}" fill="${c.hair}" stroke="${INK}" stroke-width="6"/>`; } s = s.replace(/<ellipse cx="200" cy="168" rx="90" ry="88"[^>]*\/>/, (m) => b + m); s += `<path d="M118 138Q200 74 282 138Q250 104 200 102Q150 104 118 138Z" fill="${c.hair}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`; }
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
    s += `<path d="M196 190Q202 204 210 200" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" opacity=".6"/>` + mouth(200, 226, 26 + Math.max(0, e.corner) * 0.6, e, open, "#5a1230");
    if (c.mask) s += `<path d="M112 160Q200 134 288 160L282 150Q200 126 118 150Z" fill="${c.mask}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
    s += R.svg;
    if (c.prop === "magnifier") s += `<g transform="translate(${f(R.h[0])} ${f(R.h[1])}) rotate(-35)"><rect x="-5" y="-6" width="10" height="46" rx="5" fill="#5a3a1a" stroke="${INK}" stroke-width="5"/><circle cx="0" cy="-30" r="26" fill="#bff3ff" fill-opacity=".55" stroke="${INK}" stroke-width="8"/></g>`;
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
    s += Ls.svg + Rs.svg;
    s += `<g stroke="${INK}" stroke-width="10" stroke-linejoin="round"><rect x="62" y="60" width="276" height="212" rx="86" fill="#f7f4ff"/><rect x="40" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/><rect x="320" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/><rect x="94" y="102" width="212" height="134" rx="56" fill="#1d1147"/></g>`;
    for (const sd of [-1, 1]) {
      const ex = 200 + sd * 48, ey = 152, id = `r${o.uid}${sd > 0 ? "r" : "l"}`;
      s += `<clipPath id="${id}"><ellipse cx="${ex}" cy="${ey}" rx="19" ry="${f(eh)}"/></clipPath><g clip-path="url(#${id})"><ellipse cx="${ex}" cy="${ey}" rx="19" ry="${f(eh)}" fill="#4dfcff"/><circle cx="${f(ex + lookX)}" cy="${f(ey + lookY)}" r="${f(8 * e.pupil)}" fill="${INK}"/><rect x="${ex - 22}" y="${f(ey - eh - 2)}" width="44" height="${f((eh * 2 + 4) * lid)}" fill="#1d1147"/></g>`;
      const by = 118 + e.brow * 0.8;
      s += `<path d="M${f(200 + sd * 66)} ${f(by - e.tilt * 0.35)}L${f(200 + sd * 30)} ${f(by + e.tilt * 0.55 + (sd > 0 ? e.asym * 0.3 : 0))}" stroke="#4dfcff" stroke-width="7" stroke-linecap="round"/>`;
      if (e.blush) s += `<circle cx="${200 + sd * 76}" cy="196" r="9" fill="#ff5d8f" opacity="${f(e.blush * 0.7)}"/>`;
    }
    const w = 26 + Math.max(0, e.corner) * 0.5;
    if (open < 0.1) s += `<path d="M${f(200 - w)} ${f(205 - e.corner * 0.5)}Q200 ${f(205 + e.corner * 1.1 + 3)} ${f(200 + w)} ${f(205 - e.corner * 0.5)}" fill="none" stroke="#4dfcff" stroke-width="8" stroke-linecap="round"/>`;
    else s += `<rect x="${f(200 - w)}" y="196" width="${f(w * 2)}" height="${f(10 + open * 26)}" rx="${f(5 + open * 10)}" fill="#4dfcff"/>`;
    return s + "</g></g>";
  }

  // uid: unique per character on one page (clip-path ids); look: extra pupil offset
  // custom: the saved drawing style of a library character (engine/characters.py): colours, hair, emblem... laid over a human body
  function drawCharacter(id, t, opts) {
    const o = Object.assign({ mouth: 0, emotion: "neutral", pose: "idle", uid: 0, look: [0, 0] }, opts || {});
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
  window.drawCharacter = drawCharacter;
})();
