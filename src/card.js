// UNiNUS Greenhouse Rollup Causal Card — V4 unified card (read-only v1).
//
// Ports the approved V4 mockup (top-down greenhouse plan, wind-direction arrow
// scaled by speed, rain icon/animation, zone temp/humidity capsules, collapsible
// recent-action drawer, causal verdict, per-side detail) into a Home Assistant
// custom element. All data comes from resolveRollup(hass, config) — no fixtures.
//
// innerHTML/SVG-string usage is safe: every dynamic value passes through esc().

import {
  normalizeConfig,
  getStubConfig,
  resolveRollup,
  computeVerdict,
  sideGates,
  sideReasons,
  windwardSides,
  zoneOfSide,
  SIDES,
  EDIT_STATE,
  textDefaults,
  fmtEpochTime,
  OP_SYMBOL,
  FONT_LEVELS,
  manualMode,
  engineVerdictSynthesis,
} from "./model.js";

const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- plan geometry (V3/V4 coordinates; viewBox 0 0 780 512) ----
const GH = { x: 150, y: 100, w: 460, h: 330 };
// Minimal outdoor-chip footprint (v0.13.0): icon-free. OUT_H 36→40 (v0.15.7):
// two lines of zone-matched type (15px label + 12.5px value) collide in 36px —
// the zone chip's temp PILL masks its row overlap; bare text rows don't.
const OUT_W = 120, OUT_H = 40;
const ST = 9;
const ZONE_CHIP_H = 36; // sensor-station chip height (SVG units) — chip rect, drag fallback, position clamp
// Wind arrow placed on the windward side (8 positions), pointing inward (the
// direction the wind blows toward). h=arrowhead tip (near greenhouse), t=tail (outer).
const WIND_ARROWS = {
  北: { h: [380, 58], t: [380, 26] },
  東北: { h: [622, 88], t: [644, 66] },
  東: { h: [690, 265], t: [722, 265] },
  東南: { h: [622, 442], t: [644, 464] },
  南: { h: [380, 466], t: [380, 496] },
  西南: { h: [138, 442], t: [116, 464] },
  西: { h: [78, 265], t: [42, 265] },
  西北: { h: [130, 82], t: [110, 62] },
};
// Lengthen a wind arrow so the centred speed capsule (52 wide) leaves shaft showing
// on both sides: push the head toward the greenhouse (clamped to stay GAP outside it)
// and the tail outward (clamped to the viewBox). North/south have less room and end
// up shorter — an accepted trade-off. Returns [hx, hy, tx, ty].
function lengthenArrow(h, t, gh, vbW, vbH) {
  let hx = h[0], hy = h[1], tx = t[0], ty = t[1];
  let ox = tx - hx, oy = ty - hy; // head→tail = outward direction
  const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
  const HEAD_EXT = 26, TAIL_EXT = 30, GAP = 12, M = 10;
  tx += ox * TAIL_EXT; ty += oy * TAIL_EXT; // tail further out, clamped to viewBox
  tx = Math.max(M, Math.min(vbW - M, tx)); ty = Math.max(M, Math.min(vbH - M, ty));
  hx -= ox * HEAD_EXT; hy -= oy * HEAD_EXT; // head inward (toward the greenhouse)
  const L = gh.x - GAP, R = gh.x + gh.w + GAP, T = gh.y - GAP, B = gh.y + gh.h + GAP;
  if (hx > L && hx < R && hy > T && hy < B) { // head entered the greenhouse+GAP zone → push out
    const dL = hx - L, dR = R - hx, dT = hy - T, dB = B - hy;
    const m = Math.min(dL, dR, dT, dB);
    if (m === dL) hx = L; else if (m === dR) hx = R; else if (m === dT) hy = T; else hy = B;
  }
  return [Math.round(hx), Math.round(hy), Math.round(tx), Math.round(ty)];
}
// Windward glow bands per EDGE slot (x, y, w, h), keyed by screen angle
// (0=top, 90=right, 180=bottom, 270=left). north_dir reassigns which side is
// drawn on each edge; band geometry follows the edge, not the side name.
const GLOW_BANDS = { 0: [182, 76, 396, 42], 90: [590, 136, 42, 258], 180: [182, 402, 396, 42], 270: [126, 136, 42, 258] };
// ---- north_dir (compass orientation) ------------------------------------
// The greenhouse rect stays fixed on screen; north_dir only changes WHICH side's
// info (strip/label/glow/wind-arrow) is drawn on which screen edge. No geometric
// rotation — all text stays level. Sides keep compass order 北→東→南→西 (clockwise),
// so rotating the north reference by phi reassigns sides to the four edges.
const NORTH_DIR_DEG = { up: 0, right: 90, down: 180, left: 270 };
const DIRS_8 = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
const DIR_DEG = { 北: 0, 東北: 45, 東: 90, 東南: 135, 南: 180, 西南: 225, 西: 270, 西北: 315 };
// Side drawn on the edge at screen angle edgeDeg (0=top, 90=right, 180=bottom, 270=left).
function sideForEdge(phi, edgeDeg) {
  const a = (((edgeDeg - phi) % 360) + 360) % 360;
  return SIDES[(a / 90) % 4];
}
// Wind arrow for wind FROM compass dir, with north reference rotated by phi. The 8
// base arrow slots are hand-tuned per screen corner/edge, so pick the slot matching
// the wind's screen angle (θ_dir + phi) — reuses tuned positions, no coord rotation.
// The arrow key actually drawn for a wind direction (north_dir rotation applied).
// Drives wind-arrow text avoidance (v0.15.0): cardinal keys shift the outer
// strip's label out of the arrow's path; oblique keys rely on side labels
// drawing above the arrow instead.
function windEffKey(dir, phi) {
  const eff = DIR_DEG[dir] === undefined ? "東" : dir;
  const a = (((DIR_DEG[eff] + phi) % 360) + 360) % 360;
  return DIRS_8[Math.round(a / 45) % 8];
}
function pickWindArrow(arrows, dir, phi) {
  return arrows[windEffKey(dir, phi)] || arrows["東"];
}
// Zone chip anchor positions (default 3 zones; extra zones reuse positions).
const ZONE_POS = [
  [166, 118],
  [436, 198],
  [312, 354],
];
// Default anchor slots for N sensor-station chips. The first few reuse the
// approved scattered slots; beyond that a grid fills the greenhouse (the center
// title is hidden when count > base slots, so chips may use the full interior).
function wideZoneAnchors(count) {
  if (count <= ZONE_POS.length) return ZONE_POS.slice(0, count);
  const out = [];
  for (let i = 0; i < count; i++) out.push([165 + (i % 3) * 143, 118 + Math.floor(i / 3) * 46]);
  return out;
}
function compactZoneAnchors(count, G) {
  const base = [
    [G.x + 34, G.y + 24],
    [G.x + G.w - 164, G.y + 24],
    [G.x + 104, G.y + G.h - 84],
  ];
  if (count <= base.length) return base.slice(0, count);
  const out = [];
  for (let i = 0; i < count; i++) out.push([G.x + 20 + (i % 2) * 210, G.y + 24 + Math.floor(i / 2) * 44]);
  return out;
}

// ---- Compact (narrow-card) plan geometry; viewBox 0 0 530 458 ----
// Greenhouse MAXIMIZED (fills the narrow viewBox); compass sits TOP-LEFT (same
// corner as the wide layout) and the outdoor station is a freely draggable chip,
// so neither constrains the greenhouse width.
// Wind arrows + windward glow are computed from the greenhouse rect (windArrowsC/
// glowBandsC) so the greenhouse can be resized freely. Toggled by container query.
const GHc = { x: 68, y: 100, w: 396, h: 286 };
function windArrowsC(G) {
  const cx = G.x + G.w / 2, cy = G.y + G.h / 2, R = G.x + G.w, B = G.y + G.h;
  return {
    北: { h: [cx, G.y - 24], t: [cx, G.y - 52] },
    東北: { h: [R + 18, G.y - 14], t: [R + 40, G.y - 36] },
    東: { h: [R + 20, cy], t: [R + 44, cy] },
    東南: { h: [R + 18, B + 14], t: [R + 40, B + 36] },
    南: { h: [cx, B + 24], t: [cx, B + 52] },
    西南: { h: [G.x - 18, B + 14], t: [G.x - 40, B + 36] },
    西: { h: [G.x - 20, cy], t: [G.x - 44, cy] },
    西北: { h: [G.x - 18, G.y - 14], t: [G.x - 40, G.y - 36] },
  };
}
function glowBandsC(G) {
  // keyed by edge angle (0=top, 90=right, 180=bottom, 270=left)
  return {
    0: [G.x + 26, G.y - 20, G.w - 52, 40],
    90: [G.x + G.w - 20, G.y + 36, 40, G.h - 72],
    180: [G.x + 26, G.y + G.h - 20, G.w - 52, 40],
    270: [G.x - 20, G.y + 36, 40, G.h - 72],
  };
}

// Build the rules reference from the CURRENTLY CONFIGURED thresholds so the drawer
// never shows stale hardcoded numbers after the user changes them. A null threshold
// renders as "—" (unknown) instead of a wrong fixed value.
function rulesText(level, vm) {
  const t = (vm && vm.th) || {};
  const n = (v) => (v == null ? "—" : v);
  const up =
    "下雨→<b>關閉全部上捲揚</b>（條件1）\n" +
    `沒下雨且區溫＜${n(t.upLow)}°C→<b>關閉</b>對應側（條件2）\n` +
    `沒下雨且風速＞${n(t.upWind)} m/s→<b>關閉</b>迎風面（條件3）\n` +
    `環控值超標＋沒下雨＋風＜${n(t.upWind)}＋溫＞${n(t.upLow)}→<b>開啟</b>（位置＜50% 才開）`;
  const down =
    `下雨→<b>關閉</b>迎風側（風＞${n(t.s2Wind)} 全閉／≤${n(t.s2Wind)} 半閉；條件1）\n` +
    `沒下雨且區溫＜${n(t.s2Low)}→全閉、＜${n(t.s1Low)}→半閉（條件2）\n` +
    `沒下雨且風＞${n(t.s2Wind)}→全閉迎風、＞${n(t.s1Wind)}→半閉（條件3）\n` +
    `環控值超標＋沒下雨＋風向守衛過＋溫＞${n(t.s1Low)}/${n(t.s2Low)}→第1段<b>全開</b>／第2段<b>半開</b>`;
  if (level === "up") return up;
  if (level === "down") return down;
  return "【上捲揚】\n" + up + "\n\n【下捲揚】\n" + down;
}

const STYLES = `
  .causal-card{
    --fs:clamp(17px,5cqw,28px);
    --green:#1f883d;--amber:#c2810a;--red:#d93a3a;
    --card-bg:#ffffff;--text:#15262e;--sec:#51636c;
    --divider:rgba(20,40,50,.1);--primary:#0a6ed1;--sub-bg:#eef1f3;
    --track:#d7dee3;--gh-bg:#f4f7f8;--wall:#b9c6cd;
    --strip-open:#a5d6a7;--strip-close:#37474f;
    container-type:inline-size;position:relative;display:block;width:100%;box-sizing:border-box;
    padding:15px 17px 11px;border-radius:16px;background:var(--card-bg);color:var(--text);
    border:1px solid var(--divider);box-shadow:0 2px 6px rgba(20,40,50,.12);
    font-family:var(--paper-font-body1_-_font-family,"Noto Sans TC","Microsoft JhengHei",-apple-system,system-ui,sans-serif)}
  .causal-card *{box-sizing:border-box}
  .causal-card.theme-dark{
    --green:oklch(77% 0.17 162);--amber:oklch(83% 0.15 85);--red:oklch(71% 0.19 25);
    --card-bg:oklch(20% 0.025 255);--text:oklch(96% 0.01 255);--sec:oklch(80% 0.025 255);
    --divider:oklch(31% 0.03 255);--primary:oklch(76% 0.135 235);--sub-bg:oklch(24% 0.025 255);
    --track:oklch(33% 0.025 255);--gh-bg:oklch(22.5% 0.025 255);--wall:oklch(42% 0.03 255);
    --strip-open:#a5d6a7;--strip-close:#546e7a;
    box-shadow:0 8px 28px rgba(0,0,0,.5)}

  .hdr{display:flex;align-items:center;gap:9px;margin-bottom:9px}
  .hdr .ico{width:calc(var(--fs)*1.25);height:calc(var(--fs)*1.25);color:var(--amber);flex:0 0 auto}
  .hdr .title{font-size:calc(var(--fs)*1.12);font-weight:800;letter-spacing:.5px}
  .hdr .title:empty{display:none}
  .hdr .sub{font-size:calc(var(--fs)*0.6);color:var(--sec);margin-top:2px}
  .hdr .pills{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .hp{font-size:calc(var(--fs)*0.6);font-weight:700;padding:3px 9px;border-radius:999px;white-space:nowrap}
  /* v0.27.0 auto-control switch pills — clickable, one per configured group */
  button.hp.asw{border:0;font-family:inherit;cursor:pointer;transition:filter .12s,transform .08s}
  button.hp.asw:hover{filter:brightness(1.08)}
  button.hp.asw:active{transform:scale(.96)}
  button.hp.asw:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
  button.hp.asw:disabled{cursor:default;opacity:.6}
  .hp.asw-on{background:color-mix(in srgb,var(--green) 16%,transparent);color:var(--green)}
  .causal-card.theme-dark .hp.asw-on{background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--sec)}
  .hp.asw-off{background:color-mix(in srgb,var(--text) 10%,transparent);color:var(--sec)}
  .hp.asw-unknown{background:color-mix(in srgb,var(--text) 5%,transparent);color:var(--sec);border:1px dashed color-mix(in srgb,var(--text) 28%,transparent);padding:2px 8px}
  /* v0.29.1: the engine pill IS the 命中紀錄 toggle (button, not a separate pill) */
  button.hp.engine{border:0;font-family:inherit;cursor:pointer;transition:filter .12s,transform .08s}
  button.hp.engine:hover{filter:brightness(1.08)}
  button.hp.engine:active{transform:scale(.96)}
  button.hp.engine:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
  button.hp.engine.on{background:color-mix(in srgb,var(--green) 14%,transparent);color:var(--green)}
  .causal-card.theme-dark button.hp.engine.on{background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--sec)}
  /* v0.29.0 rules-drawer slim index + 命中紀錄 page */
  .rl-body{padding:2px 0 4px}
  .rl-status{background:var(--gh-bg);border:1px solid var(--divider);border-radius:8px;padding:6px 9px;font-size:calc(var(--fs)*0.62);line-height:1.7;margin:6px 0 4px}
  .rl-hint{color:var(--amber);font-size:calc(var(--fs)*0.58);font-weight:700}
  .rl-sec{font-size:calc(var(--fs)*0.58);font-weight:800;color:var(--sec);margin:10px 0 4px}
  .rl-row{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;border:1px solid var(--divider);border-radius:8px;padding:5px 9px;margin:4px 0;font-size:calc(var(--fs)*0.6)}
  .rl-row .rl-nm{font-weight:700}
  .rl-row .rl-why,.rl-row .rl-act{color:var(--sec)}
  .rl-row.dim{opacity:.55}
  .rl-empty{color:var(--sec);font-size:calc(var(--fs)*0.6);padding:2px 2px 4px}
  .rl-more{display:block;width:100%;margin:6px 0 2px;border:1px dashed var(--divider);background:var(--gh-bg);color:var(--sec);border-radius:8px;padding:6px;font-size:calc(var(--fs)*0.6);cursor:pointer;font-family:inherit;font-weight:700}
  .rl-more:hover{color:var(--text);border-color:var(--sec)}
  .rl-foot{font-size:calc(var(--fs)*0.55);color:var(--sec);margin-top:8px;line-height:1.6}
  .hp-body{margin-top:2px}
  .hp-title{font-size:calc(var(--fs)*0.9*var(--hf-k,1));font-weight:800;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin:4px 0 2px}
  .hp-title .hp-sub{font-size:calc(var(--fs)*0.58*var(--hf-k,1));font-weight:600;color:var(--sec)}
  .hp-rule{border:1px solid color-mix(in srgb,#7b1fa2 40%,transparent);border-radius:8px;padding:7px 9px;margin:5px 0;font-size:calc(var(--fs)*0.64*var(--hf-k,1));background:color-mix(in srgb,#7b1fa2 4%,transparent)}
  .hp-meta{font-size:calc(var(--fs)*0.56*var(--hf-k,1));color:var(--sec);margin-top:3px}
  .hp-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
  .hp-act{display:block;font-size:calc(var(--fs)*0.58*var(--hf-k,1));color:var(--sec);margin-top:5px;line-height:1.6}
  .hp-foot{font-size:calc(var(--fs)*0.55*var(--hf-k,1));color:var(--sec);margin-top:10px;line-height:1.7}
  /* v0.30.0: hit-page-only scale overrides for classes shared with the rules drawer */
  .hp-body .rl-status{font-size:calc(var(--fs)*0.62*var(--hf-k,1))}
  .hp-body .rl-hint{font-size:calc(var(--fs)*0.58*var(--hf-k,1))}
  .hp-body .rl-sec{font-size:calc(var(--fs)*0.58*var(--hf-k,1))}
  .hp-body .rl-empty{font-size:calc(var(--fs)*0.6*var(--hf-k,1))}
  .hp-body .rl-more{font-size:calc(var(--fs)*0.6*var(--hf-k,1))}
  .hp-body .chip{font-size:calc(var(--fs)*0.6*var(--hf-k,1))}
  .auto-confirm-overlay{position:absolute;inset:0;z-index:60;display:grid;place-items:center;border-radius:16px}
  .auto-confirm-backdrop{position:absolute;inset:0;background:rgba(15,30,40,.5);border-radius:16px}
  .auto-confirm-dialog{position:relative;z-index:1;width:min(300px,88%);padding:14px 16px;border-radius:12px;background:var(--card-bg);border:1px solid var(--divider);box-shadow:0 10px 30px rgba(0,0,0,.25)}
  .auto-confirm-dialog h3{margin:0 0 6px;font-size:calc(var(--fs)*0.8);color:var(--text)}
  .auto-confirm-dialog p{margin:0 0 8px;font-size:calc(var(--fs)*0.64);color:var(--sec);line-height:1.55}
  .auto-confirm-dialog .scope{margin:0 0 10px;font-size:calc(var(--fs)*0.58);font-weight:700;color:var(--amber);word-break:break-all}
  .auto-confirm-actions{display:flex;gap:8px;justify-content:flex-end}
  .auto-confirm-actions button{font:inherit;font-size:calc(var(--fs)*0.64);font-weight:700;padding:6px 13px;border-radius:8px;border:1px solid var(--divider);background:var(--sub-bg);color:var(--text);cursor:pointer}
  .auto-confirm-actions .confirm-off{background:var(--red);border-color:var(--red);color:#fff}
  .auto-confirm-actions button:focus-visible{outline:2px solid var(--primary);outline-offset:2px}

  .verdict{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-radius:11px;padding:8px 12px;margin-bottom:10px;font-size:calc(var(--fs)*0.76*var(--vf-k,1));font-weight:800;background:color-mix(in srgb,var(--red) 10%,transparent);border:1px solid color-mix(in srgb,var(--red) 30%,transparent);color:var(--red)}
  .verdict.ok{background:color-mix(in srgb,var(--green) 10%,transparent);border-color:color-mix(in srgb,var(--green) 30%,transparent);color:var(--green)}
  .verdict.partial{background:color-mix(in srgb,var(--amber) 12%,transparent);border-color:color-mix(in srgb,var(--amber) 32%,transparent);color:var(--amber)}
  .causal-card.theme-dark .verdict.ok{background:color-mix(in srgb,var(--text) 7%,transparent);border-color:var(--divider);color:var(--sec)}
  .verdict .v-head{display:flex;align-items:center;gap:6px;flex:0 0 auto;white-space:nowrap}
  .vpill{display:inline-flex;flex:0 0 auto;align-items:center;font-size:calc(var(--fs)*0.62*var(--vf-k,1));font-weight:600;line-height:1.35;padding:3px 9px;border-radius:999px;white-space:nowrap;border:1px solid transparent;color:var(--sec)}
  .vpill b{font-weight:800}
  .vpill.p-wind{background:color-mix(in srgb,var(--primary) 13%,var(--card-bg));border-color:color-mix(in srgb,var(--primary) 38%,var(--card-bg))}
  .vpill.p-wind b{color:var(--primary)}
  .vpill.p-temp{background:color-mix(in srgb,var(--red) 15%,var(--card-bg));border-color:color-mix(in srgb,var(--red) 55%,var(--card-bg))}
  .vpill.p-temp b{color:var(--red)}
  .vpill.p-windward{background:color-mix(in srgb,var(--amber) 15%,var(--card-bg));border-color:color-mix(in srgb,var(--amber) 38%,var(--card-bg))}
  .vpill.p-windward b{color:var(--amber)}
  /* v0.30.0: unified green "pass" style for every pill in the ok state */
  .vpill.p-pass{background:color-mix(in srgb,var(--green) 13%,var(--card-bg));border-color:color-mix(in srgb,var(--green) 38%,var(--card-bg));color:color-mix(in srgb,var(--green) 85%,var(--text))}
  .vpill.p-pass b{color:var(--green)}
  /* v0.30.2: manual-mode annotation (verdict advisory — nothing drives) */
  .vpill.p-manual{background:color-mix(in srgb,var(--text) 8%,var(--card-bg));border-color:color-mix(in srgb,var(--text) 22%,var(--card-bg));color:var(--sec);border-style:dashed}
  /* v0.31.0 方案乙: two-line verdict banner — engine synthesis (main) + environmental (sub) */
  .verdict2{border:1px solid color-mix(in srgb,var(--text) 14%,transparent);border-radius:11px;padding:8px 12px;margin-bottom:10px;background:color-mix(in srgb,var(--text) 3%,transparent)}
  .verdict2 .v-main{font-size:calc(var(--fs)*0.8*var(--vf-k,1));font-weight:800;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .verdict2 .v-main.conflict{color:var(--amber)}
  .verdict2 .v-main.none{color:var(--sec)}
  .verdict2 .v-sub{font-size:calc(var(--fs)*0.62*var(--vf-k,1));margin-top:7px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;color:var(--sec)}
  .verdict2 .v-env{font-weight:800;color:var(--red)}
  .verdict2 .v-env.ok{color:var(--green)}
  .verdict2 .v-env.partial{color:var(--amber)}
  .vpill.p-rain{background:color-mix(in srgb,#3d94ad 13%,var(--card-bg));border-color:color-mix(in srgb,#3d94ad 36%,var(--card-bg))}
  .vpill.p-rain b{color:color-mix(in srgb,#3d94ad 85%,var(--text))}
  .vpill.p-na{background:color-mix(in srgb,var(--text) 7%,var(--card-bg));border-color:color-mix(in srgb,var(--text) 18%,var(--card-bg));color:var(--sec)}
  .vpill.p-na b{color:var(--sec)}
  .verdict .v-tag{font-size:calc(var(--fs)*0.58*var(--vf-k,1));font-weight:800;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,currentColor 16%,transparent)}

  .plan-scroll{overflow-x:auto;margin-bottom:8px}
  .layout-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
  .lb-btn{font:inherit;font-size:12px;font-weight:700;padding:5px 10px;border-radius:8px;border:1px solid var(--divider);background:var(--sub-bg);color:var(--text);cursor:pointer}
  .lb-hint{font-size:11px;color:var(--sec);flex:1 1 100%;line-height:1.4}
  .zone-drag{cursor:grab}
  .zone-drag:active{cursor:grabbing}
  svg.plan{width:100%;min-width:0;height:auto;display:block;font-family:inherit}
  .plan-compact{display:none}
  @container (max-width:559px){.plan-wide{display:none}.plan-compact{display:block}}
  .gh{fill:var(--gh-bg);stroke:var(--wall);stroke-width:2.5}
  .strip-track{fill:var(--strip-close)}
  .strip-ghost{fill:color-mix(in srgb,var(--text) 5%,transparent)}
  .strip-fill{transition:width .5s cubic-bezier(.2,.8,.2,1),height .5s cubic-bezier(.2,.8,.2,1)}
  .strip-hit{fill:transparent;cursor:pointer}
  .strip-frame{stroke:transparent;stroke-width:1.5;fill:none}
  .strip-hit:focus{outline:none}
  .strip-hit:focus-visible + .strip-frame{stroke:var(--primary);stroke-width:2}
  .strip-lbl{font-size:15px;font-weight:800;fill:var(--text);pointer-events:none}
  .strip-pos{font-size:13px;font-weight:700;fill:var(--sec);pointer-events:none}
  .strip-meta{font-size:12px;font-weight:700;pointer-events:none}
  .side-lbl{font-size:16px;font-weight:800;fill:var(--sec);pointer-events:none;paint-order:stroke;stroke:var(--card-bg);stroke-width:3px;stroke-linejoin:round}
  .zone-chip{fill:color-mix(in srgb,var(--text) 4%,transparent);stroke:var(--divider);stroke-width:1}
  .zone-t{font-size:15px;font-weight:800;fill:var(--text);pointer-events:none}
  .zone-v{font-size:12.5px;pointer-events:none}
  .wx-t{font-size:15px;font-weight:800;fill:var(--text);pointer-events:none}
  .wx-s{font-size:12.5px;fill:var(--sec);pointer-events:none}
  .compass-t{font-size:15px;font-weight:800;fill:var(--sec);pointer-events:none}
  .ghost-lbl{font-size:12px;fill:var(--sec);opacity:.65;pointer-events:none}

  .detail{border:1px solid var(--divider);border-radius:12px;padding:10px 12px;background:color-mix(in srgb,var(--primary) 4%,transparent);font-size:calc(var(--fs)*0.7);margin-bottom:10px;display:none}
  .detail.show{display:block}
  .detail .d-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:7px}
  .detail .d-name{font-weight:800;font-size:calc(var(--fs)*0.86)}
  .detail .d-body{color:var(--sec);line-height:1.6}
  .detail .d-body b{color:var(--text)}
  .detail .chips{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}
  .detail .d-sep{border-top:1px dashed var(--divider);margin:9px 0}
  .chip{font-size:calc(var(--fs)*0.6);font-weight:700;padding:2.5px 9px;border-radius:999px;background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--sec)}
  .chip.ok{background:color-mix(in srgb,var(--green) 13%,transparent);color:var(--green)}
  .chip.no{background:color-mix(in srgb,var(--red) 12%,transparent);color:var(--red)}
  .chip.wn{background:color-mix(in srgb,var(--amber) 15%,transparent);color:var(--amber)}
  .chip.eng{border:1px dashed #7b1fa2}
  .hp.engine{background:color-mix(in srgb,#7b1fa2 12%,transparent);color:#6a1b9a}
  .hp.engine.warn{background:color-mix(in srgb,var(--amber) 14%,transparent);color:var(--amber)}
  .detail .eng-rule{border:1px dashed color-mix(in srgb,#7b1fa2 45%,transparent);border-radius:8px;padding:7px 9px;margin-top:6px;background:color-mix(in srgb,#7b1fa2 4%,transparent)}
  .detail .eng-rule .meta{font-size:.92em;color:var(--sec);margin-top:3px}
  .side-tip .tip-sec{margin-top:7px}
  .side-tip .tip-sec h4{font-size:9px;letter-spacing:.08em;color:var(--sec);margin-bottom:4px;font-weight:700}
  .causal-card.theme-dark .chip.ok{background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--sec)}
  .side-tip{position:absolute;z-index:50;max-width:252px;background:var(--card-bg);border:1px solid var(--divider);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:9px 11px;opacity:0;visibility:hidden;transition:opacity .14s,visibility .14s;pointer-events:none}
  .side-tip.show{opacity:1;visibility:visible}
  .side-tip .tip-hd{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums}
  .side-tip .tip-lv{font-size:9px;font-weight:700;color:var(--sec);background:var(--sub-bg);border-radius:4px;padding:1px 5px}
  .side-tip .tip-pos{font-weight:700;color:var(--text)}
  .side-tip .tip-st{font-size:10px;font-weight:600;color:var(--sec)}
  .side-tip .tip-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
  .side-tip .chip{font-size:10px;padding:2px 7px}
  .side-tip .tip-prov{margin-top:7px;padding-top:6px;border-top:1px solid var(--divider);font-size:10px;color:var(--sec)}
  .side-tip .tip-prov b{color:var(--text)}
  .fact-badge{font-size:calc(var(--fs)*0.55);font-weight:800;padding:1.5px 7px;border-radius:999px;background:color-mix(in srgb,var(--amber) 15%,transparent);color:var(--amber)}

  .feed{display:flex;flex-direction:column;gap:2px;margin-bottom:9px}
  .feed-row{display:grid;grid-template-columns:auto 1fr;gap:9px;align-items:baseline;padding:5px 8px;border-radius:8px;font-size:calc(var(--fs)*0.68*var(--hf-k,1))}
  .feed-row:nth-child(odd){background:color-mix(in srgb,var(--text) 3%,transparent)}
  .feed-row .f-t{font-weight:800;color:var(--sec);font-variant-numeric:tabular-nums;white-space:nowrap}
  .feed-row .f-a{font-weight:700}
  .feed-row .f-n{display:block;color:var(--sec);font-size:.9em;margin-top:1px}

  details{margin-top:4px;border-top:1px solid var(--divider);padding-top:6px}
  summary{cursor:pointer;font-size:calc(var(--fs)*0.62);color:var(--sec);list-style:none;font-weight:700}
  summary::-webkit-details-marker{display:none}
  summary::before{content:"▸ ";color:var(--primary)}
  .more{font-size:calc(var(--fs)*0.6);color:var(--sec);line-height:1.6;margin-top:5px;white-space:pre-line}
  .more b{color:var(--text)}

  .drawer{margin-top:9px;border:1px solid var(--divider);border-radius:10px;overflow:hidden;padding:0}
  .drawer > summary{display:flex;align-items:center;gap:7px;padding:8px 11px;cursor:pointer;list-style:none;font-size:calc(var(--fs)*0.64);font-weight:800;color:var(--text);background:color-mix(in srgb,var(--text) 3%,transparent)}
  .drawer > summary::-webkit-details-marker{display:none}
  .drawer > summary::before{content:none}
  .drawer .d-sub{font-weight:600;opacity:.62;font-size:.86em}
  .drawer .chev{margin-left:auto;color:var(--sec);font-size:.95em;line-height:1}
  .drawer .chev::before{content:"▸"}
  .drawer[open] .chev::before{content:"▾"}
  .drawer .feed{margin:0;padding:7px 9px 9px}
  .drawer:not([open]) .feed{display:none}

  @keyframes rain-fall{0%{transform:translateY(0);opacity:0}12%{opacity:.6}85%{opacity:.5}100%{transform:translateY(532px);opacity:0}}
  .raindrop{animation:rain-fall 1.15s linear infinite}
  @media (prefers-reduced-motion:reduce){.raindrop{animation:none !important}.raindrop{opacity:.5}}
`;

export class UninusGreenhouseRollupCausalCard extends HTMLElement {
  constructor() {
    super();
    this._config = normalizeConfig({});
    this._hass = null;
    this._selRollup = null;
    this._hoverRollup = null;
    this._vm = null;
    this._editMode = EDIT_STATE.mode; // resume editor mode across preview re-creation
    this._locked = EDIT_STATE.locked; // freeze chip positions
    this._rulesOpen = false; // rules drawer open/closed
    // v0.29.0: 命中紀錄 page + chunked expansions + WS-fetched entity-group map
    this._hitPage = false; // true → the body is the 命中紀錄 page instead of the main view
    this._hitLiveShown = 5; // live 目前命中 rows before ＋N (chunked +10)
    this._rulesShown = 3; // slim 其他規則 rows per group before ＋N (chunked +10)
    this._egMap = null; // gid → {name, members} from WS entity_groups_list (option B); null = not loaded
    this._egLoading = false;
    this._dragging = false; // a chip drag is in progress — suppresses hass re-renders
    this._restored = false; // whether this editor instance has resumed EDIT_STATE view state
    this._confirmAutoOff = null; // pending 「關閉自動控制」 confirmation {entity,label} — survives re-renders
    this._autoPending = false; // an auto-control service call is in flight — pills locked
    // v0.31.3: iOS scroll-stability guard state (see _wireGestureGuard).
    this._touchActive = false; // a finger is down somewhere on the page
    this._scrollSettleTimer = null; // pending "page went quiet" flush timer
    this._pendingRender = false; // a background render was deferred by a gesture
    this._gestureWired = false; // document gesture listeners attached
    this._lastMarkup = null; // v0.31.3: markup of the last applied render (diff-skip)
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLES}</style><div class="causal-card" part="card"></div>`;
    this._cardEl = root.querySelector(".causal-card");
  }

  setConfig(config) {
    this._config = normalizeConfig(config);
    // _selRollup is deliberately NOT reset here: the selected roll-up is view state,
    // preserved across config changes and resumed from EDIT_STATE on editor
    // preview re-creation (see _render). Resetting it would clear the selection.
    this._render();
  }

  set hass(hass) {
    const prev = this._hass;
    this._hass = hass;
    // v0.29.0 (option B): first sight of a hass connection (or a new one) →
    // fetch the entity-group member map once (read-only WS). Silent on
    // failure — the card keeps its states-only behaviour without it.
    if (hass && (!prev || prev.connection !== hass.connection)) this._loadEgMap();
    // Do not rebuild innerHTML mid-drag: that would destroy the chip being
    // dragged (and its pointer listeners), making the drag snap back / "jump".
    // v0.31.3: _requestRender also defers while a touch/scroll gesture is in
    // flight — iOS WKWebView aborts the scroll and snaps the page back when
    // nodes under the finger are torn down mid-gesture (Chrome tolerates it) —
    // and _render skips the teardown when the markup did not change.
    this._requestRender();
  }

  getCardSize() {
    return 6;
  }
  static getConfigElement() {
    return document.createElement("uninus-greenhouse-rollup-causal-card-editor");
  }
  static getStubConfig() {
    return getStubConfig();
  }
  connectedCallback() {
    this._render();
    this._wireGestureGuard();
  }

  disconnectedCallback() {
    this._unwireGestureGuard();
  }

  // ---- v0.31.3: iOS scroll-stability guard --------------------------------
  // WKWebView (iOS Safari and the HA iOS app) cancels an in-progress touch
  // scroll when the DOM subtree under the finger is removed and re-inserted
  // mid-gesture; the page then jumps back to a fixed position. Chrome on
  // Android tolerates the same mutation, which is why the bug was iOS-only.
  // Document-level passive listeners (capture for scroll, which does not
  // bubble) mark the gesture window; _requestRender() defers background
  // rebuilds inside it, and the flush lands once the page has been quiet for
  // 250ms — covering momentum scrolling that continues after touchend.
  // User-initiated renders (click handlers, drag commits, setConfig) call
  // _render() directly and stay immediate.
  _wireGestureGuard() {
    if (this._gestureWired) return;
    this._gestureWired = true;
    this._onGestureTouch = () => {
      this._touchActive = true;
      this._clearSettleTimer();
    };
    this._onGestureRelease = () => {
      this._touchActive = false;
      this._armSettleTimer();
    };
    this._onGestureScroll = () => this._armSettleTimer();
    document.addEventListener("touchstart", this._onGestureTouch, { passive: true, capture: true });
    document.addEventListener("touchmove", this._onGestureTouch, { passive: true, capture: true });
    document.addEventListener("touchend", this._onGestureRelease, { passive: true, capture: true });
    document.addEventListener("touchcancel", this._onGestureRelease, { passive: true, capture: true });
    document.addEventListener("scroll", this._onGestureScroll, { passive: true, capture: true });
  }

  _unwireGestureGuard() {
    if (!this._gestureWired) return;
    this._gestureWired = false;
    document.removeEventListener("touchstart", this._onGestureTouch, { capture: true });
    document.removeEventListener("touchmove", this._onGestureTouch, { capture: true });
    document.removeEventListener("touchend", this._onGestureRelease, { capture: true });
    document.removeEventListener("touchcancel", this._onGestureRelease, { capture: true });
    document.removeEventListener("scroll", this._onGestureScroll, { capture: true });
    this._clearSettleTimer();
    this._touchActive = false;
  }

  _armSettleTimer() {
    this._clearSettleTimer();
    this._scrollSettleTimer = setTimeout(() => {
      this._scrollSettleTimer = null;
      this._flushPendingRender();
    }, 250);
  }

  _clearSettleTimer() {
    if (this._scrollSettleTimer !== null) {
      clearTimeout(this._scrollSettleTimer);
      this._scrollSettleTimer = null;
    }
  }

  // Background render entry point: defers while a drag or a touch/scroll
  // gesture (including iOS momentum) is active; the deferred render applies
  // the latest _hass once the page is quiet.
  _requestRender() {
    if (this._dragging || this._touchActive || this._scrollSettleTimer !== null) {
      this._pendingRender = true;
      return;
    }
    this._render();
  }

  _flushPendingRender() {
    if (this._pendingRender && !this._touchActive && this._scrollSettleTimer === null && !this._dragging) {
      this._pendingRender = false;
      this._render();
    }
  }

  // True when HA is currently dark: measure luminance of a theme background
  // variable (inherited from HA, works with any theme), fall back to system pref.
  _haDark() {
    try {
      const rootStyle = getComputedStyle(document.documentElement);
      let v =
        rootStyle.getPropertyValue("--card-background-color").trim() ||
        getComputedStyle(this).getPropertyValue("--card-background-color").trim() ||
        rootStyle.getPropertyValue("--primary-background-color").trim();
      if (!v) return window.matchMedia("(prefers-color-scheme: dark)").matches;
      let r, g, b;
      if (v[0] === "#") {
        if (v.length >= 7) { r = parseInt(v.slice(1, 3), 16); g = parseInt(v.slice(3, 5), 16); b = parseInt(v.slice(5, 7), 16); }
        else if (v.length >= 4) { r = parseInt(v[1] + v[1], 16); g = parseInt(v[2] + v[2], 16); b = parseInt(v[3] + v[3], 16); }
      } else {
        const m = v.match(/[\d.]+/g);
        if (m && m.length >= 3) { r = +m[0]; g = +m[1]; b = +m[2]; }
      }
      if (r == null || isNaN(r) || isNaN(g) || isNaN(b)) return window.matchMedia("(prefers-color-scheme: dark)").matches;
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
    } catch (e) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
  }
  _resolveThemeClass() {
    // Only an explicit dark class is needed: the base .causal-card styles ARE the
    // light theme, so the old "theme-light" class was a no-op (removed as redundant).
    if (this._config.theme === "dark") return "theme-dark";
    if (this._config.theme === "light") return "";
    return this._haDark() ? "theme-dark" : "";
  }

  // True when this card is rendered inside the Lovelace card-editor dialog (not
  // the dashboard). Layout drag is offered ONLY there: that is the single context
  // where a card's `config-changed` is caught and persisted (HA limitation — a
  // dashboard card cannot save its own config). Walks up through shadow roots.
  _inCardEditor() {
    let node = this;
    let guard = 0;
    while (node && guard++ < 100) {
      const ln = node.localName || "";
      if (ln === "hui-dialog-edit-card" || ln === "ha-dialog") return true;
      if (node.host) node = node.host; // ShadowRoot -> host element
      else if (node.parentNode) node = node.parentNode;
      else break;
    }
    return false;
  }

  // Toolbar above the plan; rendered only inside the card editor.
  _layoutBar() {
    if (!this._inCardEditor()) return "";
    const edit = this._editMode;
    return (
      '<div class="layout-bar">' +
      '<button type="button" class="lb-btn" data-lb="toggle">' + (edit ? "✓ 完成" : "✥ 編輯佈局") + "</button>" +
      (edit
        ? '<button type="button" class="lb-btn" data-lb="lock">' + (this._locked ? "🔒 已鎖定" : "✥ 可拖曳") + "</button>" +
          '<span class="lb-hint">拖曳感測站 chip 到定位；「完成」後在編輯器按「儲存」永久保存</span>'
        : "") +
      "</div>"
    );
  }

  // Persist new sensor-station positions. `zones` are the resolved station
  // objects (entity ids + px/py). Notifies the editor via `uninus-rollup-layout`
  // — the editor re-fires config-changed, the only channel HA actually saves.
  _commitZones(zones) {
    this._config = { ...this._config, zones }; // immediate local reflect
    // HA persists `config-changed` only from the card *editor* element — a
    // preview card's own config-changed has no listener, so it is dropped. Hand
    // the new positions to the editor via a custom event; the editor re-fires
    // config-changed (the channel hui-dialog-edit-card actually saves). See editor.js.
    this.dispatchEvent(new CustomEvent("uninus-rollup-layout", { detail: { zones }, bubbles: true, composed: true }));
    this._render(); // re-render the chip at its new position right away
  }
  _commitOut(px, py) {
    this._config = { ...this._config, out_px: px, out_py: py };
    this.dispatchEvent(new CustomEvent("uninus-rollup-layout", { detail: { out_px: px, out_py: py }, bubbles: true, composed: true }));
    this._render();
  }

  // ---- v0.27.0: rule-engine auto-control switch pills (the card's only
  // write path — switch.turn_on/turn_off on user-configured entities; the
  // verdict/provenance/feed layers stay read-only). ----
  _aswPills(vm) {
    const list = (vm && vm.autoSwitches) || [];
    if (!list.length) return "";
    return list
      .map((sw) => {
        const txt = sw.state === "on" ? "自動" : sw.state === "off" ? "手動" : "無法判定";
        const cls = sw.state === "on" ? "asw-on" : sw.state === "off" ? "asw-off" : "asw-unknown";
        const body = esc(sw.label) + "·" + txt;
        if (sw.state !== "on" && sw.state !== "off") {
          return '<span class="hp asw ' + cls + '" title="自動控制狀態無法判定（實體不存在或 unavailable）">' + body + "</span>";
        }
        const tip = sw.state === "on" ? "點擊關閉自動控制" : "點擊開啟自動控制";
        const dis = this._autoPending ? " disabled" : "";
        return (
          '<button type="button" class="hp asw ' + cls + '" data-asw="' + esc(sw.entity) + '"' +
          ' aria-pressed="' + (sw.state === "on" ? "true" : "false") + '" title="' + tip + '"' + dis + ">" +
          body + "</button>"
        );
      })
      .join("");
  }
  _onAswClick(entity) {
    if (this._autoPending) return;
    const sw = ((this._vm && this._vm.autoSwitches) || []).find((s) => s.entity === entity);
    if (!sw || (sw.state !== "on" && sw.state !== "off")) return;
    if (sw.state === "on") {
      // Turning auto control OFF pauses the group's control lane — confirm first.
      this._confirmAutoOff = { entity: sw.entity, label: sw.label };
      this._render();
    } else {
      this._commitAsw(sw.entity, true);
    }
  }
  _commitAswOff() {
    const c = this._confirmAutoOff;
    this._confirmAutoOff = null;
    if (!c) { this._render(); return; }
    this._commitAsw(c.entity, false);
  }
  async _commitAsw(entity, turnOn) {
    if (!this._hass || this._autoPending) { this._render(); return; }
    this._autoPending = true;
    this._render();
    try {
      await this._hass.callService("switch", turnOn ? "turn_on" : "turn_off", { entity_id: entity });
    } catch (error) {
      this.dispatchEvent(new CustomEvent("hass-notification", {
        detail: { message: "自動控制" + (turnOn ? "啟用" : "停用") + "失敗：" + (error && error.message ? error.message : error) },
        bubbles: true, composed: true,
      }));
    } finally {
      this._autoPending = false;
      this._render();
    }
  }
  _renderAswConfirm() {
    const c = this._confirmAutoOff;
    if (!c) return "";
    return (
      '<div class="auto-confirm-overlay">' +
      '<div class="auto-confirm-backdrop" data-asw-cancel="1"></div>' +
      '<div class="auto-confirm-dialog" role="dialog" aria-modal="true" aria-label="關閉自動控制確認">' +
      "<h3>關閉自動控制？</h3>" +
      "<p>【" + esc(c.label) + "】的自動控制將關閉：規則命中仍會記錄，但不會驅動設備（控制軌暫停）；研判軌不受影響。</p>" +
      "<p>重新開啟後不會立即驅動——下次評估才接手。</p>" +
      '<div class="scope">⚠ ' + esc(c.entity) + "</div>" +
      '<div class="auto-confirm-actions">' +
      '<button type="button" class="confirm-off" data-asw-confirm="1">確認關閉</button>' +
      '<button type="button" data-asw-cancel="1">取消</button>' +
      "</div></div></div>"
    );
  }

  // ---- v0.29.0 (option B): entity-group member map via WS (read-only) ----
  // The engine keeps entity groups in its own store (not in any sensor
  // state), so the card fetches them itself: discover the engine's config
  // entries, then entity_groups_list per entry. Cached on the instance;
  // refreshed when the 命中紀錄 page opens. Every failure path is silent —
  // without the map the card degrades to direct-target matching only.
  async _loadEgMap() {
    const conn = this._hass && this._hass.connection;
    if (!conn || this._egLoading) return;
    this._egLoading = true;
    const maps = {};
    try {
      let entries = [];
      try {
        entries = await conn.sendMessagePromise({ type: "config_entries/get", domain: "uninus_greenhouse_rule_engine" });
      } catch (_) {
        try {
          entries = await conn.sendMessagePromise({ type: "config_entries/get" });
        } catch (_) {
          entries = [];
        }
      }
      for (const e of Array.isArray(entries) ? entries : []) {
        if (!e || !e.entry_id) continue;
        if (e.domain && e.domain !== "uninus_greenhouse_rule_engine") continue;
        try {
          const r = await conn.sendMessagePromise({ type: "uninus_greenhouse_rule_engine/entity_groups_list", entry_id: e.entry_id });
          for (const g of (r && Array.isArray(r.entity_groups) ? r.entity_groups : [])) {
            if (g && g.id) maps[g.id] = { name: g.name || "", members: Array.isArray(g.members) ? g.members : [] };
          }
        } catch (_) { /* entry not reachable (non-admin?) — skip */ }
      }
    } catch (_) {
      /* keep whatever was collected (possibly empty) */
    }
    this._egLoading = false;
    this._egMap = maps;
    this._requestRender(); // reflect member names/counts once data lands (gesture-deferred)
  }

  _rollupLabel(entityId) {
    const r = ((this._vm && this._vm.rollups) || []).find((x) => x.id === entityId);
    return r ? r.label : null;
  }

  // Full action row for the 命中紀錄 page: cover kinds in Chinese, entity-group
  // actions resolved through _egMap (members labelled with this card's roll-up
  // names where possible).
  _engActHTML(a) {
    if (!a) return "";
    const verb = { cover_open: "開啟", cover_close: "關閉", cover_stop: "停止", cover_set_position: "設定位置" }[a.kind] || a.kind;
    const status = a.status === "record-only" ? "（僅記錄）" : a.status === "executed" ? "（已執行）" : a.status === "failed" ? "（失敗）" : a.status === "skipped" ? "（跳過）" : "";
    if (a.target) return "動作：" + verb + " → " + esc(a.target) + status;
    if (a.group) {
      const g = this._egMap && this._egMap[a.group];
      const members = g && Array.isArray(g.members) ? g.members.map((m) => this._rollupLabel(m) || m) : [];
      return "動作：" + verb + ' → 實體群組「' + esc(g && g.name ? g.name : a.group) + '」' + (members.length ? "（" + esc(members.join("、")) + "）" : "") + status;
    }
    return "動作：" + verb + status;
  }

  // Compact action text for the rules drawer's slim rows.
  _engActShort(acts) {
    return (acts || []).map((a) => {
      if (!a) return "";
      const verb = { cover_open: "開啟", cover_close: "關閉", cover_stop: "停止", cover_set_position: "設定" }[a.kind] || a.kind;
      if (a.target) return verb + " " + (this._rollupLabel(a.target) || a.target);
      if (a.group) {
        const g = this._egMap && this._egMap[a.group];
        return verb + " " + (g && g.name ? "群組「" + g.name + "」(" + ((g.members || []).length) + ")" : "群組 " + a.group);
      }
      return verb;
    }).filter(Boolean).join("；");
  }

  // Plain-language reason for the FIRST unmet condition snapshot (slim rows).
  _condReason(snaps) {
    const bad = (snaps || []).find((c) => c && !c.matched);
    if (!bad) return "";
    const k = String(bad.sensor || "").replace(/^(sensor|input_number|number|binary_sensor)\./, "") || "條件";
    if (bad.kind === "state") return k + " 最近評估 " + (bad.current == null ? "—" : bad.current) + "（需「" + (bad.value == null ? "—" : bad.value) + "」）";
    if (bad.kind === "band") return k + " 最近評估 " + (bad.current == null ? "—" : bad.current) + "（區間 " + (bad.low == null ? "—" : bad.low) + "–" + (bad.high == null ? "—" : bad.high) + "）";
    return k + " 最近評估 " + (bad.current == null ? "—" : bad.current) + "（門檻 " + (OP_SYMBOL[bad.op] || bad.op || "?") + " " + (bad.resolved == null ? "—" : bad.resolved) + "）";
  }

  _render() {
    if (!this._cardEl) return;
    this._pendingRender = false; // any render (direct or flushed) satisfies a deferred request
    const inEditor = this._inCardEditor();
    if (inEditor && !this._restored) {
      // First render of this editor-preview instance: hui-dialog-edit-card rebuilds
      // the card on every config-changed, wiping instance fields. Resume the
      // transient view state (drawers, selected side) from the shared EDIT_STATE.
      // Skip the DOM capture this once — the fresh DOM is empty/closed and would
      // clobber the resumed state.
      this._rulesOpen = EDIT_STATE.rulesOpen;
      this._hitPage = EDIT_STATE.hitPage;
      this._selRollup = EDIT_STATE.selRollup;
      this._restored = true;
    } else {
      // Preserve transient drawer open/closed state before innerHTML is rebuilt.
      // The <details> toggle event is async and can be lost between frequent hass
      // re-renders, so read the live DOM state here instead of relying on it.
      const prevRules = this._cardEl.querySelector('[data-drawer="rules"]');
      if (prevRules) this._rulesOpen = prevRules.open;
    }
    // Write editor-scoped view state back to EDIT_STATE so a re-created preview
    // card can resume it (above). Dashboard cards (inEditor false) never touch it.
    if (inEditor) {
      EDIT_STATE.rulesOpen = this._rulesOpen;
      EDIT_STATE.hitPage = this._hitPage;
      EDIT_STATE.selRollup = this._selRollup;
    }
    const vm = resolveRollup(this._hass, this._config, this._egMap);
    this._vm = vm;
    const level = this._config.level;
    const themeClass = this._resolveThemeClass();
    // v0.29.0: the 命中紀錄 page replaces the whole body (the header stays);
    // it needs the engine layer, so fall back to the main view when absent.
    const onHitPage = this._hitPage && !!(vm.engine && vm.engine.present);
    const mainBody =
      this._verdict(vm, level) +
      this._layoutBar() +
      '<div class="plan-scroll"><div class="plan-wide">' + this._plan(vm, level) + '</div><div class="plan-compact">' + this._planCompact(vm, level) + "</div></div>" +
      '<div class="side-tip" aria-hidden="true"></div>' +
      this._detail(vm, level) +
      (this._config.show_rules ? this._rules(level) : "");
    const markup =
      this._header(vm, level) +
      (onHitPage ? this._hitPageBody(vm) : mainBody) +
      this._renderAswConfirm();
    // v0.31.3 diff-skip: a live dashboard pushes hass several times a second
    // and most pushes leave this card's output byte-identical. The className /
    // style-var assignments below are idempotent and cheap, but the innerHTML
    // assignment tears down and re-creates every node — wasted work at best,
    // and on iOS an aborted scroll gesture at worst. Apply the cheap always-on
    // bits first, then skip the teardown when the markup did not change.
    this._cardEl.className = "causal-card " + themeClass;
    // User-customizable strip colors: open = fill, close = track. Empty/invalid →
    // fall back to the theme defaults defined as --strip-open/--strip-close above.
    const hexOk = /^#[0-9a-fA-F]{3,8}$/;
    const oc = String(this._config.open_color ?? "").trim();
    const cc = String(this._config.close_color ?? "").trim();
    if (hexOk.test(oc)) this._cardEl.style.setProperty("--strip-open", oc);
    else this._cardEl.style.removeProperty("--strip-open");
    if (hexOk.test(cc)) this._cardEl.style.setProperty("--strip-close", cc);
    else this._cardEl.style.removeProperty("--strip-close");
    // v0.30.0: font-scale levels for the verdict banner (--vf-k) and the
    // 命中紀錄 page (--hf-k); every size inside those blocks multiplies by them.
    this._cardEl.style.setProperty("--vf-k", String(FONT_LEVELS[this._config.verdict_font] || 1));
    this._cardEl.style.setProperty("--hf-k", String(FONT_LEVELS[this._config.hit_font] || 1));
    // v0.31.3 diff-skip gate: the DOM already shows exactly this markup — skip
    // the teardown, the re-wire (the listeners live on the surviving nodes) and
    // the tip re-show (the tip was not wiped).
    if (markup === this._lastMarkup) return;
    this._lastMarkup = markup;
    // v0.31.4 scroll-neutral rebuild: measured on the farm instance (12
    // rebuilds / 61s: 10 height-neutral, 1 verdict-banner re-wrap of +31px),
    // a height-changing rebuild shifts everything below the card and NO engine
    // compensates (scrollTop untouched, no scroll event) — on iOS WKWebView
    // that reads as the page snapping back. When the card's top sits above the
    // viewport top (scrolled past, or straddling the edge), shift scrollTop by
    // the height delta so content below stays visually stable. A card fully
    // inside the viewport is left alone: the user is looking at it, and sliding
    // it would be worse than the honest reflow. Height-neutral rebuilds (the
    // majority) never touch scroll.
    const se = document.scrollingElement || document.documentElement;
    const syBefore = se.scrollTop;
    const hBefore = this._cardEl.offsetHeight;
    const topBefore = this._cardEl.getBoundingClientRect().top;
    this._cardEl.innerHTML = markup;
    const dh = this._cardEl.offsetHeight - hBefore;
    if (dh !== 0 && topBefore < 0) se.scrollTop = syBefore + dh;
    this._wire();
    // A live dashboard pushes hass updates several times a second; each one re-renders
    // and wipes the transient tooltip, which read as constant flicker. Re-show the tip
    // for the roll-up still hovered/focused (tracked in _hoverRollup) right after
    // re-wiring, with the fade suppressed so it reappears instantly instead of re-fading.
    if (this._hoverRollup && this._config.hover_reasons !== false) {
      const hits = this._cardEl.querySelectorAll('[data-rollup="' + this._hoverRollup + '"] .strip-hit');
      for (const h of hits) {
        const plan = h.closest(".plan-wide, .plan-compact");
        if (plan && getComputedStyle(plan).display !== "none") {
          const tip = this._cardEl.querySelector(".side-tip");
          if (tip) tip.style.transition = "none";
          this._showSideTip(this._hoverRollup, h);
          if (tip) { void tip.offsetWidth; tip.style.transition = ""; }
          break;
        }
      }
    }
  }

  _wire() {
    this._cardEl.querySelectorAll("[data-side]").forEach((g) => {
      const hit = g.querySelector(".strip-hit");
      if (!hit) return;
      const rollupKey = g.dataset.rollup;
      const act = () => {
        this._selRollup = this._selRollup === rollupKey ? null : rollupKey;
        this._render();
      };
      hit.addEventListener("click", act);
      hit.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); }
      });
      if (this._config.hover_reasons !== false) {
        hit.addEventListener("mouseenter", () => { this._hoverRollup = rollupKey; this._showSideTip(rollupKey, hit); });
        hit.addEventListener("mouseleave", () => { this._hoverRollup = null; this._hideSideTip(); });
        hit.addEventListener("focus", () => { this._hoverRollup = rollupKey; this._showSideTip(rollupKey, hit); });
        hit.addEventListener("blur", () => { this._hoverRollup = null; this._hideSideTip(); });
      }
    });
    // layout toolbar (card editor only)
    this._cardEl.querySelectorAll("[data-lb]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.lb;
        if (act === "toggle") { EDIT_STATE.mode = !EDIT_STATE.mode; this._editMode = EDIT_STATE.mode; }
        else if (act === "lock") { EDIT_STATE.locked = !EDIT_STATE.locked; this._locked = EDIT_STATE.locked; }
        this._render();
      });
    });
    // v0.27.0 auto-control switch pills + off-confirmation dialog
    this._cardEl.querySelectorAll("[data-asw]").forEach((btn) => {
      btn.addEventListener("click", () => this._onAswClick(btn.dataset.asw));
    });
    const aswConfirm = this._cardEl.querySelector("[data-asw-confirm]");
    if (aswConfirm) aswConfirm.addEventListener("click", () => this._commitAswOff());
    this._cardEl.querySelectorAll("[data-asw-cancel]").forEach((el) => {
      el.addEventListener("click", () => { this._confirmAutoOff = null; this._render(); });
    });
    // Eagerly mirror drawer state into EDIT_STATE (editor only) so a preview
    // re-creation on config-changed can resume it even if no hass re-render
    // happened in between (e.g. drawer opened, then a chip dragged right away).
    // The toggle event is async but runs before any later user action.
    if (this._inCardEditor()) {
      this._cardEl.querySelectorAll("[data-drawer]").forEach((d) => {
        d.addEventListener("toggle", () => {
          if (d.dataset.drawer === "rules") EDIT_STATE.rulesOpen = d.open;
        });
      });
    }
    // v0.29.0: 命中紀錄 page toggle + chunked expansions (state lives on
    // instance fields — survives the whole-innerHTML rebuild every hass push)
    this._cardEl.querySelectorAll("[data-hitpage]").forEach((b) => {
      b.addEventListener("click", () => {
        this._hitPage = !this._hitPage;
        if (this._hitPage) this._loadEgMap(); // refresh members when the page opens (silent on failure)
        this._render();
      });
    });
    this._cardEl.querySelectorAll("[data-hitmore]").forEach((b) => {
      b.addEventListener("click", () => { this._hitLiveShown += 10; this._render(); });
    });
    this._cardEl.querySelectorAll("[data-hitless]").forEach((b) => {
      b.addEventListener("click", () => { this._hitLiveShown = 5; this._render(); });
    });
    this._cardEl.querySelectorAll("[data-rulesmore]").forEach((b) => {
      b.addEventListener("click", () => { this._rulesShown += 10; this._render(); });
    });
    this._cardEl.querySelectorAll("[data-rulesless]").forEach((b) => {
      b.addEventListener("click", () => { this._rulesShown = 3; this._render(); });
    });
    // sensor-station chip drag (editor + edit-mode + unlocked only)
    if (this._editMode && this._inCardEditor() && !this._locked) this._wireDrag();
  }

  _wireDrag() {
    this._cardEl.querySelectorAll("[data-zone],[data-out]").forEach((g) => {
      g.classList.add("zone-drag");
      g.addEventListener("pointerdown", (e) => this._dragStart(e, g));
    });
  }

  // Pointer-drag a chip: optimistic transform while moving, then normalise the
  // drop position against the greenhouse rect and persist via config-changed.
  _dragStart(e, g) {
    if (e.isPrimary === false) return;
    const svg = g.closest("svg");
    const isOut = g.dataset.out != null;
    const idx = isOut ? -1 : +g.dataset.zone;
    if (!svg || (!isOut && !isFinite(idx))) return;
    e.preventDefault();
    this._dragging = true; // suppress hass-driven re-renders for the drag duration
    // Keep pointer events flowing to this chip even if the pointer leaves it or
    // the window (capture is safe here: _dragging prevents the chip from being
    // re-rendered/destroyed mid-drag). Events still bubble to the document
    // listeners below.
    try { g.setPointerCapture(e.pointerId); } catch (_) {}
    const toSvg = (cx, cy) => {
      const pt = svg.createSVGPoint();
      pt.x = cx; pt.y = cy;
      const ctm = svg.getScreenCTM();
      const r = ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
      return { x: r.x, y: r.y };
    };
    const rect = g.querySelector("rect.zone-chip");
    const ox = rect ? +rect.getAttribute("x") : 0;
    const oy = rect ? +rect.getAttribute("y") : 0;
    const cw = rect ? +rect.getAttribute("width") : 140;
    const chh = rect ? +rect.getAttribute("height") : ZONE_CHIP_H;
    const start = toSvg(e.clientX, e.clientY);
    // Listeners on document (not the chip): robust even if the pointer leaves the
    // chip, and guaranteed to fire so _dragging is always cleared on release.
    const move = (ev) => {
      const p = toSvg(ev.clientX, ev.clientY);
      g.setAttribute("transform", "translate(" + (p.x - start.x) + "," + (p.y - start.y) + ")");
    };
    const up = (ev) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      try { g.releasePointerCapture(ev.pointerId); } catch (_) {}
      this._dragging = false;
      const p = toSvg(ev.clientX, ev.clientY);
      const nx = ox + (p.x - start.x), ny = oy + (p.y - start.y);
      if (isOut) {
        // Outdoor chip: normalise against the plan viewBox so it can sit anywhere
        // in the plan (incl. the margin corners), clamped inside the viewBox.
        const vb = (svg.getAttribute("viewBox") || "0 0 780 512").split(/[\s,]+/).map(Number);
        const vbW = vb[2] || 780, vbH = vb[3] || 512;
        const clampX = Math.max(0, (vbW - cw) / vbW);
        const clampY = Math.max(0, (vbH - chh) / vbH);
        this._commitOut(Math.max(0, Math.min(clampX, nx / vbW)), Math.max(0, Math.min(clampY, ny / vbH)));
        return;
      }
      const GHr = this._planGreenhouse(svg);
      const clampX = Math.max(0, (GHr.w - cw) / GHr.w);
      const clampY = Math.max(0, (GHr.h - chh) / GHr.h);
      const cpx = Math.max(0, Math.min(clampX, (nx - GHr.x) / GHr.w));
      const cpy = Math.max(0, Math.min(clampY, (ny - GHr.y) / GHr.h));
      const zones = this._config.zones.map((z, i) => (i === idx ? { ...z, px: cpx, py: cpy } : z));
      this._commitZones(zones);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  }

  _planGreenhouse(svg) {
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    return vb[2] === 530 ? GHc : GH; // compact plan viewBox width is 530
  }

  _header(vm, level) {
    const title = this._config.title == null ? textDefaults(level).title : this._config.title;
    const sub = (vm.snapshot ? vm.snapshot + " 快照 · " : "即時 · ") + (level === "up" ? "屋簷側 4 面" : level === "down" ? "側牆 4 面" : "屋簷＋側牆 4 面");
    // Engine status pill (v0.25.0): only when engine sensors are present;
    // counts are deduplicated by rule id (one rule may target several covers).
    const engPill = (() => {
      const eng = vm.engine;
      if (!eng || !eng.present) return "";
      const seen = new Map();
      for (const slot of Object.values(eng.byRollup)) for (const r of slot.rules || []) if (!seen.has(r.id)) seen.set(r.id, r);
      if (!seen.size) return "";
      const matched = [...seen.values()].filter((r) => r.matched).length;
      const warn = Object.values(eng.byRollup).some((slot) => (slot.faults || []).length);
      // v0.29.1: the pill IS the 命中紀錄 toggle button (user: no separate button —
      // just add the ▸ affordance). Active state flips to ◀ 返回 + green tint.
      const on = this._hitPage;
      return '<button type="button" class="hp engine' + (warn ? " warn" : "") + (on ? " on" : "") + '" data-hitpage="1"' +
        ' aria-pressed="' + (on ? "true" : "false") + '"' +
        ' title="' + (on ? "返回主 view" : "開啟命中紀錄頁：目前命中（live）＋歷史 fired 記錄") + '">' +
        "引擎 " + matched + "/" + seen.size + " 命中" + (warn ? " · 故障" : "") + (eng.actuationEnabled === false ? " · 僅記錄" : "") +
        (on ? " ◀ 返回" : " ▸") + "</button>";
    })();
    return (
      '<div class="hdr"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="3" rx="1"/><path d="M6 6.5v8.5h12V6.5"/><path d="M6 9.5h12M6 12.5h12"/><path d="M12 15v3.4"/><circle cx="12" cy="19.6" r="1.1"/></svg>' +
      "<div><div class=\"title\">" + esc(title) + '</div><div class="sub">' + esc(sub) + "</div></div>" +
      '<span class="pills">' + this._aswPills(vm) + engPill + '</span></div>'
    );
  }


  _verdict(vm, level) {
    const one = (lv) => {
      const v = computeVerdict(lv, vm);
      const ico = v.st === "blocked" ? "⛔" : v.st === "partial" ? "⚠" : "✅";
      const cls = v.st === "ok" ? "ok" : v.st === "partial" ? "partial" : "";
      const tag = level === "both" ? '<span class="v-tag">' + (lv === "up" ? "上捲揚" : "下捲揚") + "</span>" : "";
      // v0.30.0: in the ok state every pill renders in the unified green
      // "pass" style (the banner + ✅ already carry the state; category colors
      // stay for blocked/partial, where they mark the blocking gate). Pills may
      // carry a hover title (e.g. the windward pill's strong-wind target note).
      const pass = v.st === "ok";
      const pills = (v.pills || []).map((x) => '<span class="vpill ' + (pass ? "p-pass" : "p-" + esc(x.type || "wind")) + '"' + (x.title ? ' title="' + esc(x.title) + '"' : "") + ">" + (x.k ? "<b>" + esc(x.k) + "</b> " : "") + esc(x.t) + "</span>").join("");
      // v0.31.0 (方案乙): two-line banner — the engine's CURRENT matched rules
      // synthesize the main line (引擎判斷：…); the environmental verdict drops
      // to a 輔助研判 sub-line. No engine → the classic single-line banner.
      const syn = engineVerdictSynthesis(vm, this._egMap, lv);
      if (!syn.present) {
        // v0.30.2: manual-mode annotation — advisory only when nothing drives.
        const note = manualMode(vm)
          ? '<span class="vpill p-manual" title="手動模式（automation 未開啟）：裁決僅供判斷，不會自動驅動設備">只判斷</span>'
          : "";
        return '<div class="verdict ' + cls + '"><div class="v-head">' + ico + " " + tag + esc(v.head) + "</div>" + pills + note + "</div>";
      }
      const mainCls = syn.conflict ? "conflict" : syn.matched ? "hit" : "none";
      return '<div class="verdict2">' +
        '<div class="v-main ' + mainCls + '">' + tag + "引擎判斷：" + esc(syn.text) + "</div>" +
        '<div class="v-sub">輔助研判：<span class="v-env ' + cls + '">' + ico + " " + esc(v.head) + "</span> " + pills + "</div>" +
        "</div>";
    };
    return level === "both" ? one("up") + one("down") : one(level);
  }

  // v0.28.0: the "inferred" branch was dead code — prov is always "unknown"
  // since the v0.24.0 decoupling; engine records never rewrite provenance.
  _provBadge(extra) {
    const a = extra ? " " + extra : "";
    return '<tspan fill="var(--sec)"' + a + ">無法推定</tspan>";
  }

  // Roll-ups assigned to one side+level, in the user's order. Drives the
  // multi-strip plan rendering (one strip segment per roll-up).
  _rollupsFor(vm, side, level) {
    return (vm.rollups || []).filter((r) => r.side === side && r.level === level).sort((a, b) => a.order - b.order);
  }

  // Draw every roll-up assigned to (side, level) along a horizontal (N/S) edge.
  // `solid` = this level is the card's active level (full colour); otherwise it is
  // the other level, drawn faint. One roll-up keeps the classic single-strip look
  // (name centred, position + provenance to the right); several become one segment
  // per roll-up along the edge, ordered by the user's drag order.
  _hStrip(vm, level, side, x, y, w, solid, labelSide, compact, shiftX) {
    const rlist = this._rollupsFor(vm, side, level);
    if (!rlist.length) return "";
    if (rlist.length === 1) return this._hStripOne(vm, rlist[0], x, y, w, solid, labelSide, compact, true, shiftX || null);
    const gap = 5;
    const segW = (w - gap * (rlist.length - 1)) / rlist.length;
    return rlist.map((r, i) => this._hStripOne(vm, r, x + i * (segW + gap), y, segW, solid, labelSide, compact, false)).join("");
  }
  _hStripOne(vm, r, x, y, w, solid, labelSide, compact, single, shiftX) {
    const c = r;
    if (!solid) {
      return (
        '<g aria-hidden="true"><rect class="strip-ghost" x="' + x + '" y="' + y + '" width="' + w + '" height="' + ST + '" rx="3"/>' +
        (compact || w < 60 ? "" : '<text class="ghost-lbl" x="' + (shiftX != null ? shiftX : x + w / 2) + '" y="' + (labelSide === "above" ? y - 4 : y + ST + 10) + '" text-anchor="' + (shiftX != null ? "end" : "middle") + '">' + esc(c.name) + "（" + (c.pos === null ? "—" : c.pos + "%") + "）</text>") + "</g>"
      );
    }
    const posTxt = c.pos === null ? "—" : c.pos + "%";
    const fillW = c.pos === null ? 0 : (Math.max(0, Math.min(100, c.pos)) / 100) * w;
    const aria = c.name + "捲揚 " + posTxt + " " + (c.state === "open" ? "已開啟" : "已關閉") + "，點擊查看因果";
    const track =
      '<rect class="strip-hit" role="button" tabindex="0" aria-label="' + esc(aria) + '" x="' + (x - 3) + '" y="' + (y - 12) + '" width="' + (w + 6) + '" height="' + (ST + 24) + '" rx="4">' + (this._config.hover_reasons === false ? "<title>" + esc(aria) + "</title>" : "") + "</rect>" +
      '<rect class="strip-track" x="' + x + '" y="' + y + '" width="' + w + '" height="' + ST + '" rx="3"/>' +
      (fillW > 0 ? '<rect class="strip-fill" x="' + x + '" y="' + y + '" width="' + fillW.toFixed(1) + '" height="' + ST + '" rx="3" style="fill:var(--strip-open)"/>' : "") +
      '<rect class="strip-frame" x="' + (x - 2) + '" y="' + (y - 2) + '" width="' + (w + 4) + '" height="' + (ST + 4) + '" rx="4"/>';
    if (single) {
      // v0.14.0: ONE combined label — name + position + provenance centred
      // above/below the strip (the N/S counterpart of the E/W edges, where the
      // three pieces sit stacked together). The right-end pos/meta texts are gone.
      // v0.15.0: shiftX (N/S-wind avoidance) anchors the label's END 25px left
      // of the arrow axis instead of centring it over the strip.
      // v0.15.1: the pos/prov tspans carry the SAME sizes as the E/W stack
      // (.strip-pos 13px/700/sec colour; prov 12px/700 + state colour) — the
      // plain combined line used to inherit .strip-lbl's 15px/800 for all parts.
      const cy = labelSide === "above" ? y - 5 : y + ST + 12;
      const lxl = shiftX != null ? shiftX : x + w / 2;
      const lan = shiftX != null ? "end" : "middle";
      return (
        '<g data-side="' + r.side + '" data-rollup="' + r.key + '">' + track +
        '<text class="strip-lbl" x="' + lxl + '" y="' + cy + '" text-anchor="' + lan + '">' + esc(c.name) + ' <tspan class="strip-pos">' + posTxt + '</tspan> ' + this._provBadge('font-size="12" font-weight="700"') + "</text></g>"
      );
    }
    // Multi-segment: give each roll-up the SAME full label as the single-strip case
    // (name + position + provenance) centred on its own segment — a split face used
    // to show bare names, dropping the %/prov the unsplit faces carry.
    const showTxt = w >= 44;
    const mcy = labelSide === "above" ? y - 5 : y + ST + 12;
    return (
      '<g data-side="' + r.side + '" data-rollup="' + r.key + '">' + track +
      (showTxt ? '<text class="strip-lbl" x="' + (x + w / 2) + '" y="' + mcy + '" text-anchor="middle">' + esc(c.name) + ' <tspan class="strip-pos">' + posTxt + '</tspan> ' + this._provBadge('font-size="12" font-weight="700"') + "</text>" : "") +
      "</g>"
    );
  }

  // Vertical (E/W) counterpart of _hStrip: N roll-ups become N segments stacked
  // along the edge, in order. One roll-up keeps the classic single-strip look.
  _vStrip(vm, level, side, x, y, h, solid, labelSide, compact, shiftY) {
    const rlist = this._rollupsFor(vm, side, level);
    if (!rlist.length) return "";
    if (rlist.length === 1) return this._vStripOne(vm, rlist[0], x, y, h, solid, labelSide, compact, true, shiftY || null);
    const gap = 5;
    const segH = (h - gap * (rlist.length - 1)) / rlist.length;
    return rlist.map((r, i) => this._vStripOne(vm, r, x, y + i * (segH + gap), segH, solid, labelSide, compact, false)).join("");
  }
  _vStripOne(vm, r, x, y, h, solid, labelSide, compact, single, shiftY) {
    const c = r;
    if (!solid) {
      return (
        '<g aria-hidden="true"><rect class="strip-ghost" x="' + x + '" y="' + y + '" width="' + ST + '" height="' + h + '" rx="3"/>' +
        (compact || h < 40 ? "" : '<text class="ghost-lbl" x="' + (labelSide === "left" ? x - 5 : x + ST + 5) + '" y="' + (y + h / 2 + (shiftY || 0)) + '" text-anchor="' + (labelSide === "left" ? "end" : "start") + '" dominant-baseline="middle">' + esc(c.name) + " " + (c.pos === null ? "—" : c.pos + "%") + "</text>") + "</g>"
      );
    }
    const posTxt = c.pos === null ? "—" : c.pos + "%";
    const fillH = c.pos === null ? 0 : (Math.max(0, Math.min(100, c.pos)) / 100) * h;
    const anchor = labelSide === "left" ? "end" : "start";
    const lx = labelSide === "left" ? x - 6 : x + ST + 6;
    const aria = c.name + "捲揚 " + posTxt + " " + (c.state === "open" ? "已開啟" : "已關閉") + "，點擊查看因果";
    const track =
      '<rect class="strip-hit" role="button" tabindex="0" aria-label="' + esc(aria) + '" x="' + (x - 12) + '" y="' + (y - 3) + '" width="' + (ST + 24) + '" height="' + (h + 6) + '" rx="4">' + (this._config.hover_reasons === false ? "<title>" + esc(aria) + "</title>" : "") + "</rect>" +
      '<rect class="strip-track" x="' + x + '" y="' + y + '" width="' + ST + '" height="' + h + '" rx="3"/>' +
      (fillH > 0 ? '<rect class="strip-fill" x="' + x + '" y="' + y + '" width="' + ST + '" height="' + fillH.toFixed(1) + '" rx="3" style="fill:var(--strip-open)"/>' : "") +
      '<rect class="strip-frame" x="' + (x - 2) + '" y="' + (y - 2) + '" width="' + (ST + 4) + '" height="' + (h + 4) + '" rx="4"/>';
    if (single) {
      // v0.15.5: the compact E/W stack now matches the wide layout — full
      // name/pos/prov centred on the strip with the same E/W-wind avoidance
      // shift (user: 寬版的避讓規則在窄版要一體適用). The old compact
      // "name at strip top, omit pos/meta" freed mid-height for the arrow but
      // dropped the info. The prov font drops to 10px in compact only:
      // 無法推定 measures 50.6px at 12px and the 530-wide viewBox leaves ~43px
      // outside the E/W strips, so 12px would clip at the edge (10px = 42.2px).
      const dy = shiftY == null ? 0 : shiftY;
      const lblY = y + h / 2 - 6 + dy;
      return (
        '<g data-side="' + r.side + '" data-rollup="' + r.key + '">' + track +
        '<text class="strip-lbl" x="' + lx + '" y="' + lblY + '" text-anchor="' + anchor + '">' + esc(c.name) + "</text>" +
        '<text class="strip-pos" x="' + lx + '" y="' + (y + h / 2 + 7 + dy) + '" text-anchor="' + anchor + '">' + posTxt + "</text>" +
        '<text class="strip-meta" x="' + lx + '" y="' + (y + h / 2 + 19 + dy) + '" text-anchor="' + anchor + '"' + (compact ? ' style="font-size:10px"' : '') + '>' + this._provBadge() + "</text></g>"
      );
    }
    // Multi-segment: full name/pos/prov stack per segment (same as the single case),
    // centred on the segment.
    const showTxt = h >= 40;
    const mly = y + h / 2 - 6;
    return (
      '<g data-side="' + r.side + '" data-rollup="' + r.key + '">' + track +
      (showTxt
        ? '<text class="strip-lbl" x="' + lx + '" y="' + mly + '" text-anchor="' + anchor + '">' + esc(c.name) + "</text>" +
          '<text class="strip-pos" x="' + lx + '" y="' + (y + h / 2 + 7) + '" text-anchor="' + anchor + '">' + posTxt + "</text>" +
          '<text class="strip-meta" x="' + lx + '" y="' + (y + h / 2 + 19) + '" text-anchor="' + anchor + '"' + (compact ? ' style="font-size:10px"' : "") + ">" + this._provBadge() + "</text>"
        : "") +
      "</g>"
    );
  }

  // Resolve a chip's [x,y]: drag-placed px/py (normalised, clamped into the
  // greenhouse) when present, else the default anchor slot for this index.
  _zonePos(z, i, anchors, G, cw) {
    if (z.px != null && z.py != null) {
      const clampX = Math.max(0, (G.w - cw) / G.w);
      const clampY = Math.max(0, (G.h - ZONE_CHIP_H) / G.h);
      const px = Math.max(0, Math.min(clampX, z.px));
      const py = Math.max(0, Math.min(clampY, z.py));
      return [G.x + px * G.w, G.y + py * G.h];
    }
    return anchors[i] || anchors[anchors.length - 1];
  }

  // Illuminance text for a zone (shared by chip rendering and width sizing).
  _luxText(z) {
    return z.lux == null ? "" : (z.lux >= 1000 ? (z.lux / 1000).toFixed(1).replace(/\.0$/, "") + "k" : Math.round(z.lux)) + " lx";
  }

  // Rough rendered-width estimate (SVG units) for chip sizing: CJK/fullwidth
  // glyphs ~= fontSize, latin/digit/ascii ~= 0.56*fontSize, space ~= 0.3*. Slightly
  // conservative so a chip never clips its content.
  _estTextW(str, fontSize, bold) {
    let w = 0;
    const s = String(str == null ? "" : str);
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c >= 0x2e80) w += fontSize;
      else if (ch === " ") w += fontSize * 0.3;
      else w += fontSize * 0.56;
    }
    return w * (bold ? 1.06 : 1);
  }

  // Content-adaptive chip width: hug the label row (label + optional lux) and the
  // value row (temp pill + humidity) instead of a fixed width, so the box scales
  // with the amount of data shown.
  _chipWidth(z) {
    const lux = this._luxText(z);
    const labelW = this._estTextW(z.label, 15, true);
    const humW = this._estTextW(z.h == null ? "—" : z.h + "%", 12.5, false);
    let w = 65 + humW; // value row: 7 + 44 (pill) + 6 + humidity + 8 right pad
    w = Math.max(w, 18 + labelW); // label row (no lux): 9 left + label + 9 right
    if (lux) w = Math.max(w, 26 + labelW + this._estTextW(lux, 10.5, false)); // label + gap + lux
    return Math.round(Math.max(w, 88));
  }

  _zoneChip(vm, level, x, y, w, z, i) {
    // null (→ neutral gray pill) whenever the gate can't be judged: "both" level,
    // no reading, or the threshold isn't set. Only a real comparison yields green/red.
    const thv = level === "up" ? vm.th.upLow : vm.th.s1Low;
    const gateOk = level === "both" || z.t === null || thv === null ? null : z.t >= thv;
    const col = gateOk === null ? "var(--sec)" : gateOk ? "var(--green)" : "var(--red)";
    // Illuminance (lux): neutral, value-only; shown top-right of the chip.
    const lux = this._luxText(z);
    return (
      '<g' + (i == null ? "" : ' data-zone="' + i + '"') + '><rect class="zone-chip" x="' + x + '" y="' + y + '" width="' + w + '" height="' + ZONE_CHIP_H + '" rx="8"/>' +
      '<text class="zone-t" x="' + (x + 9) + '" y="' + (y + 15) + '">' + esc(z.label) + "</text>" +
      (lux ? '<text class="zone-v" x="' + (x + w - 7) + '" y="' + (y + 15) + '" text-anchor="end" fill="var(--sec)" style="font-size:10.5px">' + lux + "</text>" : "") +
      '<rect x="' + (x + 7) + '" y="' + (y + 18) + '" width="44" height="15" rx="7.5" fill="' + col + '"/>' +
      '<text x="' + (x + 29) + '" y="' + (y + 29) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:12px;font-weight:800">' + (z.t === null ? "—" : z.t + "°C") + "</text>" +
      '<text class="zone-v" x="' + (x + 57) + '" y="' + (y + 29) + '" fill="var(--sec)">' + (z.h === null ? "—" : z.h + "%") + "</text></g>"
    );
  }

  // Outdoor station chip — minimal and icon-free (v0.13.0): 戶外站 label +
  // rain badge on line 1, temp·humidity on line 2; zone-chip footprint. Badge
  // colours follow the zone-chip temperature-pill rule: green = rain gate
  // passes (沒下雨), red = gate blocks (下雨中). Amber ⚠ = the 下雨狀態
  // toggle disagrees with the rain sensor.
  _outChip(vm, raining, x, y) {
    const BW = 48;
    return (
      '<g data-out="1"><rect class="zone-chip" x="' + x + '" y="' + y + '" width="' + OUT_W + '" height="' + OUT_H + '" rx="8"/>' +
        '<text class="wx-t" x="' + (x + 9) + '" y="' + (y + 15) + '">戶外站</text>' +
        '<rect x="' + (x + OUT_W - 7 - BW) + '" y="' + (y + 4) + '" width="' + BW + '" height="15" rx="7.5" fill="' + (raining ? "var(--red)" : "var(--green)") + '"/>' +
        '<text x="' + (x + OUT_W - 7 - BW / 2) + '" y="' + (y + 15) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:12px;font-weight:800">' + (raining ? "下雨中" : "沒下雨") + "</text>" +
        '<text class="wx-s" x="' + (x + 9) + '" y="' + (y + 33) + '">' + (vm.out.t === null ? "—" : vm.out.t + "°C") + " · " + (vm.out.h === null ? "—" : vm.out.h + "%") + "</text>" +
        (vm.rain.mismatch ? '<text x="' + (x + OUT_W - 7) + '" y="' + (y + 33) + '" text-anchor="end" fill="var(--amber)" style="font-size:10px;font-weight:800">⚠</text>' : "") + "</g>"
    );
  }
  _sideLbl(vm, level, side, x, y, anchor) {
    const w = windwardSides(level, vm).includes(side);
    return '<text class="side-lbl" x="' + x + '" y="' + y + '" text-anchor="' + anchor + '"' + (w ? ' style="fill:var(--amber)"' : "") + ">" + esc(side) + (w ? "·迎風" : "") + "</text>";
  }

  _windwardGlows(vm, level, bands) {
    const phi = NORTH_DIR_DEG[vm.north_dir] || 0;
    const ws = windwardSides(level, vm);
    const B = bands || GLOW_BANDS;
    return [0, 90, 180, 270]
      .map((edgeDeg) => {
        if (!ws.includes(sideForEdge(phi, edgeDeg))) return "";
        const b = B[edgeDeg];
        if (!b) return "";
        return '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" rx="10" fill="color-mix(in srgb, var(--amber) 13%, transparent)"/>';
      })
      .join("");
  }

  _plan(vm, level) {
    const p = [];
    const up = level === "up";
    const upSolid = up || level === "both";
    const downSolid = !up || level === "both";
    const phi = NORTH_DIR_DEG[vm.north_dir] || 0;
    const sinP = Math.sin((phi * Math.PI) / 180), cosP = Math.cos((phi * Math.PI) / 180);
    const topS = sideForEdge(phi, 0), rightS = sideForEdge(phi, 90), botS = sideForEdge(phi, 180), leftS = sideForEdge(phi, 270);
    p.push('<rect class="gh" x="' + GH.x + '" y="' + GH.y + '" width="' + GH.w + '" height="' + GH.h + '" rx="16"/>');
    p.push(this._windwardGlows(vm, level));
    if (vm.zones.length <= 3) {
      const td = textDefaults(level);
      const ghTitle = this._config.gh_title == null ? td.gh_title : this._config.gh_title;
      const ghLegend = this._config.gh_legend == null ? td.gh_legend : this._config.gh_legend;
      if (ghTitle) p.push('<text class="side-lbl" x="' + (GH.x + GH.w / 2) + '" y="' + (GH.y + GH.h / 2 - 6) + '" text-anchor="middle">' + esc(ghTitle) + '</text>');
      if (ghLegend) p.push('<text class="wx-s" x="' + (GH.x + GH.w / 2) + '" y="' + (GH.y + GH.h / 2 + 12) + '" text-anchor="middle">' + esc(ghLegend) + '</text>');
    }
    // compass — needle points at north_dir; 北 label stays level at the tip
    p.push('<g><circle cx="66" cy="66" r="24" fill="none" stroke="var(--divider)" stroke-width="1.5"/><path d="M66 48 L60 66 L66 62 L72 66 Z" fill="var(--red)"' + (phi ? ' transform="rotate(' + phi + ' 66 66)"' : '') + '/><text class="compass-t" x="' + (66 + 30 * sinP).toFixed(1) + '" y="' + (66 - 30 * cosP).toFixed(1) + '" text-anchor="middle" dominant-baseline="central">北</text></g>');
    // Each screen edge draws the side north_dir assigns to it (edge geometry fixed).
    // OUTER = 上捲揚 (eaves), INNER = 下捲揚 (side wall).
    // Wind-arrow text avoidance (v0.15.0): when the drawn arrow is a cardinal
    // arrow, the OUTER strip's label on that edge steps aside — N/S wind anchors
    // the label's END 25px left of the arrow axis (355 = 380−25); E/W wind lifts
    // the stacked label 56px clear of the horizontal arrow. Oblique winds shift
    // nothing (their arrows land on corners; side labels draw above the arrow).
    const effW = windEffKey(vm.wind.dir, phi);
    p.push(this._hStrip(vm, "up", topS, 190, 82, 380, upSolid, "above", false, effW === "北" ? 355 : null));
    p.push(this._hStrip(vm, "down", topS, 190, 106, 380, downSolid, "below"));
    p.push(this._hStrip(vm, "up", botS, 190, 436, 380, upSolid, "below", false, effW === "南" ? 355 : null));
    p.push(this._hStrip(vm, "down", botS, 190, 412, 380, downSolid, "above"));
    p.push(this._vStrip(vm, "up", leftS, 132, 140, 250, upSolid, "left", false, effW === "西" ? -56 : null));
    p.push(this._vStrip(vm, "down", leftS, 156, 140, 250, downSolid, "right"));
    p.push(this._vStrip(vm, "up", rightS, 620, 140, 250, upSolid, "right", false, effW === "東" ? -56 : null));
    p.push(this._vStrip(vm, "down", rightS, 596, 140, 250, downSolid, "left"));
    // zone chips (approved slots for ≤3; grid beyond — center title hidden then)
    const zAnchors = wideZoneAnchors(vm.zones.length);
    vm.zones.forEach((z, i) => {
      const cw = this._chipWidth(z);
      const pos = this._zonePos(z, i, zAnchors, GH, cw);
      p.push(this._zoneChip(vm, level, pos[0], pos[1], cw, z, i));
    });
    // weather + outdoor chip
    const raining = vm.rain.raining;
    // Outdoor chip: drag-placed via out_px/out_py (normalised against the plan
    // viewBox, clamped inside it) when present, else the default corner slot.
    const VBW = 780, VBH = 512;
    let outX = 640, outY = 146;
    if (this._config.out_px != null && this._config.out_py != null) {
      const ccx = Math.max(0, (VBW - OUT_W) / VBW), ccy = Math.max(0, (VBH - OUT_H) / VBH);
      outX = Math.max(0, Math.min(ccx, this._config.out_px)) * VBW;
      outY = Math.max(0, Math.min(ccy, this._config.out_py)) * VBH;
    }
    p.push(this._outChip(vm, raining, outX, outY));
    // wind arrow (windward side, pointing inward), thickness ∝ wind speed
    const windCol = this._windCol(vm, level);
    const windMs = vm.wind.ms === null ? 0 : vm.wind.ms;
    const sw = Math.min(2 + windMs * 0.42, 9) * 2;
    const A = pickWindArrow(WIND_ARROWS, vm.wind.dir, phi);
    const [Hx, Hy, Tx, Ty] = lengthenArrow(A.h, A.t, GH, 780, 512);
    const wdx = Hx - Tx, wdy = Hy - Ty, wlen = Math.hypot(wdx, wdy) || 1;
    const wux = wdx / wlen, wuy = wdy / wlen, wpx = -wuy, wpy = wux;
    const headLen = sw * 1.7, headHalf = sw * 1.05;
    const bx = Hx - wux * headLen, by = Hy - wuy * headLen;
    p.push('<path d="M' + Tx + " " + Ty + " L" + bx.toFixed(1) + " " + by.toFixed(1) + '" stroke="' + windCol + '" stroke-width="' + sw.toFixed(2) + '" stroke-linecap="round"/>');
    p.push('<path d="M' + Hx + " " + Hy + " L" + (bx + wpx * headHalf).toFixed(1) + " " + (by + wpy * headHalf).toFixed(1) + " L" + (bx - wpx * headHalf).toFixed(1) + " " + (by - wpy * headHalf).toFixed(1) + ' Z" fill="' + windCol + '"/>');
    // wind-speed capsule centred on the shaft midpoint (置中於箭桿中間)
    const mx = (Tx + bx) / 2, my = (Ty + by) / 2;
    const lx = mx, ly = my;
    const numTxt = vm.wind.ms === null ? "—" : vm.wind.ms.toFixed(1);
    // Two-line capsule (number over unit) — narrower than a single-line "5.1 m/s",
    // so the lengthened shaft shows on both sides of the badge.
    p.push('<g><rect x="' + (lx - 19).toFixed(1) + '" y="' + (ly - 14).toFixed(1) + '" width="38" height="28" rx="8" fill="' + windCol + '"/>' +
      '<text x="' + lx.toFixed(1) + '" y="' + (ly - 1).toFixed(1) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:13px;font-weight:800">' + numTxt + '</text>' +
      '<text x="' + lx.toFixed(1) + '" y="' + (ly + 10.5).toFixed(1) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:8.5px;font-weight:700;opacity:0.9">m/s</text></g>');
    // Side labels draw AFTER the wind arrow and carry a card-bg halo (.side-lbl),
    // so an oblique wind's arrow — which lands on a corner where the labels sit —
    // passes behind the text instead of covering it.
    // N/S side-label y = strip-cluster centre + ~7px (half the glyph height), so
    // the GLYPHS sit centred on the edge's strip pair — a baseline-at-centre
    // placement floats the glyphs ~6.5px high, which made 南 look detached from
    // its solid strip on up-level cards (v0.15.2). Clusters: top 82–115 (c 98.5),
    // bottom 412–445 (c 428.5).
    p.push(this._sideLbl(vm, level, topS, 176, 105.5, "end"));
    p.push(this._sideLbl(vm, level, botS, 176, 435.5, "end"));
    p.push(this._sideLbl(vm, level, leftS, 134, 122, "middle"));
    p.push(this._sideLbl(vm, level, rightS, 626, 122, "middle"));
    // rain overlay
    if (raining) {
      const drops = [];
      for (let i = 0; i < 15; i++) {
        const x = 16 + ((i * 53) % 748);
        const delay = ((i * 0.19) % 1.15).toFixed(2);
        const len = 9 + (i % 3) * 3;
        drops.push('<line class="raindrop" x1="' + x + '" y1="-14" x2="' + (x - 2) + '" y2="' + (-14 + len) + '" stroke="#6fb0d6" stroke-width="1.6" stroke-linecap="round" style="animation-delay:' + delay + 's"/>');
      }
      p.push('<g class="rain-overlay" aria-hidden="true">' + drops.join("") + "</g>");
    }
    return '<svg class="plan" viewBox="0 0 780 512" role="img" aria-label="溫室俯視圖與' + (level === "up" ? "上" : level === "down" ? "下" : "上下") + '捲揚狀態">' + p.join("") + "</svg>";
  }

  // Compact layout for narrow cards: greenhouse shrunk to fill a narrow viewBox,
  // outdoor station moved BELOW (horizontal band) instead of fixed-right, wind
  // arrows tucked closer. Narrower viewBox → larger rendered text on narrow cards.
  _planCompact(vm, level) {
    const p = [];
    const up = level === "up";
    const upSolid = up || level === "both";
    const downSolid = !up || level === "both";
    const G = GHc;
    const phi = NORTH_DIR_DEG[vm.north_dir] || 0;
    const sinP = Math.sin((phi * Math.PI) / 180), cosP = Math.cos((phi * Math.PI) / 180);
    const topS = sideForEdge(phi, 0), rightS = sideForEdge(phi, 90), botS = sideForEdge(phi, 180), leftS = sideForEdge(phi, 270);
    p.push('<rect class="gh" x="' + G.x + '" y="' + G.y + '" width="' + G.w + '" height="' + G.h + '" rx="16"/>');
    p.push(this._windwardGlows(vm, level, glowBandsC(G)));
    if (vm.zones.length <= 3) {
      const td = textDefaults(level);
      const ghTitle = this._config.gh_title == null ? td.gh_title : this._config.gh_title;
      const ghLegend = this._config.gh_legend == null ? td.gh_legend : this._config.gh_legend;
      if (ghTitle) p.push('<text class="side-lbl" x="' + (G.x + G.w / 2) + '" y="' + (G.y + G.h / 2 - 6) + '" text-anchor="middle">' + esc(ghTitle) + '</text>');
      if (ghLegend) p.push('<text class="wx-s" x="' + (G.x + G.w / 2) + '" y="' + (G.y + G.h / 2 + 12) + '" text-anchor="middle">' + esc(ghLegend) + '</text>');
    }
    // strips — each edge draws the side north_dir assigns to it (geometry fixed;
    // ghost labels omitted to free interior space)
    const sx = G.x + 30, swd = G.w - 60;
    // Wind-arrow text avoidance, compact edition: N/S wind anchors the outer strip's
    // label END 25px left of the arrow axis (241 = 266−25). E/W wind lifts the
    // stacked label 56px clear of the horizontal arrow (v0.15.5: compact E/W now
    // matches the wide layout's full name/pos/prov stack, so it shifts like the wide one).
    const effC = windEffKey(vm.wind.dir, phi);
    p.push(this._hStrip(vm, "up", topS, sx, G.y - 18, swd, upSolid, "above", true, effC === "北" ? 241 : null));
    p.push(this._hStrip(vm, "down", topS, sx, G.y + 6, swd, downSolid, "below", true));
    p.push(this._hStrip(vm, "up", botS, sx, G.y + G.h + 8, swd, upSolid, "below", true, effC === "南" ? 241 : null));
    p.push(this._hStrip(vm, "down", botS, sx, G.y + G.h - 16, swd, downSolid, "above", true));
    const vy = G.y + 34, vht = G.h - 68;
    p.push(this._vStrip(vm, "up", leftS, G.x - 18, vy, vht, upSolid, "left", true, effC === "西" ? -56 : null));
    p.push(this._vStrip(vm, "down", leftS, G.x + 6, vy, vht, downSolid, "right", true));
    p.push(this._vStrip(vm, "up", rightS, G.x + G.w + 8, vy, vht, upSolid, "right", true, effC === "東" ? -56 : null));
    p.push(this._vStrip(vm, "down", rightS, G.x + G.w - 16, vy, vht, downSolid, "left", true));
    // zone chips (approved slots for ≤3; grid beyond — center title hidden then)
    const zAnchors = compactZoneAnchors(vm.zones.length, G);
    vm.zones.forEach((z, i) => {
      const cw = this._chipWidth(z);
      const pos = this._zonePos(z, i, zAnchors, G, cw);
      p.push(this._zoneChip(vm, level, pos[0], pos[1], cw, z, i));
    });
    // Compass TOP-LEFT — same corner as the wide layout (user request; it sat
    // bottom-left in v0.12.0–v0.15.2) + outdoor station chip (freely draggable
    // via the same data-out mechanism as the wide layout). The old full-width
    // bottom band is removed so the chip can be placed anywhere in the plan.
    // (74,56) r=16: clears the N side label (y≥86.6), the top strips (x≥98) and
    // the NW wind arrow/capsule (x≤56) for every wind dir; the 北 label orbits at
    // r=24 — worst case φ=270 puts it at x=50, still right of the NW capsule
    // (x≤45.4), and φ=180 at y=80, still above the side label (y≥86.6).
    const raining = vm.rain.raining;
    const cmpx = 74, cmpy = 56;
    p.push(
      '<g><circle cx="' + cmpx + '" cy="' + cmpy + '" r="16" fill="none" stroke="var(--divider)" stroke-width="1.5"/>' +
        '<path d="M' + cmpx + " " + (cmpy - 11) + " L" + (cmpx - 5) + " " + (cmpy + 3) + " L" + cmpx + " " + cmpy + " L" + (cmpx + 5) + " " + (cmpy + 3) + ' Z" fill="var(--red)"' + (phi ? ' transform="rotate(' + phi + " " + cmpx + " " + cmpy + ')"' : '') + '/>' +
        '<text class="compass-t" x="' + (cmpx + 24 * sinP).toFixed(1) + '" y="' + (cmpy - 24 * cosP).toFixed(1) + '" text-anchor="middle" dominant-baseline="central">北</text></g>'
    );
    // Outdoor chip default: TOP area. The compact viewBox shrank 540→458 (the
    // dead bottom space only held the old bottom-left compass and the south
    // arrow's tail), so the old bottom-right default (382,462) would fall
    // outside it. (330,16) keeps the 120×36 chip clear of the compass (x≤90),
    // the N-arrow capsule (x≤285) and the NE-arrow capsule/shaft (x≥476) for
    // every wind dir; freely draggable from here.
    let outX = 330, outY = 16;
    if (this._config.out_px != null && this._config.out_py != null) {
      const clx = Math.max(0, (530 - OUT_W) / 530), cly = Math.max(0, (458 - OUT_H) / 458);
      outX = Math.max(0, Math.min(clx, this._config.out_px)) * 530;
      outY = Math.max(0, Math.min(cly, this._config.out_py)) * 458;
    }
    p.push(this._outChip(vm, raining, outX, outY));
    // wind arrow (windward side, pointing inward), thickness ∝ wind speed
    const windCol = this._windCol(vm, level);
    const windMs = vm.wind.ms === null ? 0 : vm.wind.ms;
    const sw = Math.min(2 + windMs * 0.42, 9) * 2;
    const arrowsC = windArrowsC(G);
    const A = pickWindArrow(arrowsC, vm.wind.dir, phi);
    const [Hx, Hy, Tx, Ty] = lengthenArrow(A.h, A.t, G, 530, 458);
    const wdx = Hx - Tx, wdy = Hy - Ty, wlen = Math.hypot(wdx, wdy) || 1;
    const wux = wdx / wlen, wuy = wdy / wlen, wpx = -wuy, wpy = wux;
    const headLen = sw * 1.7, headHalf = sw * 1.05;
    const bx = Hx - wux * headLen, by = Hy - wuy * headLen;
    p.push('<path d="M' + Tx + " " + Ty + " L" + bx.toFixed(1) + " " + by.toFixed(1) + '" stroke="' + windCol + '" stroke-width="' + sw.toFixed(2) + '" stroke-linecap="round"/>');
    p.push('<path d="M' + Hx + " " + Hy + " L" + (bx + wpx * headHalf).toFixed(1) + " " + (by + wpy * headHalf).toFixed(1) + " L" + (bx - wpx * headHalf).toFixed(1) + " " + (by - wpy * headHalf).toFixed(1) + ' Z" fill="' + windCol + '"/>');
    const mx = (Tx + bx) / 2, my = (Ty + by) / 2;
    const lx = mx, ly = my;
    const numTxt = vm.wind.ms === null ? "—" : vm.wind.ms.toFixed(1);
    // Two-line capsule (number over unit) — narrower than a single-line "5.1 m/s",
    // so the lengthened shaft shows on both sides of the badge.
    p.push('<g><rect x="' + (lx - 19).toFixed(1) + '" y="' + (ly - 14).toFixed(1) + '" width="38" height="28" rx="8" fill="' + windCol + '"/>' +
      '<text x="' + lx.toFixed(1) + '" y="' + (ly - 1).toFixed(1) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:13px;font-weight:800">' + numTxt + '</text>' +
      '<text x="' + lx.toFixed(1) + '" y="' + (ly + 10.5).toFixed(1) + '" text-anchor="middle" fill="var(--card-bg)" style="font-size:8.5px;font-weight:700;opacity:0.9">m/s</text></g>');
    // Side labels draw AFTER the wind arrow (card-bg halo) so oblique winds —
    // whose arrows land on the corners — never cover them. N/S y = strip-cluster
    // centre + ~7px half glyph height (glyphs centred on the edge's strip pair;
    // clusters: top 82–115 c 98.5, bottom 370–403 c 386.5 — v0.15.2).
    p.push(this._sideLbl(vm, level, topS, G.x + 20, G.y + 5.5, "end"));
    p.push(this._sideLbl(vm, level, botS, G.x + 20, G.y + G.h + 7.5, "end"));
    p.push(this._sideLbl(vm, level, leftS, G.x - 14, G.y + 18, "middle"));
    p.push(this._sideLbl(vm, level, rightS, G.x + G.w + 14, G.y + 18, "middle"));
    // rain overlay
    if (raining) {
      const drops = [];
      for (let i = 0; i < 13; i++) {
        const x = 10 + ((i * 47) % 505);
        const delay = ((i * 0.19) % 1.15).toFixed(2);
        const len = 9 + (i % 3) * 3;
        drops.push('<line class="raindrop" x1="' + x + '" y1="-14" x2="' + (x - 2) + '" y2="' + (-14 + len) + '" stroke="#6fb0d6" stroke-width="1.6" stroke-linecap="round" style="animation-delay:' + delay + 's"/>');
      }
      p.push('<g class="rain-overlay" aria-hidden="true">' + drops.join("") + "</g>");
    }
    return '<svg class="plan" viewBox="0 0 530 458" role="img" aria-label="溫室俯視圖與' + (level === "up" ? "上" : level === "down" ? "下" : "上下") + '捲揚狀態">' + p.join("") + "</svg>";
  }

  _windCol(vm, level) {
    if (vm.wind.ms === null) return "var(--sec)";
    const upOver = vm.th.upWind !== null && vm.wind.ms >= vm.th.upWind;
    const downOver = vm.th.s1Wind !== null && vm.wind.ms >= vm.th.s1Wind;
    const over = level === "up" ? upOver : level === "down" ? downOver : upOver || downOver;
    return over ? "var(--red)" : "var(--green)";
  }

  _engineChipsHTML(chips) {
    return (chips || []).map((g) => '<span class="chip ' + g.cls + ' eng">' + (g.cls === "ok" ? "✓ " : g.cls === "no" ? "✗ " : "⚠ ") + esc(g.k) + " " + esc(g.txt) + "</span>").join("");
  }

  _detail(vm, level) {
    // 二擇一 (v0.16.2): hover mode shows the reasons via the floating tip and
    // suppresses the bottom box; the detail box is only enabled in non-hover mode.
    if (this._config.hover_reasons !== false) return "";
    // _selRollup is a ROLL-UP key (not a face): a split face has several roll-ups and
    // the box must describe the one the user actually clicked (same per-roll-up basis
    // as the hover tip). Previously this read vm.covers[side] = the FIRST roll-up, so
    // clicking 東2 on a split east face showed 東1.
    if (!this._selRollup) return "";
    const c = (vm.rollups || []).find((x) => x.key === this._selRollup);
    if (!c) return "";
    const gs = sideReasons(c.level, c.side, vm);
    const stateChip = c.state === "open" ? '<span class="chip ok">已開啟</span>' : c.state === "closed" ? '<span class="chip">已關閉</span>' : '<span class="chip">' + esc(c.state) + "</span>";
    const tag = level === "both" ? '<span class="chip">' + (c.level === "up" ? "上捲揚" : "下捲揚") + "</span>" : "";
    const eng = vm.engine && vm.engine.byRollup ? vm.engine.byRollup[c.key] : null;
    let engBlock = "";
    if (eng && (eng.rules.length || eng.lastDrive || eng.faults.length)) {
      let rulesHtml = "";
      for (const r of eng.rules) {
        rulesHtml += '<div class="eng-rule"><b>' + esc(r.name) + "</b> " +
          (r.state === "disabled" ? '<span class="chip">停用</span> ' : "") +
          (r.matched ? '<span class="chip ok">命中</span>' : '<span class="chip">未命中</span>') +
          '<div class="meta">' + esc(r.group) + " · " + (r.lane === "judgment" ? "判斷軌" : "控制軌") +
          " · 最後觸發 " + (r.lastFired ? esc(fmtEpochTime(r.lastFired)) : "尚未觸發") +
          " · 累計 " + r.firedCount + " 次" +
          (r.autoMaster === false ? " · 手動模式" : "") +
          (r.actuationEnabled === false ? " · 僅記錄" : "") + "</div>" +
          '<div class="chips">' + this._engineChipsHTML(r.chips) + "</div></div>";
      }
      engBlock = '<div class="d-body">引擎規則（驅動）：</div>' + rulesHtml +
        (eng.faults.length ? '<div class="d-body">群組故障：<b>' + esc(eng.faults.join("；")) + "</b></div>" : "");
      if (eng.demand) {
        const d = eng.demand;
        engBlock += '<div class="d-body">共用需求：<b>' + (d.aggregate === "on" ? "ON" : "OFF") + "</b> · " + (d.armed ? "已武裝" : "未武裝") + (d.gated ? " · 閘門關（D5／自動控制未開）" : "") +
          (d.members && d.members.length ? " · 成員：" + d.members.map((m) => esc(m.rule) + (m.matched ? "（持守）" : "（釋放）")).join("、") : "") + "</div>";
      }
      if (eng.lastDrive) {
        engBlock += '<div class="d-body">引擎最後驅動：<b>' + esc(eng.lastDrive.group) + " · " + esc(eng.lastDrive.rule) + "</b> · " + esc(eng.lastDrive.t) +
          " · 命中條件 " + esc(eng.lastDrive.matchedConditions) + " · " + esc(eng.lastDrive.actions) +
          '<br><span style="font-size:.92em">命中記錄證明引擎曾觸發，不證明 cover 變化由引擎造成。</span></div>';
      }
    }
    const inner =
      '<div class="d-head"><span class="d-name">' + esc(c.name) + "捲揚</span>" + tag + stateChip +
      '<span class="chip">' + (c.pos === null ? "—" : c.pos + "%") + " · 估算</span>" +
      (c.changed ? '<span class="chip">狀態變更 ' + esc(c.changed) + "</span>" : "") + "</div>" +
      '<div class="d-body">此側開啟閘門：</div><div class="chips">' +
      gs.map((g) => '<span class="chip ' + g.cls + '">' + (g.cls === "ok" ? "✓" : g.cls === "no" ? "✗" : "⚠") + " " + esc(g.k) + " " + esc(g.txt) + "</span>").join("") + "</div>" +
      '<div class="d-body">最後動作：<b>無法推定</b> — ' + esc(c.provNote) + "</div>" + engBlock;
    return '<div class="detail show">' + inner + "</div>";
  }

  _showSideTip(rollupKey, hitEl) {
    if (this._config.hover_reasons === false) return;
    const tip = this._cardEl.querySelector(".side-tip");
    if (!tip) return;
    // The hovered segment is ONE roll-up (a face can be split into several); resolve
    // its side from the roll-up list so the tip opens on the correct inner side.
    const html = this._sideTipHTML(rollupKey);
    if (!html) { this._hideSideTip(); return; } // stale/unknown roll-up → never an empty box
    const rollup = ((this._vm && this._vm.rollups) || []).find((x) => x.key === rollupKey);
    const side = rollup ? rollup.side : "北";
    tip.innerHTML = html;
    tip.classList.add("show");
    const cardRect = this._cardEl.getBoundingClientRect();
    const r = hitEl.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const cx = r.left - cardRect.left + r.width / 2;
    const cy = r.top - cardRect.top + r.height / 2;
    let left, top;
    if (side === "北") { left = cx - tw / 2; top = r.bottom - cardRect.top + 9; }
    else if (side === "南") { left = cx - tw / 2; top = r.top - cardRect.top - th - 9; }
    else if (side === "東") { left = r.left - cardRect.left - tw - 9; top = cy - th / 2; }
    else { left = r.right - cardRect.left + 9; top = cy - th / 2; }
    left = Math.max(6, Math.min(left, cardRect.width - tw - 6));
    top = Math.max(2, Math.min(top, cardRect.height - th - 2));
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  _hideSideTip() {
    const tip = this._cardEl.querySelector(".side-tip");
    if (tip) tip.classList.remove("show");
  }

  _sideTipHTML(rollupKey) {
    const vm = this._vm;
    // Keyed by the specific roll-up (data-rollup), NOT the face — a split face has
    // several roll-ups and each segment must describe ITS OWN position/state. Gates
    // stay per-side (sideReasons): roll-ups on one face correctly share them.
    const c = (vm.rollups || []).find((x) => x.key === rollupKey);
    if (!c) return "";
    const chips = sideReasons(c.level, c.side, vm).map((rr) =>
      '<span class="chip ' + rr.cls + '">' + (rr.cls === "ok" ? "✓ " : rr.cls === "no" ? "✗ " : "⚠ ") + esc(rr.k) + " " + esc(rr.txt) + "</span>"
    ).join("");
    const tag = this._config.level === "both" ? '<span class="tip-lv">' + (c.level === "up" ? "上" : "下") + "</span>" : "";
    const eng = vm.engine && vm.engine.byRollup ? vm.engine.byRollup[rollupKey] : null;
    let engHtml = "";
    if (eng && eng.rules.length) {
      const first = eng.rules[0];
      engHtml = '<div class="tip-sec"><h4>引擎</h4><div class="tip-chips">' +
        '<span class="chip eng">' + esc(first.name) + " · " + (first.matched ? "命中" : "未命中") + "</span>" +
        this._engineChipsHTML(first.chips) +
        (eng.rules.length > 1 ? '<span class="chip eng">+' + (eng.rules.length - 1) + " 條規則</span>" : "") +
        "</div></div>";
    }
    return '<div class="tip-blk"><div class="tip-hd">' + esc(c.name) + tag +
      '<span class="tip-pos">' + (c.pos === null ? "—" : c.pos + "%") + "</span>" +
      '<span class="tip-st">' + (c.state === "open" ? "已開啟" : c.state === "closed" ? "已關閉" : esc(c.state)) + "</span></div>" +
      '<div class="tip-chips">' + chips + "</div></div>" + engHtml +
      '<div class="tip-prov">溯源 <b>無法推定</b></div>';
  }

  // v0.29.0: the rules drawer is a SLIM INDEX of the engine's real rules —
  // group status line, matched rows, other rules as one-liners carrying the
  // first unmet condition as the reason, chunked ＋N so even a 100-rule group
  // stays bounded. Details (condition values, actions, member names, fired
  // history) live on the 命中紀錄 page. Without an engine (or without a group
  // relevant to this card) it falls back to the built-in template text.
  _rules(level) {
    const vm = this._vm;
    const groups = (vm.engine && vm.engine.groups) || [];
    const openAttr = this._rulesOpen ? " open" : "";
    if (!vm.engine || !vm.engine.present || !groups.length) {
      return "<details data-drawer=\"rules\"" + openAttr + '><summary>規則</summary><div class="more">' + rulesText(level, vm) + "</div></details>";
    }
    let inner = "";
    for (const g of groups) {
      inner += this._groupStatusHTML(g);
      const matched = g.rules.filter((r) => r.matched && r.enabled);
      const others = g.rules.filter((r) => !(r.matched && r.enabled));
      inner += '<div class="rl-sec">命中中 · ' + matched.length + "</div>";
      if (!matched.length) inner += '<div class="rl-empty">目前沒有命中的規則</div>';
      for (const r of matched) inner += this._slimRuleHTML(r, false);
      inner += '<div class="rl-sec">其他規則 · ' + others.length + "</div>";
      for (const r of others.slice(0, this._rulesShown)) inner += this._slimRuleHTML(r, true);
      if (others.length > this._rulesShown) {
        inner += '<button type="button" class="rl-more" data-rulesmore="1">＋' + Math.min(10, others.length - this._rulesShown) + " 條規則（共剩 " + (others.length - this._rulesShown) + "）▾</button>";
      } else if (this._rulesShown > 3) {
        inner += '<button type="button" class="rl-more" data-rulesless="1">收合 ▴</button>';
      }
    }
    inner += '<div class="rl-foot">條件數值、動作明細與歷史 fired 記錄 → 頁首「命中紀錄」頁。</div>';
    return "<details data-drawer=\"rules\"" + openAttr + '><summary>規則</summary><span class="d-sub">精簡索引 · 細節在「命中紀錄」頁</span><div class="rl-body">' + inner + "</div></details>";
  }

  _groupStatusHTML(g) {
    return '<div class="rl-status"><b>' + esc(g.name) + "</b> · " +
      (g.autoMaster === false ? '<b style="color:var(--amber)">手動</b>' : g.autoMaster === true ? "自動" : "狀態未知") +
      " · 驅動：" + (g.actuationEnabled === false ? "關（僅記錄）" : "開") +
      " · 命中 " + g.matchedCount + "/" + g.enabledCount +
      (g.faults.length ? ' · <span style="color:var(--amber)">故障 ' + g.faults.length + "</span>" : " · 故障 0") +
      (g.autoMaster === false ? '<div class="rl-hint">⚠ 手動模式：規則命中但不會驅動設備</div>' : "") + "</div>";
  }

  _slimRuleHTML(r, showReason) {
    const badge = r.enabled === false ? '<span class="chip">停用</span>'
      : r.matched ? '<span class="chip ok">命中</span>' : '<span class="chip">未命中</span>';
    const why = showReason && !r.matched && r.enabled !== false ? this._condReason(r.conds) : "";
    const act = this._engActShort(r.acts);
    return '<div class="rl-row' + (r.enabled === false ? " dim" : "") + '">' + badge +
      '<span class="rl-nm">' + esc(r.name || r.id) + "</span>" +
      (why ? '<span class="rl-why">未命中：' + esc(why) + "</span>" : "") +
      (act ? '<span class="rl-act">' + esc(act) + "</span>" : "") + "</div>";
  }

  // v0.29.0: the 命中紀錄 page — live matched rules (full detail) + the fired
  // history feed (leaf chips + resolved actions). Replaces the old
  // 引擎命中記錄 drawer (v0.28.1 kept the drawer; v0.29.0 moves it to a page).
  _hitPageBody(vm) {
    const eng = vm.engine;
    const groups = eng.groups || [];
    let h = '<div class="hp-body">';
    h += '<div class="hp-title">命中紀錄<span class="hp-sub">觸發時間＝事實 · 非動作來源證明</span></div>';
    for (const g of groups) h += this._groupStatusHTML(g);
    const matched = [];
    for (const g of groups) for (const r of g.rules) if (r.matched && r.enabled) matched.push(r);
    h += '<div class="rl-sec">目前命中 · ' + matched.length + "（live）</div>";
    if (!matched.length) h += '<div class="rl-empty">目前沒有命中的規則</div>';
    for (const r of matched.slice(0, this._hitLiveShown)) {
      h += '<div class="hp-rule"><b>' + esc(r.name || r.id) + "</b> " +
        (r.lane === "judgment" ? '<span class="chip">判斷軌</span> ' : '<span class="chip">控制軌</span> ') +
        (r.autoMaster === false ? '<span class="chip wn">手動</span> ' : "") +
        (r.actuationEnabled === false ? '<span class="chip wn">僅記錄</span>' : "") +
        '<div class="hp-meta">冷卻 ' + r.cooldown + " 秒 · 累計 " + r.firedCount + " 次 · 最後觸發 " + (r.lastFired ? esc(fmtEpochTime(r.lastFired)) : "尚未觸發") + "</div>" +
        (r.chips.length ? '<div class="hp-chips">' + this._engineChipsHTML(r.chips) + "</div>" : "") +
        (r.acts.length ? '<div class="hp-act">' + r.acts.map((a) => this._engActHTML(a)).join("<br>") + "</div>" : "") +
        "</div>";
    }
    if (matched.length > this._hitLiveShown) {
      h += '<button type="button" class="rl-more" data-hitmore="1">＋' + (matched.length - this._hitLiveShown) + " 條命中規則 ▾</button>";
    } else if (this._hitLiveShown > 5) {
      h += '<button type="button" class="rl-more" data-hitless="1">收合 ▴</button>';
    }
    const recs = eng.feed || [];
    h += '<div class="rl-sec">歷史 fired 記錄 · ' + recs.length + (eng.feedEntity ? "" : "（未偵測到引擎動態感測器）") + "</div>";
    if (!recs.length) h += '<div class="rl-empty">' + (eng.feedEntity ? "尚無命中記錄" : "未偵測到引擎動態感測器") + "</div>";
    for (const f of recs) {
      h += '<div class="feed-row"><span class="f-t">' + esc(f.t) + '</span><span>' +
        '<span class="f-a">' + esc(f.a) + "</span>" +
        (f.recOnly ? ' <span class="chip wn">僅記錄</span>' : "") +
        (f.cooldownSkipped ? ' <span class="chip wn">冷卻跳過</span>' : "") +
        '<span class="f-n">命中條件 ' + f.conds.filter((c) => c && c.matched).length + "/" + f.conds.length + "</span>" +
        (f.chips.length ? '<span class="hp-chips">' + this._engineChipsHTML(f.chips) + "</span>" : "") +
        (f.acts.length ? '<span class="hp-act">' + f.acts.map((a) => this._engActHTML(a)).join("<br>") + "</span>" : "") +
        "</span></div>";
    }
    h += '<div class="hp-foot">記錄上限 feed_max（' + ((vm.cfg && vm.cfg.feed_max) || 3) + " 筆）· 完整稽核（含冷卻跳過/抑制）在規則引擎卡 · 群組成員名稱來自 WS entity_groups_list（唯讀）</div>";
    return h + "</div>";
  }
}