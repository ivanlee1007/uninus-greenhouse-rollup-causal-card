// UNiNUS Greenhouse Rollup Causal Card — model / pure logic.
//
// Read-only v1. Turns (hass.states, config) into a view model for the V4 unified
// card: 8 roll-up covers (up/down × N/E/S/W), outdoor wind/rain, three zone
// temp/humidity capsules, gate thresholds, and a causal verdict.
//
// Domain logic (wind-direction mapping, windward sides, gate verdict, per-side
// gates) lives here as PURE functions over the view model so it is unit-testable
// without Home Assistant. resolveRollup() is the thin hass adapter on top.
//
// INTEGRATION MODE (v0.18.0 / M5): when the companion integration
// `uninus_greenhouse_rollup_causal` exposes its verdict / provenance /
// causal-feed sensors, they are the source for the card's causal surfaces
// (verdict banner, per-side reasons, provenance badges, recent-action feed)
// — the integration is the parity anchor of this card's model.js. The
// card's own computation stays as (a) per-roll-up fallback when no
// integration sensor matches and (b) the dual-run comparison that detects
// drift between the two implementations (see attachIntegration). Without
// the integration the card keeps its v1 best-effort behavior: provenance
// "unknown" (無法推定) and a feed inferred from automation `last_triggered`
// (flagged 推定). Detection is by attribute fingerprint — no config needed.

export const SIDES = Object.freeze(["北", "東", "南", "西"]);

// Shared card-EDITOR UI state. hui-dialog-edit-card RE-CREATES the preview card (a
// fresh instance) on every config-changed, so instance fields would reset mid-edit:
// kicking the user out of "編輯佈局" after each drag, snapping open drawers shut, and
// clearing the selected side. Keeping these at module scope lets a re-created card
// resume the same state. The editor resets this when the dialog closes (its
// disconnectedCallback). Deliberately NOT part of the saved card config — it is
// transient session state, and dashboard cards never read or write it.
export const EDIT_STATE = { mode: false, locked: false, feedOpen: false, rulesOpen: false, selRollup: null };

// Opening guard per side (which wind directions put a side "into the wind").
export const TRIOS = Object.freeze({
  北: ["北", "東北", "西北"],
  東: ["東", "東北", "東南"],
  南: ["南", "東南", "西南"],
  西: ["西", "西北", "西南"],
});

// Strong-wind CLOSE targets (condition 3) for the upper roll-up (level=up):
// per side, the wind directions that put it into the wind — that side's full
// 90° sector (the cardinal plus its two adjacent inter-cardinal directions),
// the same sector rule TRIOS uses for the lower roll-up.
export const WIND_CLOSE_MAP = Object.freeze({
  北: ["北", "東北", "西北"],
  南: ["南", "東南", "西南"],
  東: ["東", "東北", "東南"],
  西: ["西", "西北", "西南"],
});

// side (Chinese) → config key suffix (English).
export const SIDE_KEY = Object.freeze({ 北: "north", 東: "east", 南: "south", 西: "west" });

// wind_dir sensor text → canonical 8-direction key. Handles the zh-Hant sensor
// plus common English/abbreviated bearings as a fallback.
const DIR_MAP = Object.freeze({
  北: "北", 東北: "東北", 東: "東", 東南: "東南", 南: "南", 西南: "西南", 西: "西", 西北: "西北",
  N: "北", NNE: "北", NNW: "北", NE: "東北", ENE: "東北", E: "東", ESE: "東",
  SE: "東南", SSE: "南", S: "南", SSW: "南", SW: "西南", WSW: "西", W: "西", WNW: "西", NW: "西北",
});

export function windDirToKey(text) {
  const t = String(text == null ? "" : text).trim();
  if (!t) return "東";
  if (DIR_MAP[t]) return DIR_MAP[t];
  const upper = t.toUpperCase();
  if (DIR_MAP[upper]) return DIR_MAP[upper];
  return "東";
}

export const THEME_OPTIONS = Object.freeze([
  { value: "auto", label: "自動跟隨 HA 主題" },
  { value: "light", label: "亮色" },
  { value: "dark", label: "暗色" },
]);

const ENTITY_PATTERN = /^[a-z_]+\.[a-z0-9_]+$/;

function isEntity(v) {
  return typeof v === "string" && ENTITY_PATTERN.test(v.trim());
}
function str(v, fallback = "") {
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}
function bool(v, fallback) {
  return typeof v === "boolean" ? v : fallback;
}
function num(v, fallback = null) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Default header/interior texts per level — used when a text field was never
// set (undefined). An explicitly cleared field ("") means "hide" (see card.js).
export function textDefaults(level) {
  const down = level === "down";
  const both = level === "both";
  return {
    title: both ? "上下捲揚因果卡" : down ? "下捲揚因果卡" : "上捲揚因果卡",
    gh_title: "溫室（俯視示意）",
    gh_legend: both ? "實條＝捲揚位置 · 外上內下" : (down ? "實條＝下捲揚（側牆）" : "實條＝上捲揚（屋簷）") + " · 淡軌＝另一層參考",
  };
}

// Default entity map — the deployed 靜安溫室 entities (researched 2026-12-18).
// Every key is overridable in the card editor; defaults match the live instance.
export const DEFAULT_CONFIG = Object.freeze({
  type: "custom:uninus-greenhouse-rollup-causal-card",
  title: "",
  gh_title: "", // 溫室中央標題；空＝預設「溫室（俯視示意）」
  gh_legend: "", // 溫室中央圖例（第二行）；空＝預設（依層級）
  theme: "auto",
  level: "up", // 'up' | 'down' | 'both' — one instance per level, or a combined both-levels card
  north_dir: "up", // 'up'|'right'|'down'|'left' — 北側畫在畫面哪條邊（純視覺；判定不變）
  open_color: "", // 全開啟（捲揚條填充）顏色；空＝依主題預設（淺綠）
  close_color: "", // 全關閉（捲揚條底軌）顏色；空＝依主題預設（深灰藍）

  cover: Object.freeze({
    up_north: "cover.bei_shang_juan_yang",
    up_east: "cover.dong_shang_juan_yang",
    up_south: "cover.nan_shang_juan_yang",
    up_west: "cover.xi_shang_juan_yang",
    down_north: "cover.bei_xia_juan_yang",
    down_east: "cover.dong_xia_juan_yang",
    down_south: "cover.nan_xia_juan_yang",
    down_west: "cover.xi_xia_juan_yang",
  }),
  pos: Object.freeze({
    up_north: "input_number.up_lift_position_n",
    up_east: "input_number.up_lift_position_e",
    up_south: "input_number.up_lift_position_s",
    up_west: "input_number.up_lift_position_w",
    down_north: "input_number.down_lift_position_n",
    down_east: "input_number.down_lift_position_e",
    down_south: "input_number.down_lift_position_s",
    down_west: "input_number.down_lift_position_w",
  }),

  wind_speed: "sensor.uss_6490_z9s1_ws_wind_s_s_1",
  wind_dir: "sensor.wind_dir",
  rain_state: "sensor.rain_state",
  rain_boolean: "input_boolean.xia_yu_zhuang_tai",
  out_temp: "sensor.uss_6490_z9s1_ws_t_s_1",
  out_humd: "sensor.uss_6490_z9s1_ws_h_s_1",
  out_px: null,
  out_py: null,

  zones: Object.freeze([
    Object.freeze({ key: "z1", label: "1區(北、西)", sides: Object.freeze(["北", "西"]), temp: "sensor.uss_5320_z1s1_air4_temp_s_1", humd: "sensor.uss_5320_z1s1_air4_humd_s_1" }),
    Object.freeze({ key: "z3", label: "3區(東)", sides: Object.freeze(["東"]), temp: "sensor.uss_5320_z3s1_air4_temp_s_1", humd: "sensor.uss_5320_z3s1_air4_humd_s_1" }),
    Object.freeze({ key: "z4", label: "4區(南)", sides: Object.freeze(["南"]), temp: "sensor.uss_5320_z4s1_air4_temp_s_1", humd: "sensor.uss_5320_z4s1_air4_humd_s_1" }),
  ]),

  th: Object.freeze({
    up_wind: "input_number.up_lift_wind_th",
    up_low_temp: "input_number.up_lift_low_temp_th",
    s1_wind: "input_number.down_lift_s1_wind_th",
    s2_wind: "input_number.down_lift_s2_wind_th",
    s1_low_temp: "input_number.down_lift_s1_low_temp_th",
    s2_low_temp: "input_number.down_lift_s2_low_temp_th",
  }),

  // Automation prefixes per level, for the (best-effort) recent-action feed and
  // the auto on/total pill.
  feed_prefixes: Object.freeze({
    up: Object.freeze(["automation.up_lift_"]),
    down: Object.freeze(["automation.down_lift_", "automation.xia_juan_yang_"]),
  }),
  feed_max: 3,
  show_rules: true,
  hover_reasons: true,
});

// Resolve the sensor-station list. A user-provided `zones` array is the source
// of truth (variable count, 1..N stations); when absent/empty we fall back to the
// built-in 靜安 default stations (backward compatible). Each station binds optional
// temp/humd/lux entity ids (blank = unbound) and an optional list of roll-up sides.
function resolveZones(c) {
  const userZones = Array.isArray(c.zones) ? c.zones.filter((z) => z && typeof z === "object") : [];
  // An explicit `zones` array is the source of truth — even when EMPTY (the user
  // deleted every station → zero stations, not the built-in defaults). Only fall
  // back to the 靜安 defaults when `zones` is absent / not an array.
  if (Array.isArray(c.zones)) {
    return userZones.map((uz, i) => {
      const px = uz.px == null || uz.px === "" ? null : Number(uz.px);
      const py = uz.py == null || uz.py === "" ? null : Number(uz.py);
      return {
        key: str(uz.key, "z" + (i + 1)),
        label: str(uz.label, "感測站 " + (i + 1)),
        sides: Array.isArray(uz.sides) ? uz.sides.filter((s) => SIDES.includes(s)) : [],
        temp: isEntity(uz.temp) ? uz.temp.trim() : "",
        humd: isEntity(uz.humd) ? uz.humd.trim() : "",
        lux: isEntity(uz.lux) ? uz.lux.trim() : "",
        // Drag-placed position, normalised 0..1 against the greenhouse rect so the
        // same slot works in both wide and compact layouts. null = auto-anchor.
        px: Number.isFinite(px) ? px : null,
        py: Number.isFinite(py) ? py : null,
      };
    });
  }
  return DEFAULT_CONFIG.zones.map((dz) => ({
    key: dz.key,
    label: dz.label,
    sides: [...dz.sides],
    temp: dz.temp,
    humd: dz.humd,
    lux: "",
    px: null,
    py: null,
  }));
}

// Resolve the roll-up list. A user-provided `rollups` array is the source of
// truth (variable count, each bound to a side 北/東/南/西 + a level up/down +
// its order within that side+level); when absent we migrate the legacy fixed
// 8-key cover/pos map (one roll-up per side×level) so existing configs keep
// working. This replaces the old fixed cover/pos model. Exported so the config
// editor can reuse the exact same resolution + legacy migration.
export function resolveRollups(c) {
  const pickEntity = (v, fb) => (isEntity(v) ? v.trim() : fb);
  const userRollups = Array.isArray(c.rollups) ? c.rollups.filter((r) => r && typeof r === "object") : [];
  if (userRollups.length) {
    return userRollups.map((r, i) => ({
      key: str(r.key, "r" + (i + 1)),
      label: str(r.label, "捲揚 " + (i + 1)),
      side: SIDES.includes(r.side) ? r.side : "北",
      level: r.level === "down" ? "down" : "up",
      order: Number.isFinite(Number(r.order)) ? Number(r.order) : i + 1,
      cover: isEntity(r.cover) ? r.cover.trim() : "",
      pos: isEntity(r.pos) ? r.pos.trim() : "",
    }));
  }
  // Legacy migration: one roll-up per side×level, order 1, labels 北上/東上/…
  const out = [];
  for (const level of ["up", "down"]) {
    for (const side of SIDES) {
      const k = SIDE_KEY[side];
      out.push({
        key: `${level}_${k}`,
        label: side + (level === "up" ? "上" : "下"),
        side,
        level,
        order: 1,
        cover: pickEntity(c.cover && c.cover[`${level}_${k}`], DEFAULT_CONFIG.cover[`${level}_${k}`]),
        pos: pickEntity(c.pos && c.pos[`${level}_${k}`], DEFAULT_CONFIG.pos[`${level}_${k}`]),
      });
    }
  }
  return out;
}

// Merge a user config over the defaults. Entity fields fall back to the default
// when blank/invalid; the sensor-station list comes from resolveZones(); the
// roll-up list comes from resolveRollups().
export function normalizeConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  const pickEntity = (v, fallback) => (isEntity(v) ? v.trim() : fallback);
  const cover = {};
  const pos = {};
  for (const level of ["up", "down"]) {
    for (const side of SIDES) {
      const k = SIDE_KEY[side];
      cover[`${level}_${k}`] = pickEntity(c.cover?.[`${level}_${k}`], DEFAULT_CONFIG.cover[`${level}_${k}`]);
      pos[`${level}_${k}`] = pickEntity(c.pos?.[`${level}_${k}`], DEFAULT_CONFIG.pos[`${level}_${k}`]);
    }
  }
  const th = {};
  for (const key of Object.keys(DEFAULT_CONFIG.th)) {
    th[key] = pickEntity(c.th?.[key], DEFAULT_CONFIG.th[key]);
  }
  const zones = resolveZones(c);
  return {
    type: DEFAULT_CONFIG.type,
    title: typeof c.title === "string" ? c.title.trim() : undefined,
    gh_title: typeof c.gh_title === "string" ? c.gh_title.trim() : undefined,
    gh_legend: typeof c.gh_legend === "string" ? c.gh_legend.trim() : undefined,
    theme: ["auto", "light", "dark"].includes(c.theme) ? c.theme : "auto",
    level: ["up", "down", "both"].includes(c.level) ? c.level : "up",
    north_dir: ["up", "right", "down", "left"].includes(c.north_dir) ? c.north_dir : "up",
    open_color: /^#[0-9a-fA-F]{3,8}$/.test(String(c.open_color ?? "").trim()) ? String(c.open_color).trim() : "",
    close_color: /^#[0-9a-fA-F]{3,8}$/.test(String(c.close_color ?? "").trim()) ? String(c.close_color).trim() : "",
    cover,
    pos,
    wind_speed: pickEntity(c.wind_speed, DEFAULT_CONFIG.wind_speed),
    wind_dir: pickEntity(c.wind_dir, DEFAULT_CONFIG.wind_dir),
    rain_state: pickEntity(c.rain_state, DEFAULT_CONFIG.rain_state),
    rain_boolean: pickEntity(c.rain_boolean, DEFAULT_CONFIG.rain_boolean),
    out_temp: pickEntity(c.out_temp, DEFAULT_CONFIG.out_temp),
    out_humd: pickEntity(c.out_humd, DEFAULT_CONFIG.out_humd),
    out_px: typeof c.out_px === "number" && isFinite(c.out_px) ? c.out_px : null,
    out_py: typeof c.out_py === "number" && isFinite(c.out_py) ? c.out_py : null,
    zones,
    rollups: resolveRollups(c),
    th,
    feed_prefixes: DEFAULT_CONFIG.feed_prefixes,
    feed_max: Math.max(1, Math.min(8, num(c.feed_max, DEFAULT_CONFIG.feed_max))),
    show_rules: bool(c.show_rules, true),
    hover_reasons: bool(c.hover_reasons, true),
  };
}

export function getStubConfig() {
  const c = normalizeConfig({});
  return {
    type: c.type,
    title: c.title,
    theme: c.theme,
    level: c.level,
    wind_speed: c.wind_speed,
    wind_dir: c.wind_dir,
    rain_state: c.rain_state,
    rain_boolean: c.rain_boolean,
    out_temp: c.out_temp,
    out_humd: c.out_humd,
    th: { ...c.th },
  };
}

// ---- hass adapters ----
function stateOf(states, id) {
  const s = states?.[id];
  return s && typeof s.state === "string" ? s.state : null;
}
function attrOf(states, id, attr) {
  const s = states?.[id];
  return s && s.attributes && typeof s.attributes === "object" ? s.attributes[attr] : undefined;
}
function numOf(states, id) {
  const s = states?.[id];
  if (!s) return null;
  const n = Number(s.state);
  return Number.isFinite(n) ? n : null;
}
function lastChangedOf(states, id) {
  const s = states?.[id];
  return s && typeof s.last_changed === "string" ? s.last_changed : null;
}

// Format an ISO timestamp as local HH:MM (24h). Returns "" when unparseable.
export function fmtLocalTime(iso) {
  if (!iso || typeof iso !== "string") return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Format an ISO timestamp as a compact local "YYYY-MM-DD HH:MM" snapshot label.
export function fmtLocalStamp(iso) {
  if (!iso || typeof iso !== "string") return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Classify a roll-up automation from its friendly_name / entity_id into a
// short condition label used by the best-effort feed.
export function classifyAutomation(entityId, friendly) {
  const text = `${entityId} ${friendly || ""}`;
  if (/下雨|雨時|rain|xia_yu/.test(text)) return "下雨關閉";
  if (/低溫|low_temp|di_wen/.test(text)) return "低溫關閉";
  if (/風太大|強風|wind|feng_tai_da/.test(text)) return "強風關閉";
  if (/環控|huan_kong|condition_4|tiao_jian_4/.test(text) || /條件4|condition_4/.test(text)) return "環控開關";
  if (/條件0|condition_0|啟用/.test(text)) return "啟用守衛";
  return "自動化";
}

// ---- the resolver: hass.states + config → view model ----
export function resolveRollup(hass, rawConfig) {
  const cfg = normalizeConfig(rawConfig);
  const states = hass && hass.states ? hass.states : {};

  // Environment
  const windMs = numOf(states, cfg.wind_speed);
  const windDirText = (stateOf(states, cfg.wind_dir) || "東").trim();
  const windDir = windDirToKey(windDirText);
  const rainText = (stateOf(states, cfg.rain_state) || "沒下雨").trim();
  const raining = rainText === "下雨中";
  const rainBool = stateOf(states, cfg.rain_boolean);
  const rainMismatch = rainBool === "on" && !raining;
  const outT = numOf(states, cfg.out_temp);
  const outH = numOf(states, cfg.out_humd);

  // Zones
  const zones = cfg.zones.map((z) => ({
    key: z.key,
    label: z.label,
    sides: [...z.sides],
    t: z.temp ? numOf(states, z.temp) : null,
    h: z.humd ? numOf(states, z.humd) : null,
    lux: z.lux ? numOf(states, z.lux) : null,
    px: z.px,
    py: z.py,
  }));

  // Thresholds
  const th = {
    upWind: numOf(states, cfg.th.up_wind),
    upLow: numOf(states, cfg.th.up_low_temp),
    s1Wind: numOf(states, cfg.th.s1_wind),
    s2Wind: numOf(states, cfg.th.s2_wind),
    s1Low: numOf(states, cfg.th.s1_low_temp),
    s2Low: numOf(states, cfg.th.s2_low_temp),
  };

  // Roll-ups: resolve each configured roll-up's cover state + position. The
  // flat list (vm.rollups) drives the multi-strip plan view (one strip per
  // roll-up, ordered within its side+level); vm.covers keeps a first-per-
  // side×level map so the current single-strip rendering and detail panel keep
  // working during the transition to the roll-up list.
  const rollups = cfg.rollups.map((r) => {
    const st = r.cover ? stateOf(states, r.cover) : null;
    const cur = r.cover ? attrOf(states, r.cover, "current_position") : null;
    const posNum = num(cur, null);
    const posKnown = posNum !== null || (r.pos ? numOf(states, r.pos) !== null : false);
    return {
      key: r.key,
      label: r.label,
      side: r.side,
      level: r.level,
      order: r.order,
      id: r.cover,
      name: r.label,
      state: st && ["open", "closed", "opening", "closing", "unavailable", "unknown"].includes(st) ? st : "unknown",
      pos: posNum,
      posKnown,
      // v1 best-effort: provenance not yet wired (see header note).
      prov: "unknown",
      provNote: "v1 溯源未接通（需整合內部目標態／自動化觸發史）· 位置為 cover 回報估算",
      changed: r.cover ? fmtLocalTime(lastChangedOf(states, r.cover)) : "",
    };
  });
  const covers = { up: {}, down: {} };
  for (const r of rollups) {
    const cell = covers[r.level][r.side];
    if (!cell || r.order < cell.order) covers[r.level][r.side] = r;
  }

  // Auto on/total per level + best-effort recent-action feed
  const auto = { up: { on: 0, total: 0 }, down: { on: 0, total: 0 } };
  const feed = { up: [], down: [] };
  const allStates = states;
  for (const level of ["up", "down"]) {
    const prefixes = cfg.feed_prefixes[level] || [];
    const matched = [];
    for (const eid of Object.keys(allStates)) {
      if (!eid.startsWith("automation.")) continue;
      if (!prefixes.some((p) => eid.startsWith(p))) continue;
      const s = allStates[eid];
      const friendly = s.attributes && typeof s.attributes.friendly_name === "string" ? s.attributes.friendly_name : "";
      const lt = s.attributes && typeof s.attributes.last_triggered === "string" ? s.attributes.last_triggered : null;
      matched.push({ eid, friendly, state: s.state, lastTriggered: lt });
      auto[level].total += 1;
      if (s.state === "on") auto[level].on += 1;
    }
    matched
      .filter((m) => m.lastTriggered)
      .sort((a, b) => (a.lastTriggered < b.lastTriggered ? 1 : -1))
      .slice(0, cfg.feed_max)
      .forEach((m) => {
        feed[level].push({
          t: fmtLocalTime(m.lastTriggered),
          a: m.friendly || m.eid,
          n: classifyAutomation(m.eid, m.friendly) + " · 最近觸發 · 因果關聯為推定",
          inf: true,
        });
      });
  }

  // Snapshot label = latest last_changed among the env sensors we read.
  const stampSources = [cfg.wind_speed, cfg.rain_state, cfg.out_temp, ...cfg.zones.map((z) => z.temp)];
  let snapshot = "";
  let snapshotMax = "";
  for (const id of stampSources) {
    const lc = lastChangedOf(states, id);
    if (lc && lc > snapshotMax) snapshotMax = lc;
  }
  if (snapshotMax) snapshot = fmtLocalStamp(snapshotMax);

  const vm = { cfg, level: cfg.level, north_dir: cfg.north_dir, wind: { ms: windMs, dirText: windDirText, dir: windDir }, rain: { text: rainText, raining, boolOn: rainBool === "on", mismatch: rainMismatch }, out: { t: outT, h: outH }, zones, th, covers, rollups, auto, feed, snapshot };
  // M5: when the companion integration's sensors are present they become the
  // source for verdict/provenance/feed (per roll-up, self-computed fallback
  // otherwise). The self-computed pass always ran above, so the dual-run
  // comparison can detect drift between card and integration.
  attachIntegration(vm, states);
  return vm;
}

// ---- pure domain logic over the view model (unit-testable) ----

// Which sides are "into the wind" for the current wind direction, using the
// level-appropriate map (down = opening guard TRIOS; up = strong-wind close map).
export function windwardSides(level, vm) {
  const map = level === "down" ? TRIOS : WIND_CLOSE_MAP;
  return SIDES.filter((s) => (map[s] || []).includes(vm.wind.dir));
}

export function zoneOfSide(vm, side) {
  return vm.zones.find((z) => z.sides.includes(side)) || vm.zones[0] || null;
}

// Per-side gates for the detail panel (only THIS side's gates; the global
// rain/wind/zone gates are carried by plan-view data colours, not repeated here).
export function sideGates(level, side, vm) {
  const z = zoneOfSide(vm, side);
  const zt = z && z.t !== null ? z.t : null;
  const out = [];
  // Temperature gate. ok=null (→ neutral chip) when it CANNOT be evaluated — no
  // station bound to this side, no reading, or the threshold isn't set — instead
  // of asserting pass/fail on missing data.
  const tempGate = (k, low) => {
    if (!z) return { k, ok: null, txt: "無感測站" };
    if (zt === null) return { k, ok: null, txt: `${z.label} 無溫度數據` };
    if (low === null) return { k, ok: null, txt: `${z.label} ${zt}°C・閾值未設定` };
    return { k, ok: zt >= low, txt: `${z.label} ${zt}${zt >= low ? "≥" : "＜"}${low}°C` };
  };
  if (level === "up") {
    out.push(tempGate("溫度閘門", vm.th.upLow));
  } else {
    const inTrio = (TRIOS[side] || []).includes(vm.wind.dir);
    const exempt = vm.wind.ms !== null && vm.th.s1Wind !== null && vm.wind.ms < vm.th.s1Wind;
    // Wind-direction guard: neutral (ok=null) when windward but the exemption
    // can't be judged (s1 wind threshold or wind speed missing) — don't claim
    // 阻擋/豁免 without the data to decide it.
    let gOk, gWarn = false, gTxt;
    if (!inTrio) { gOk = true; gTxt = "非迎風"; }
    else if (vm.th.s1Wind === null) { gOk = null; gTxt = `${vm.wind.dir}風∈trio・風速閾值未設定，豁免無法判定`; }
    else if (vm.wind.ms === null) { gOk = null; gTxt = `${vm.wind.dir}風∈trio・無風速數據，豁免無法判定`; }
    else if (exempt) { gOk = true; gWarn = true; gTxt = `${vm.wind.dir}風∈trio·豁免`; }
    else { gOk = false; gTxt = `${vm.wind.dir}風·阻擋`; }
    out.push({ k: "風向守衛", ok: gOk, warn: gWarn, txt: gTxt });
    out.push(tempGate("s1 閘門", vm.th.s1Low));
    out.push(tempGate("s2 閘門", vm.th.s2Low));
  }
  return out;
}

// Per-side causal reasons — canonical source for BOTH the hover tip and the
// detail panel so the two never disagree. level is "up" or "down" (callers
// split "both"). Returns [{k, cls, txt}] with cls in ok/no/wn for chip colour.
// up: windward/strong-wind gate (WIND_CLOSE_MAP + upWind) + temp gate; down:
// delegates to sideGates (wind-direction guard + s1/s2).
export function sideReasons(level, side, vm) {
  if (level === "up") {
    const out = [];
    const ww = windwardSides("up", vm).includes(side);
    const over = vm.wind.ms !== null && vm.th.upWind !== null && vm.wind.ms >= vm.th.upWind;
    if (ww) {
      if (vm.th.upWind === null) out.push({ k: "迎風目標", cls: "wn", txt: `迎風${side}側・風速閾值未設定` });
      else if (vm.wind.ms === null) out.push({ k: "迎風目標", cls: "wn", txt: `迎風${side}側・無風速數據` });
      else if (over) out.push({ k: "強風關閉", cls: "no", txt: `迎風${side}側・風速 ${vm.wind.ms.toFixed(1)}≥${vm.th.upWind} 強制關閉` });
      else out.push({ k: "迎風目標", cls: "wn", txt: `風速 ${vm.wind.ms.toFixed(1)}＜${vm.th.upWind} 未達關閉線` });
    } else {
      out.push({ k: "非迎風", cls: "ok", txt: "強風不強制關閉此側" });
    }
    const tg = sideGates("up", side, vm)[0];
    if (tg) out.push({ k: tg.k, cls: tg.ok === null ? "wn" : tg.ok ? "ok" : "no", txt: tg.txt });
    return out;
  }
  return sideGates("down", side, vm).map((g) => ({ k: g.k, cls: g.ok === null ? "wn" : g.ok ? (g.warn ? "wn" : "ok") : "no", txt: g.txt }));
}

function zoneTempRange(vm) {
  const ts = vm.zones.map((z) => z.t).filter((t) => t !== null);
  if (!ts.length) return null;
  const lo = Math.min(...ts);
  const hi = Math.max(...ts);
  return { lo, hi, all: ts };
}

// Causal verdict: can the roll-up (this level) open right now, and why not?
export function computeVerdict(level, vm) {
  const wind = windwardSides(level, vm);
  const windTxt = wind.length ? `${wind.join("·")}側迎風` : "無迎風側";
  const raining = vm.rain.raining;
  const range = zoneTempRange(vm);
  // pills = [{k, t, type}] rendered as colored capsules; sub = pills joined (compat/tests).
  const mk = (pl, st, head) => ({ st, head, pills: pl, sub: pl.map((x) => (x.k ? `${x.k} ${x.t}` : x.t)).join(" · ") });
  const windPill = (tail) => (wind.length ? { k: "迎風", t: `${wind.join("·")}側 · ${tail}`, type: "windward" } : { k: "", t: "無迎風側", type: "windward" });
  const pills = [];

  if (level === "up") {
    const over = vm.wind.ms !== null && vm.th.upWind !== null && vm.wind.ms >= vm.th.upWind;
    const low = vm.th.upLow;
    const below = range ? range.all.filter((t) => low !== null && t < low) : [];
    if (raining) pills.push({ k: "下雨", t: "雨閘門未過（雨閉系作用中）", type: "rain" });
    if (over) pills.push({ k: "風速", t: `${vm.wind.ms.toFixed(1)} ≥ ${vm.th.upWind} m/s · 強風關閉`, type: "wind" });
    if (range && low !== null && below.length === range.all.length) pills.push({ k: `${range.all.length} 區溫`, t: `${range.lo}–${range.hi}°C 全低於開啟閘門 ${low}°C`, type: "temp" });
    else if (below.length) pills.push({ k: `${below.length} 區溫`, t: `低於開啟閘門 ${low}°C`, type: "temp" });
    if (!pills.length) return mk([
      { k: "", t: "沒下雨", type: "rain" },
      vm.wind.ms === null ? { k: "風速", t: "無風速數據", type: "na" } : vm.th.upWind === null ? { k: "風速", t: "閾值未設定", type: "na" } : { k: "風速", t: "未達關閉線", type: "wind" },
      !range ? { k: "區溫", t: "無感測數據", type: "na" } : low === null ? { k: "區溫", t: "閾值未設定", type: "na" } : { k: "區溫", t: "達開啟閘門", type: "temp" },
      windPill("強風關閉目標"),
    ], "ok", "可開啟");
    pills.push(windPill("強風關閉目標"));
    return mk(pills, "blocked", "開啟受阻");
  }

  // down
  const exempt = vm.wind.ms !== null && vm.th.s1Wind !== null && vm.wind.ms < vm.th.s1Wind;
  const s2 = vm.th.s2Wind;
  const fullClose = vm.wind.ms !== null && s2 !== null && vm.wind.ms >= s2;
  if (wind.length) {
    if (vm.th.s1Wind === null) pills.push({ k: "風向守衛", t: `${windTxt} · 風速閾值未設定，豁免無法判定`, type: "na" });
    else if (vm.wind.ms === null) pills.push({ k: "風向守衛", t: `${windTxt} · 無風速數據，豁免無法判定`, type: "na" });
    else if (!exempt) pills.push({ k: "風向守衛", t: `${windTxt} · 未豁免，阻擋該側開啟`, type: "wind" });
    else pills.push({ k: "風向守衛", t: `${windTxt} · 經風速豁免不阻擋`, type: "wind" });
  }
  if (raining && wind.length) pills.push({ k: "下雨", t: "雨閉系作用中（迎風側）", type: "rain" });
  if (fullClose) pills.push({ k: "風速", t: `${vm.wind.ms.toFixed(1)} ≥ s2 ${s2} m/s · 迎風側全閉`, type: "wind" });
  const s1Low = vm.th.s1Low;
  const s2Low = vm.th.s2Low;
  if (range) {
    const belowS2 = range.all.filter((t) => s2Low !== null && t < s2Low);
    if (belowS2.length === range.all.length) pills.push({ k: `${range.all.length} 區溫`, t: `全低於 s1/s2 閘門（${s1Low}/${s2Low}°C）`, type: "temp" });
    else if (belowS2.length) pills.push({ k: `${belowS2.length} 區溫`, t: `低於 s2 閘門 ${s2Low}°C`, type: "temp" });
  }
  if (!pills.length) return mk([
    { k: "", t: "沒下雨", type: "rain" },
    { k: "風向守衛", t: "通過", type: "wind" },
    !range ? { k: "區溫", t: "無感測數據", type: "na" } : s2Low === null ? { k: "區溫", t: "閾值未設定", type: "na" } : { k: "區溫", t: "達閘門", type: "temp" },
  ], "ok", "可開啟");
  // blocked if any hard blocker (rain on windward, guard not exempt, full close, or all zones below).
  // A null s1 wind threshold / missing wind speed leaves the guard UNDECIDED — it
  // must NOT hard-block (that would assert a closure the automation can't confirm).
  const hardBlock = (raining && wind.length) || (wind.length && vm.th.s1Wind !== null && vm.wind.ms !== null && !exempt) || fullClose || (range && s2Low !== null && range.all.every((t) => t < s2Low));
  return mk(pills, hardBlock ? "blocked" : "partial", hardBlock ? "開啟受阻" : "部分受限");
}

// ---- M5: integration source layer (v0.18.0) ----
//
// The companion integration `uninus_greenhouse_rollup_causal` exposes verdict
// sensors (per roll-up), provenance sensors (per roll-up) and a causal-feed
// sensor (per entry). When present they become the card's source for the
// causal surfaces; the domain functions above stay untouched, so the parity
// contract with the integration's logic.py is unaffected — this layer only
// READS the integration's outputs and compares them against the self-computed
// pass (dual-run drift detection).
//
// Detection is by attribute fingerprint (no config, no entity registry):
//   verdict sensor    pills[] + gates[] + head + level
//                     (+ cover/side/order since integration v0.3.2)
//   provenance sensor cover + recent[] + record_count
//   feed sensor       feed[] + stats + covers[]

const STATE_TXT = Object.freeze({
  open: "開啟",
  closed: "關閉",
  opening: "開啟中",
  closing: "關閉中",
  unavailable: "無法使用",
  unknown: "未知",
});

function stateTxt(s) {
  return STATE_TXT[s] || (typeof s === "string" && s ? s : "?");
}

// Scan hass states for the integration's sensors, bucketed by fingerprint.
// Order matters: verdict first (its attrs are the most distinctive), then
// provenance, then feed — the branches are mutually exclusive in practice.
export function detectIntegration(states) {
  const verdicts = [];
  const provs = [];
  const feeds = [];
  for (const eid of Object.keys(states || {})) {
    if (!eid.startsWith("sensor.")) continue;
    const s = states[eid];
    const a = s && s.attributes;
    if (!a || typeof a !== "object") continue;
    if (
      Array.isArray(a.pills) &&
      Array.isArray(a.gates) &&
      a.head !== undefined &&
      a.level !== undefined
    ) {
      verdicts.push({ id: eid, st: typeof s.state === "string" ? s.state : "", a });
    } else if (a.cover !== undefined && Array.isArray(a.recent) && a.record_count !== undefined) {
      provs.push({ id: eid, a });
    } else if (Array.isArray(a.feed) && a.stats && Array.isArray(a.covers)) {
      feeds.push({ id: eid, a });
    }
  }
  return { verdicts, provs, feeds };
}

// Match one card roll-up to its integration verdict sensor. Primary key: the
// cover entity (integration v0.3.2+ exposes `cover`); a shared cover (test
// fixtures point several roll-ups at one cover) refines by side+level, then
// `order`. Pre-v0.3.2 sensors carry no cover → side+level fallback (verdicts
// are per-level, so identical within an entry).
export function matchVerdict(rollup, verdicts) {
  if (!rollup || !verdicts || !verdicts.length) return null;
  let cands = rollup.id ? verdicts.filter((v) => v.a.cover === rollup.id) : [];
  if (cands.length > 1) {
    const sl = cands.filter((v) => v.a.side === rollup.side && v.a.level === rollup.level);
    if (sl.length) cands = sl;
  }
  if (!cands.length) {
    cands = verdicts.filter((v) => v.a.side === rollup.side && v.a.level === rollup.level);
  }
  if (!cands.length) return null;
  if (cands.length > 1 && rollup.order != null) {
    const byOrder = cands.filter((v) => v.a.order === rollup.order);
    if (byOrder.length) cands = byOrder;
  }
  const v = cands[0];
  return {
    st: v.st,
    head: v.a.head,
    sub: v.a.sub,
    pills: Array.isArray(v.a.pills) ? v.a.pills : [],
    reasons: Array.isArray(v.a.reasons) ? v.a.reasons : null,
    gates: Array.isArray(v.a.gates) ? v.a.gates : null,
    id: v.id,
  };
}

// Match one card roll-up to its integration provenance sensor (keyed by
// cover+side+level, cover-only fallback).
export function matchProvenance(rollup, provs) {
  if (!rollup || !rollup.id || !provs || !provs.length) return null;
  let p =
    provs.find((x) => x.a.cover === rollup.id && x.a.side === rollup.side && x.a.level === rollup.level) ||
    provs.find((x) => x.a.cover === rollup.id);
  if (!p) return null;
  return {
    id: p.id,
    last: p.a.last_action && typeof p.a.last_action === "object" ? p.a.last_action : null,
    recent: Array.isArray(p.a.recent) ? p.a.recent : [],
    count: Number.isFinite(Number(p.a.record_count)) ? Number(p.a.record_count) : 0,
  };
}

// One persisted causal record → a card feed item (same {t, a, n, inf} shape
// the v1 inferred feed produces, but inf=false: these are recorded facts).
export function factFeedItem(rec) {
  if (!rec || typeof rec !== "object") return null;
  const a =
    rec.actor === "automation"
      ? rec.automation_name || rec.automation || "自動化"
      : rec.actor === "manual"
        ? "手動"
        : "不明";
  const n =
    `${rec.summary || a} · ${stateTxt(rec.from_state)}→${stateTxt(rec.to_state)}` +
    (rec.position != null && rec.position !== "" ? ` · ${rec.position}%` : "");
  return { t: fmtLocalTime(rec.ts), a, n, inf: false, ts: typeof rec.ts === "string" ? rec.ts : "" };
}

// The provenance sensor's last record → {prov, provNote} for a roll-up.
// join != "none" means the actor was attributed (automation/manual) = fact;
// join == "none" stays honestly unknown (no mis-attribution).
export function provFromRecord(rec) {
  if (!rec || typeof rec !== "object") return null;
  const fact = !!rec.join && rec.join !== "none";
  const when = fmtLocalTime(rec.ts);
  const trans =
    `${stateTxt(rec.from_state)}→${stateTxt(rec.to_state)}` +
    (rec.position != null && rec.position !== "" ? ` · ${rec.position}%` : "");
  const who = rec.actor === "automation" && rec.automation_name ? `（${rec.automation_name}）` : "";
  return {
    prov: fact ? "fact" : "unknown",
    note:
      `${rec.summary || "不明"}${who} · ${when} · ${trans}` +
      (fact ? "" : "（無可歸屬 context）"),
  };
}

// Dual-run comparison: self-computed verdict vs the integration's. Compares
// st/head/sub (sub = the joined pills, so it covers pill content too).
// reasons text is NOT compared — zone labels legitimately differ between the
// card config and the integration entry.
export function compareVerdicts(selfV, integrationV) {
  const out = [];
  if (!selfV || !integrationV) return out;
  for (const f of ["st", "head", "sub"]) {
    if (selfV[f] !== integrationV[f]) out.push({ field: f, self: selfV[f], integration: integrationV[f] });
  }
  return out;
}

// Attach the integration layer to a resolved view model (mutates rollups'
// prov/provNote and feed; adds vm.integrated). Always produces a uniform
// vm.integrated shape so renderers need no null dances:
//   verdictsByLevel {up, down} — first matched verdict per level (banner)
//   byRollup {key: {verdict?, prov?}} — per-roll-up sources (tip/detail)
//   feed / feedEntity — fact feed when a feed sensor watches any of our covers
//   mismatches — dual-run drift entries (card logs them, deduplicated)
export function attachIntegration(vm, states) {
  const integ = detectIntegration(states || {});
  const byRollup = {};
  const verdictsByLevel = { up: null, down: null };
  const mine = new Set((vm.rollups || []).map((r) => r.id).filter(Boolean));

  for (const r of vm.rollups || []) {
    const iv = matchVerdict(r, integ.verdicts);
    const pv = matchProvenance(r, integ.provs);
    if (!iv && !pv) continue; // no integration source → stays on the self path
    const slot = byRollup[r.key] || (byRollup[r.key] = {});
    if (iv) {
      slot.verdict = iv;
      if (!verdictsByLevel[r.level]) verdictsByLevel[r.level] = iv;
    }
    if (pv) {
      slot.prov = pv;
      const pf = provFromRecord(pv.last);
      if (pf) {
        r.prov = pf.prov;
        r.provNote = pf.note;
      } else {
        // Connected but no records yet — honest "no records", not the v1
        // "not wired" note.
        r.prov = "unknown";
        r.provNote = "溯源已接通·尚無記錄";
      }
    }
  }

  // Dual-run comparison per level (verdicts are per-level and identical
  // within one entry — compare once per level against the first match).
  const mismatches = [];
  for (const lv of ["up", "down"]) {
    const iv = verdictsByLevel[lv];
    if (!iv) continue;
    for (const m of compareVerdicts(computeVerdict(lv, vm), iv)) {
      mismatches.push({ level: lv, entity: iv.id, ...m });
    }
  }

  // Fact feed: the first feed sensor watching any of our covers replaces the
  // best-effort inferred feed — even when empty (an empty fact feed is the
  // truth, not missing data). Records carry their current side/level from the
  // integration's enrichment; records for covers nobody watches anymore have
  // no level and are dropped from the level feeds.
  let feedSensor = null;
  for (const f of integ.feeds) {
    if (Array.isArray(f.a.covers) && f.a.covers.some((c) => mine.has(c))) {
      feedSensor = f;
      break;
    }
  }
  let factFeed = null;
  if (feedSensor) {
    factFeed = { up: [], down: [] };
    const recs = Array.isArray(feedSensor.a.feed) ? feedSensor.a.feed : [];
    for (const rec of recs) {
      const item = factFeedItem(rec);
      if (!item) continue;
      if (rec && (rec.level === "up" || rec.level === "down")) factFeed[rec.level].push(item);
    }
    const max = (vm.cfg && vm.cfg.feed_max) || 3;
    factFeed.up = factFeed.up.slice(0, max);
    factFeed.down = factFeed.down.slice(0, max);
    vm.feed = factFeed;
  }

  vm.integrated = { verdictsByLevel, byRollup, feed: factFeed, feedEntity: feedSensor ? feedSensor.id : null, mismatches };
  return vm.integrated;
}