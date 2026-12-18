// Animated themed backdrops drawn in code: the background of a scene when no picture exists, and a living layer under pictures.
//   BACKDROPS.draw(theme, t) -> SVG inner markup for a 1080x1920 canvas.   BACKDROPS.meta[theme].accent -> UI accent colour
// Keep the theme names in sync with engine/cast.py (tests/test_cast.py checks it).
(function () {
  const W = 1080, H = 1920;
  const R = (i, s) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
  const f = (n) => (Math.round(n * 10) / 10).toString();
  const lin = (id, stops, x2, y2) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2 || 0}" y2="${y2 == null ? 1 : y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ""}/>`).join("")}</linearGradient>`;
  const rad = (id, stops) => `<radialGradient id="${id}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a == null ? 1 : a}"/>`).join("")}</radialGradient>`;

  const meta = {
    city:   { accent: "#ffd93d", label: "City" },   space: { accent: "#7dffea", label: "Space" },
    storm:  { accent: "#ffd93d", label: "Storm" },  stage: { accent: "#ffd93d", label: "Stage" },
    tech:   { accent: "#7dffea", label: "Tech" },   lab:   { accent: "#ffe66d", label: "Lab" },
    vault:  { accent: "#ff9f6b", label: "Vault" },  nature: { accent: "#fff3a3", label: "Nature" },
  };

  function skyline(seed, base, minH, maxH, color, t, speed, lights) {
    let out = "", x = -((t * speed) % 260) - 60, i = 0;
    while (x < W + 60) {
      const w = 90 + R(i + seed, 1) * 120, h = minH + R(i + seed, 2) * (maxH - minH);
      out += `<rect x="${f(x)}" y="${f(base - h)}" width="${f(w)}" height="${f(h + 600)}" fill="${color}"/>`;
      if (R(i + seed, 3) > 0.55) out += `<rect x="${f(x + w * 0.45)}" y="${f(base - h - 60)}" width="10" height="60" fill="${color}"/>`;
      if (lights) for (let k = 0; k < 9; k++) {
        const wx = x + 14 + R(i * 9 + k, 4) * (w - 34), wy = base - h + 24 + R(i * 9 + k, 5) * Math.max(20, h - 60);
        if (Math.sin(t * (0.6 + R(i + k, 6)) + k * 3 + i) > -0.4) out += `<rect x="${f(wx)}" y="${f(wy)}" width="12" height="16" fill="#ffe9a0" opacity="${f(0.45 + 0.4 * R(i + k, 7))}"/>`;
      }
      x += w + 6 + R(i + seed, 8) * 14; i++;
    }
    return out;
  }
  const stars = (n, t, maxY) => Array.from({ length: n }, (_, k) => `<circle cx="${f(R(k, 1) * W)}" cy="${f(R(k, 2) * maxY)}" r="${f(1.2 + R(k, 3) * 2)}" fill="#fff" opacity="${f(0.3 + 0.6 * Math.abs(Math.sin(t * (0.8 + R(k, 4) * 1.6) + k)))}"/>`).join("");
  const hills = (seed, base, amp, color, t, speed, freq) => { let d = `M0 ${H}L0 ${f(base)}`; for (let x = 0; x <= W; x += 24) d += `L${x} ${f(base + Math.sin((x + t * speed) * freq + seed) * amp + Math.sin((x + t * speed) * freq * 2.3 + seed * 2) * amp * 0.35)}`; return `<path d="${d}L${W} ${H}Z" fill="${color}"/>`; };

  const THEMES = {
    city(t) {
      let clouds = "";
      for (let k = 0; k < 5; k++) clouds += `<ellipse cx="${f(((R(k, 1) * 1500 + t * (8 + k * 3)) % 1500) - 200)}" cy="${f(300 + R(k, 2) * 700)}" rx="${f(260 + R(k, 3) * 160)}" ry="${f(40 + R(k, 4) * 30)}" fill="#ffb0c8" opacity=".09"/>`;
      const sweep = Math.sin(t * 0.7) * 26;
      return `<defs>${lin("c1", [[0, "#080426"], [0.5, "#3b1a78"], [0.85, "#ff6f91"], [1, "#ffc371"]])}${rad("cm", [[0, "#fff7d1", 0.95], [0.3, "#fff7d1", 0.25], [1, "#fff7d1", 0]])}</defs><rect width="${W}" height="${H}" fill="url(#c1)"/>` +
        stars(50, t, 700) + `<circle cx="820" cy="430" r="340" fill="url(#cm)"/><circle cx="820" cy="430" r="96" fill="#fff7d1"/>` + clouds +
        `<g opacity=".14" fill="#fff" transform="translate(300 1500) rotate(${f(sweep - 18)})"><path d="M0 0L-90 -1500H90Z"/></g>` +
        skyline(1, 1480, 160, 380, "#2a1458", t, 6, false) + skyline(7, 1640, 200, 520, "#160a35", t, 14, true) + skyline(13, 1860, 240, 620, "#0a0520", t, 26, true);
    },
    space(t) {
      let ring = "";
      for (let k = 0; k < 3; k++) ring += `<ellipse cx="760" cy="520" rx="${300 + k * 36}" ry="${70 + k * 8}" fill="none" stroke="#ffd9a0" stroke-width="${14 - k * 4}" opacity="${0.5 - k * 0.12}" transform="rotate(-18 760 520)"/>`;
      const sh = (k) => { const p = ((t * 0.35 + k * 0.37) % 1.6); return p < 0.5 ? `<path d="M${f(R(k, 9) * 900 + 200 - p * 900)} ${f(200 + k * 330 + p * 600)}l180 -120" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="${f(1 - p * 2)}"/>` : ""; };
      return `<defs>${lin("s1", [[0, "#02010f"], [1, "#1a0b4a"]])}${rad("n1", [[0, "#7b3bff", 0.55], [1, "#7b3bff", 0]])}${rad("n2", [[0, "#00e0d0", 0.4], [1, "#00e0d0", 0]])}${rad("pl", [[0, "#ffb86b"], [0.7, "#c8501c"], [1, "#4a1608"]])}</defs>` +
        `<rect width="${W}" height="${H}" fill="url(#s1)"/><circle cx="260" cy="1300" r="620" fill="url(#n1)"/><circle cx="880" cy="1500" r="560" fill="url(#n2)"/>` + stars(120, t, H) +
        `<g transform="translate(0 ${f(Math.sin(t * 0.5) * 14)})"><circle cx="760" cy="520" r="200" fill="url(#pl)"/>${ring}</g>` + [0, 1, 2, 3].map(sh).join("") +
        `<circle cx="180" cy="${f(1380 + Math.sin(t * 0.8) * 20)}" r="70" fill="#8fd1ff" opacity=".85"/><circle cx="160" cy="${f(1360 + Math.sin(t * 0.8) * 20)}" r="28" fill="#fff" opacity=".35"/>`;
    },
    storm(t) {
      let rain = "", cl = "";
      for (let k = 0; k < 90; k++) { const x = (R(k, 1) * 1400 + t * 160) % 1400 - 160, y = (R(k, 2) * 2200 + t * (1500 + R(k, 3) * 600)) % 2200 - 150; rain += `<path d="M${f(x)} ${f(y)}l-26 80" stroke="#bcd6ff" stroke-width="3" opacity="${f(0.2 + R(k, 4) * 0.3)}"/>`; }
      for (let k = 0; k < 7; k++) cl += `<ellipse cx="${f(((R(k, 5) * 1500 + t * (14 + k * 4)) % 1500) - 200)}" cy="${f(120 + R(k, 6) * 650)}" rx="${f(300 + R(k, 7) * 200)}" ry="${f(80 + R(k, 8) * 60)}" fill="#1b2142" opacity=".8"/>`;
      const ph = (t * 0.45) % 3, flash = ph < 0.35 ? Math.abs(Math.sin(ph * 18)) * 0.5 : 0;
      const bolt = flash > 0.05 ? `<path d="M${f(380 + (Math.floor(t / 3) % 3) * 160)} 260l-70 330h90l-110 420 250 -520h-110l90 -230z" fill="#fff9c4" stroke="#ffd93d" stroke-width="6" opacity="${f(Math.min(1, flash * 2))}"/>` : "";
      return `<defs>${lin("st", [[0, "#080b1f"], [1, "#2b3a6b"]])}</defs><rect width="${W}" height="${H}" fill="url(#st)"/>${cl}${bolt}` + skyline(21, 1700, 200, 520, "#0a0d1e", t, 10, true) + rain + `<rect width="${W}" height="${H}" fill="#fff" opacity="${f(flash * 0.35)}"/>`;
    },
    stage(t) {
      let beams = "", glit = "";
      for (let k = 0; k < 5; k++) { const a = Math.sin(t * (0.6 + k * 0.13) + k * 1.7) * 28 + (k - 2) * 12, c = ["#ff4d9a", "#7dffea", "#ffd93d", "#9d7bff", "#ff9f6b"][k]; beams += `<g transform="translate(${180 + k * 180} -20) rotate(${f(a)})" opacity=".28" fill="${c}"><path d="M0 0L-120 1700H120Z"/></g>`; }
      for (let k = 0; k < 50; k++) glit += `<circle cx="${f(R(k, 1) * W)}" cy="${f((R(k, 2) * 2100 + t * (60 + R(k, 3) * 90)) % 2100 - 100)}" r="${f(3 + R(k, 4) * 6)}" fill="${["#ffd93d", "#fff", "#ff4d9a", "#7dffea"][k % 4]}" opacity="${f(0.3 + 0.5 * Math.abs(Math.sin(t * 3 + k)))}"/>`;
      return `<defs>${lin("sg", [[0, "#12062e"], [1, "#3d1470"]])}${rad("fl", [[0, "#ffd9ff", 0.7], [1, "#ffd9ff", 0]])}</defs><rect width="${W}" height="${H}" fill="url(#sg)"/>${beams}` +
        `<ellipse cx="540" cy="1640" rx="620" ry="150" fill="url(#fl)"/><rect y="1620" width="${W}" height="300" fill="#1c0b40" opacity=".9"/>` + Array.from({ length: 12 }, (_, k) => `<circle cx="${60 + k * 90}" cy="1636" r="9" fill="${k % 2 ? "#ffd93d" : "#ff4d9a"}" opacity="${f(0.5 + 0.5 * Math.sin(t * 6 + k))}"/>`).join("") + glit;
    },
    tech(t) {
      let grid = "", cols = "", net = "";
      for (let k = 0; k < 14; k++) grid += `<path d="M540 900L${f(-1500 + k * 300)} ${H}" stroke="#2cf0ff" stroke-width="2" opacity=".35"/>`;
      for (let k = 0; k < 10; k++) { const y = 900 + Math.pow(((k + (t * 0.5) % 1) / 10), 2.2) * 1020; grid += `<path d="M0 ${f(y)}H${W}" stroke="#2cf0ff" stroke-width="2" opacity=".35"/>`; }
      for (let k = 0; k < 18; k++) { const x = 20 + k * 60, y = ((R(k, 1) * 2000 + t * (80 + R(k, 2) * 140)) % 2000) - 300; cols += `<g fill="#2cf0ff" opacity="${f(0.1 + R(k, 3) * 0.25)}">${Array.from({ length: 7 }, (_, j) => `<rect x="${x}" y="${f(y + j * 34)}" width="${f(10 + R(k * 7 + j, 4) * 30)}" height="10" rx="3"/>`).join("")}</g>`; }
      const pts = Array.from({ length: 9 }, (_, k) => [120 + R(k, 5) * 840 + Math.sin(t * 0.6 + k) * 24, 160 + R(k, 6) * 700 + Math.cos(t * 0.5 + k * 2) * 24]);
      pts.forEach((p, k) => { const q = pts[(k + 1) % pts.length]; net += `<path d="M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}" stroke="#7dffea" stroke-width="2" opacity=".45"/>`; });
      net += pts.map((p, k) => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(8 + 3 * Math.sin(t * 3 + k))}" fill="#7dffea"/>`).join("");
      return `<defs>${lin("tg", [[0, "#030a24"], [1, "#0b2a5e"]])}</defs><rect width="${W}" height="${H}" fill="url(#tg)"/>${cols}${grid}${net}<rect y="${f((t * 300) % 2000 - 80)}" width="${W}" height="80" fill="#2cf0ff" opacity=".05"/>`;
    },
    lab(t) {
      let bub = "", tiles = "";
      for (let k = 0; k < 40; k++) bub += `<circle cx="${f(R(k, 1) * W + Math.sin(t * 1.3 + k) * 20)}" cy="${f(2000 - ((R(k, 2) * 2000 + t * (50 + R(k, 3) * 90)) % 2100))}" r="${f(6 + R(k, 4) * 22)}" fill="none" stroke="#c8fff0" stroke-width="3" opacity="${f(0.25 + R(k, 5) * 0.3)}"/>`;
      for (let x = 0; x < W; x += 120) tiles += `<path d="M${x} 0V${H}" stroke="#fff" opacity=".05" stroke-width="3"/>`;
      for (let y = 0; y < H; y += 120) tiles += `<path d="M0 ${y}H${W}" stroke="#fff" opacity=".05" stroke-width="3"/>`;
      const flask = (x, y, c, k) => `<g transform="translate(${x} ${y})"><path d="M-30 -150h60v90l80 150q16 40-30 40h-160q-46 0-30-40l80-150z" fill="#e8fffa" fill-opacity=".14" stroke="#c8fff0" stroke-width="6" stroke-linejoin="round"/><path d="M-70 60q70 -${f(18 + Math.sin(t * 2 + k) * 6)} 140 0l24 46q16 30-26 30h-136q-42 0-26-30z" fill="${c}" opacity=".75"/></g>`;
      return `<defs>${lin("lg", [[0, "#042a2e"], [1, "#0b5a52"]])}</defs><rect width="${W}" height="${H}" fill="url(#lg)"/>${tiles}<rect y="1500" width="${W}" height="420" fill="#03201f"/><rect y="1494" width="${W}" height="14" fill="#7dffea" opacity=".5"/>` +
        flask(200, 1420, "#ff4d9a", 1) + flask(540, 1440, "#ffe66d", 2) + flask(860, 1410, "#9d7bff", 3) + bub + `<rect y="${f((t * 220) % 2100 - 100)}" width="${W}" height="6" fill="#7dffea" opacity=".18"/>`;
    },
    vault(t) {
      let bolts = "", lasers = "";
      for (let k = 0; k < 12; k++) { const a = k * 30 + t * 8; bolts += `<circle cx="${f(540 + Math.cos(a * Math.PI / 180) * 300)}" cy="${f(760 + Math.sin(a * Math.PI / 180) * 300)}" r="20" fill="#7a3a22" stroke="#140b33" stroke-width="6"/>`; }
      for (let k = 0; k < 5; k++) lasers += `<path d="M0 ${f(1250 + k * 110 + Math.sin(t * 1.5 + k) * 40)}H${W}" stroke="#ff2d55" stroke-width="5" opacity="${f(0.35 + 0.35 * Math.abs(Math.sin(t * 3 + k)))}"/>`;
      return `<defs>${lin("vg", [[0, "#1a0608"], [1, "#4a1a0e"]])}${rad("vl", [[0, "#ffb070", 0.5], [1, "#ffb070", 0]])}</defs><rect width="${W}" height="${H}" fill="url(#vg)"/><circle cx="540" cy="760" r="620" fill="url(#vl)"/>` +
        `<circle cx="540" cy="760" r="420" fill="#5b2c1a" stroke="#140b33" stroke-width="12"/><circle cx="540" cy="760" r="340" fill="#7a3a22" stroke="#140b33" stroke-width="8"/>${bolts}` +
        `<g transform="rotate(${f(t * 22)} 540 760)"><circle cx="540" cy="760" r="120" fill="#3a1a10" stroke="#ffb070" stroke-width="10"/>${[0, 90, 180, 270].map((a) => `<rect x="526" y="520" width="28" height="140" rx="12" fill="#ffb070" transform="rotate(${a} 540 760)"/>`).join("")}</g>` + lasers +
        Array.from({ length: 24 }, (_, k) => `<circle cx="${f(R(k, 1) * W)}" cy="${f(1900 - ((R(k, 2) * 2000 + t * 60) % 2000))}" r="${f(2 + R(k, 3) * 4)}" fill="#ffb070" opacity=".5"/>`).join("");
    },
    nature(t) {
      let clouds = "", birds = "";
      for (let k = 0; k < 5; k++) clouds += `<g opacity=".85" transform="translate(${f(((R(k, 1) * 1500 + t * (10 + k * 4)) % 1500) - 250)} ${f(200 + R(k, 2) * 600)})"><ellipse rx="${f(130 + R(k, 3) * 60)}" ry="36" fill="#fff"/><ellipse cx="-60" cy="-24" rx="70" ry="38" fill="#fff"/><ellipse cx="50" cy="-30" rx="80" ry="42" fill="#fff"/></g>`;
      for (let k = 0; k < 4; k++) { const x = ((R(k, 4) * 1300 + t * 70) % 1400) - 150, y = 320 + k * 130 + Math.sin(t * 2 + k) * 24, w = Math.sin(t * 9 + k) * 12; birds += `<path d="M${f(x - 30)} ${f(y + w)}Q${f(x - 15)} ${f(y - 12)} ${f(x)} ${f(y)}Q${f(x + 15)} ${f(y - 12)} ${f(x + 30)} ${f(y + w)}" fill="none" stroke="#2a3a5a" stroke-width="5" stroke-linecap="round"/>`; }
      let grass = ""; for (let k = 0; k < 40; k++) { const x = k * 28 + 8, s = Math.sin(t * 2 + k) * 10; grass += `<path d="M${x} 1920q${f(s)} -60 ${f(s * 2)} -110" stroke="#2f8a3a" stroke-width="8" stroke-linecap="round" fill="none"/>`; }
      return `<defs>${lin("ng", [[0, "#4aa8ff"], [0.65, "#bfe8ff"], [1, "#fff1c9"]])}${rad("ns", [[0, "#fff6a8", 0.9], [1, "#fff6a8", 0]])}</defs><rect width="${W}" height="${H}" fill="url(#ng)"/><circle cx="800" cy="360" r="300" fill="url(#ns)"/><circle cx="800" cy="360" r="90" fill="#fff6a8"/>` + clouds + birds +
        hills(1, 1260, 70, "#5fb85a", t, 14, 0.006) + hills(3, 1440, 60, "#3f9a48", t, 26, 0.008) + hills(5, 1640, 50, "#2c7a3a", t, 44, 0.01) + grass;
    },
  };

  window.BACKDROPS = {
    names: Object.keys(THEMES), meta,
    draw: (theme, t) => (THEMES[theme] || THEMES.city)(t),
  };
})();
