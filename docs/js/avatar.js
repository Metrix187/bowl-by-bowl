// Draws a small original cartoon face for a pet from its profile, so the demo
// needs no photographs at all.
const FUR = { 1: "#2f2c2b", 2: "#7b4b2a", 3: "#d8932a", 4: "#e6c65c", 5: "#eadcbd", 6: "#8b9298", 7: "#f4f2ea" };
const TINT = { 1: "#cfd8d3", 2: "#ead9c9", 3: "#f6e3bd", 4: "#f5ecc4", 5: "#e3ecdf", 6: "#dfe5e8", 7: "#cfe3dc" };

export function petAvatar(profile, size = 96) {
  const fur = FUR[profile.color1] || FUR[2];
  const tint = TINT[profile.color1] || TINT[2];
  const dark = profile.color1 === 1;
  const line = dark ? "#f4f2ea" : "#2a2422";
  const patch = profile.nColors > 1 ? (profile.color1 === 7 ? "#c9a37a" : "#f4f2ea") : null;
  const cat = profile.type === 2;
  const ears = cat
    ? `<path d="M22 40 L26 12 L46 30 Z" fill="${fur}"/><path d="M78 40 L74 12 L54 30 Z" fill="${fur}"/>
       <path d="M28 33 L29 20 L39 30 Z" fill="#e9a6a0"/><path d="M72 33 L71 20 L61 30 Z" fill="#e9a6a0"/>`
    : `<ellipse cx="22" cy="46" rx="11" ry="20" fill="${fur}" transform="rotate(18 22 46)"/>
       <ellipse cx="78" cy="46" rx="11" ry="20" fill="${fur}" transform="rotate(-18 78 46)"/>`;
  const muzzle = cat
    ? `<path d="M50 60 q-5 7 -11 3 M50 60 q5 7 11 3" stroke="${line}" stroke-width="2" fill="none" stroke-linecap="round"/>
       <path d="M24 58 h-12 M24 63 h-11 M76 58 h12 M76 63 h11" stroke="${line}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`
    : `<ellipse cx="50" cy="64" rx="15" ry="11" fill="${patch || (dark ? "#4a4543" : "#f4f2ea")}" opacity="${patch ? 1 : 0.55}"/>
       <path d="M50 62 v6 q-5 5 -9 1 M50 68 q5 5 9 1" stroke="${line}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  const patchShape = patch && cat ? `<path d="M50 24 q14 2 18 18 q-10 -4 -18 0 Z" fill="${patch}"/>` : "";
  const badge = profile.quantity > 1
    ? `<g><circle cx="82" cy="82" r="14" fill="#17231f"/><text x="82" y="87" text-anchor="middle" font-size="13" font-weight="700" fill="#fff" font-family="system-ui,sans-serif">x${profile.quantity}</text></g>`
    : "";
  return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="Drawing of a ${cat ? "cat" : "dog"}">
    <rect width="100" height="100" rx="22" fill="${tint}"/>
    ${ears}
    <ellipse cx="50" cy="52" rx="30" ry="27" fill="${fur}"/>
    ${patchShape}
    <circle cx="39" cy="48" r="4.2" fill="${line}"/><circle cx="61" cy="48" r="4.2" fill="${line}"/>
    <circle cx="40.3" cy="46.6" r="1.3" fill="${dark ? "#2f2c2b" : "#fff"}"/><circle cx="62.3" cy="46.6" r="1.3" fill="${dark ? "#2f2c2b" : "#fff"}"/>
    ${muzzle}
    <path d="M46 57 h8 l-4 5 Z" fill="${cat ? "#e9a6a0" : line}"/>
    ${badge}
  </svg>`;
}
