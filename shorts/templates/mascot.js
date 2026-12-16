// "Vee": original robot host drawn in SVG. mouth 0..1, t seconds.
function mascotSVG(t, mouth, mood) {
  const blink = (t % 3.2) > 3.05 ? 0.12 : 1;
  const arm = mood === "wave" ? Math.sin(t * 8) * 18 - 55 : mood === "wow" ? -110 : Math.sin(t * 2) * 6;
  const brow = mood === "wow" ? 106 : 122;
  return `<svg viewBox="0 0 400 420" width="100%" height="100%"><ellipse cx="200" cy="404" rx="110" ry="14" fill="#000" opacity=".3"/>
  <g stroke="#140b33" stroke-width="10" stroke-linejoin="round" stroke-linecap="round">
    <path d="M200 62V28" fill="none"/><circle cx="200" cy="26" r="17" fill="#ffd93d"/>
    <rect x="118" y="270" width="164" height="112" rx="46" fill="#7b5cff"/><circle cx="200" cy="322" r="25" fill="#ffd93d"/>
    <g transform="rotate(${mood === "talk" ? 25 + mouth * 35 + Math.sin(t * 5) * 20 : mood === "wow" ? 110 : 8} 101 296)"><rect x="86" y="284" width="30" height="78" rx="15" fill="#00d9c0"/></g>
    <rect x="144" y="368" width="36" height="34" rx="14" fill="#00d9c0"/><rect x="220" y="368" width="36" height="34" rx="14" fill="#00d9c0"/>
    <g transform="rotate(${arm} 298 296)"><rect x="284" y="284" width="30" height="78" rx="15" fill="#00d9c0"/></g>
    <rect x="62" y="60" width="276" height="212" rx="86" fill="#f7f4ff"/>
    <rect x="40" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/><rect x="320" y="128" width="40" height="78" rx="18" fill="#ff5d8f"/>
    <rect x="94" y="102" width="212" height="134" rx="56" fill="#1d1147"/></g>
  <g fill="#4dfcff"><ellipse cx="152" cy="152" rx="19" ry="${24 * blink}"/><ellipse cx="248" cy="152" rx="19" ry="${24 * blink}"/>
    <rect x="174" y="196" width="52" height="${8 + mouth * 24}" rx="${4 + mouth * 10}"/></g>
  <g fill="#140b33"><circle cx="${152 + Math.sin(t * 1.3) * 7}" cy="152" r="${8 * blink}"/><circle cx="${248 + Math.sin(t * 1.3) * 7}" cy="152" r="${8 * blink}"/></g>
  <path d="M134 ${brow}h36M230 ${brow}h36" stroke="#4dfcff" stroke-width="7" stroke-linecap="round"/></svg>`;
}
