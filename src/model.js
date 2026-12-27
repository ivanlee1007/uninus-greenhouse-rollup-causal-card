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
// Verdict source (v0.24.0): this file's own computation is the sole
// authority for verdicts and per-side reasons. The card no longer reads
// any backend-integration sensors (that layer was removed in v0.24.0);
// drive-side causality comes from the rule engine via `attachEngine`.
// Provenance stays honest: "unknown" (無法推定) — engine hit records
// prove a rule fired, never who moved a cover. (v0.28.0: the card no
// longer reads any automation.* entity; the inferred recent-action feed
// was removed.)
// v0.29.0: the engine layer accepts an OPTIONAL entity-group member map
// (egMap) fetched by the card via WS — it only enriches group-action
// matching/display; detection stays states-only. The 規則 drawer became a
// slim index and the engine feed moved to a dedicated 命中紀錄 page.

export const SIDES = Object.freeze(["北", "東", "南", "西"]);

// Shared card-EDITOR UI state. hui-dialog-edit-card RE-CREATES the preview card (a
// fresh instance) on every config-changed, so instance fields would reset mid-edit:
// kicking the user out of "編輯佈局" after each drag, snapping open drawers shut, and
// clearing the selected side. Keeping these at module scope lets a re-created card
// resume the same state. The editor resets this when the dialog closes (its
// disconnectedCallback). Deliberately NOT part of the saved card config — it is
// transient session state, and dashboard cards never read or write it.
export const EDIT_STATE = { mode: false, locked: false, hitPage: false, rulesOpen: false, selRollup: null };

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

  // v0.27.0: rule-engine group auto-control switches, rendered as clickable
  // header pills (one per configured group). Entries: {entity, label?}. The
  // old automation on/total count pill was removed together with this feature.
  auto_switches: Object.freeze([]),
  feed_max: 3,
  show_rules: true,
  hover_reasons: true,

  // v0.30.0: user-selectable text-scale levels for the verdict banner and the
  // 命中紀錄 page (editor 基本 tab; values map to FONT_LEVELS multipliers).
  verdict_font: "m",
  hit_font: "m",
});

// v0.30.0: discrete font-scale levels (multipliers over the card's --fs base).
export const FONT_LEVELS = Object.freeze({ s: 0.85, m: 1, l: 1.15, xl: 1.35 });
export const FONT_LEVEL_OPTIONS = Object.freeze([
  { value: "s", label: "小" },
  { value: "m", label: "中（預設）" },
  { value: "l", label: "大" },
  { value: "xl", label: "特大" },
]);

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
    auto_switches: resolveAutoSwitchConfigs(c),
    feed_max: Math.max(1, Math.min(8, num(c.feed_max, DEFAULT_CONFIG.feed_max))),
    show_rules: bool(c.show_rules, true),
    hover_reasons: bool(c.hover_reasons, true),
    verdict_font: Object.prototype.hasOwnProperty.call(FONT_LEVELS, c.verdict_font) ? c.verdict_font : "m",
    hit_font: Object.prototype.hasOwnProperty.call(FONT_LEVELS, c.hit_font) ? c.hit_font : "m",
  };
}

export function getStubConfig() {
  const c = normalizeConfig({});
  // No `type` key (family v0.3.2 lesson): hui-dialog-create-card seeds
  // {type: 'custom:<tag>'} and spreads this stub over it — a stub-carried
  // type would overwrite the correct prefixed type and disable Save.
  return {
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

// Config parsing for the v0.27.0 auto-control switch pills: keep valid,
// deduplicated entries; drop junk silently (the editor only produces valid
// rows; YAML users get the same lenient normalization as every other field).
function resolveAutoSwitchConfigs(c) {
  const raw = Array.isArray(c.auto_switches) ? c.auto_switches : [];
  const out = [];
  const seen = new Set();
  for (const it of raw) {
    if (!it || typeof it !== "object") continue;
    const entity = typeof it.entity === "string" ? it.entity.trim() : "";
    if (!isEntity(entity) || seen.has(entity)) continue;
    seen.add(entity);
    const label = typeof it.label === "string" ? it.label.trim() : "";
    out.push(label ? { entity, label } : { entity });
  }
  return out;
}

// ---- auto-control switch pills (v0.27.0) ----
//
// Pure state reader for the clickable header pills: one per configured
// rule-engine group auto-control switch. State comes straight from the switch
// entity — on = 自動 (armed), off = 手動 (paused), anything else
// (missing/unavailable/unknown) = inert 無法判定. The click handling
// (switch.turn_on / turn_off + confirm dialog) lives in card.js; this layer
// only reads.
export function resolveAutoSwitches(cfg, states) {
  const out = [];
  for (const sw of (cfg && cfg.auto_switches) || []) {
    const s = states && states[sw.entity];
    const st = s && typeof s.state === "string" ? s.state : null;
    let state = "unknown";
    if (!s) state = "missing";
    else if (st === "on") state = "on";
    else if (st === "off") state = "off";
    // Label chain: configured label → friendly_name minus the engine's
    // 「自動控制」 suffix → entity id.
    let label = (sw.label || "").trim();
    if (!label && s && s.attributes && typeof s.attributes.friendly_name === "string") {
      label = s.attributes.friendly_name.replace(/\s*自動控制\s*$/, "").trim();
    }
    if (!label) label = sw.entity;
    out.push({ entity: sw.entity, label, state });
  }
  return out;
}

// v0.30.2: manual mode = automation configured but no auto switch is on —
// the verdict banner then carries a 只判斷 annotation (nothing drives).
export function manualMode(vm) {
  const asw = (vm && vm.autoSwitches) || [];
  return asw.length > 0 && !asw.some((s) => s && s.state === "on");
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

// ---- the resolver: hass.states + config → view model ----
export function resolveRollup(hass, rawConfig, egMap) {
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
      provNote: "溯源未接通 · 位置為 cover 回報估算",
      changed: r.cover ? fmtLocalTime(lastChangedOf(states, r.cover)) : "",
    };
  });
  const covers = { up: {}, down: {} };
  for (const r of rollups) {
    const cell = covers[r.level][r.side];
    if (!cell || r.order < cell.order) covers[r.level][r.side] = r;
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

  const vm = { cfg, level: cfg.level, north_dir: cfg.north_dir, wind: { ms: windMs, dirText: windDirText, dir: windDir }, rain: { text: rainText, raining, boolOn: rainBool === "on", mismatch: rainMismatch }, out: { t: outT, h: outH }, zones, th, covers, rollups, autoSwitches: resolveAutoSwitches(cfg, states), snapshot };
  // Attach the engine layer (read-only): when rule-engine sensors are
  // present they fill vm.engine (drive-side causality only — verdicts and
  // provenance stay on the self-computed pass above). egMap (v0.29.0,
  // optional) is the entity-group member map fetched via WS by the card —
  // it only enriches group-action matching/display; detection stays states-only.
  attachEngine(vm, states, egMap);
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
  // v0.30.0 (user): conditional wording — the pill states the windward FACT
  // (e.g. 北側迎風); the strong-wind consequence moves to the hover title.
  const windPill = () => (wind.length
    ? { k: "", t: `${wind.join("·")}側迎風`, type: "windward", title: `${wind.join("·")}側為強風關閉標的側` }
    : { k: "", t: "無迎風側", type: "windward" });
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
      windPill(),
    ], "ok", "可開啟");
    pills.push(windPill());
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


// ---- Engine layer (v0.25.0): rule-engine sensors, read-only ----
//
// The rule engine (`uninus_greenhouse_rule_engine`) exposes per-rule result
// sensors, per-group summary sensors, an entry-level feed sensor and
// per-group fault sensors. They are detected by attribute fingerprint (no
// config, no WS), matched to roll-ups by action target only (engine records
// carry no cover/side/level), and attached as `vm.engine`. This layer never
// touches verdicts, provenance or the inferred feed: engine records prove
// a rule fired, not who moved a cover.

const COVER_KINDS = Object.freeze(["cover_open", "cover_close", "cover_stop", "cover_set_position"]);
const ENGINE_NO_READING = new Set([null, "", "unknown", "unavailable", "none"]);
export const OP_SYMBOL = Object.freeze({ gt: ">", lt: "<", ge: "≥", le: "≤", eq: "=", ne: "≠" });

export function fmtEpochTime(ts) {
  if (ts === null || ts === undefined || ts === "") return "";
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n)) return "";
  const d = new Date(n * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (x) => String(x).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function detectEngine(states) {
  const results = [];
  const summaries = [];
  const feeds = [];
  const faults = [];
  const demands = [];
  for (const eid of Object.keys(states || {})) {
    const s = states[eid];
    const a = s && s.attributes;
    if (!a || typeof a !== "object") continue;
    if (Array.isArray(a.actions) && Array.isArray(a.conditions) && a.actuation_enabled !== undefined) {
      results.push({ id: eid, st: typeof s.state === "string" ? s.state : "", a });
    } else if (Array.isArray(a.rules) && a.enabled_count !== undefined) {
      summaries.push({ id: eid, st: typeof s.state === "string" ? s.state : "", a });
    } else if (Array.isArray(a.recent) && a.record_count !== undefined && a.actuation_enabled !== undefined && a.semantics !== undefined) {
      feeds.push({ id: eid, a });
    } else if (eid.startsWith("binary_sensor.") && Array.isArray(a.faults)) {
      faults.push({ id: eid, st: typeof s.state === "string" ? s.state : "", a });
    } else if (a.target && typeof a.demand_on === "boolean" && typeof a.armed === "boolean" && Array.isArray(a.members)) {
      demands.push({ id: eid, st: typeof s.state === "string" ? s.state : "", a });
    }
  }
  return { results, summaries, feeds, faults, demands };
}

function isNoReading(v) {
  return ENGINE_NO_READING.has(v);
}

export function engineConditionChips(snaps, curLabel) {
  // v0.31.1: live engine chips default to 最近評估 — the value is the sensor
  // reading at the engine's LAST evaluation (near-real-time, not literally
  // "now"). History (fire-time) snapshots pass 當時 (v0.30.1: engine records
  // store values AT FIRE TIME; a flat now-label made past records look live).
  const label = curLabel || "最近評估";
  const out = [];
  for (const s of snaps || []) {
    if (!s || typeof s !== "object") continue;
    const cur = s.current;
    if (s.kind === "compare") {
      const cls = isNoReading(cur) || s.resolved === null || s.resolved === undefined
        ? "wn"
        : s.matched ? "ok" : "no";
      out.push({ k: s.sensor || "", cls, txt: `${OP_SYMBOL[s.op] || s.op || "?"} ${s.resolved ?? "—"} · ${label} ${cur ?? "—"}` });
    } else if (s.kind === "band") {
      const cls = isNoReading(cur) || s.low === null || s.low === undefined || s.high === null || s.high === undefined
        ? "wn"
        : s.matched ? "ok" : "no";
      out.push({ k: s.sensor || "", cls, txt: `${s.zone || "?"}（${s.low ?? "—"}–${s.high ?? "—"}，${label} ${cur ?? "—"}，判定 ${s.computed_zone || "?"}）` });
    } else if (s.kind === "state") {
      const cls = isNoReading(cur) ? "wn" : s.matched ? "ok" : "no";
      out.push({ k: s.sensor || "", cls, txt: `${s.op === "ne" ? "≠" : "="} ${s.value ?? "—"} · ${label} ${cur ?? "—"}` });
    }
  }
  return out;
}

// v0.29.0 (option B): entity-group member map {gid → {name, members}} —
// fetched by the card via WS (entity_groups_list) and passed down as an
// OPTIONAL argument. Detection stays states-only; egMap only enriches
// group-action matching/display. Without it the card degrades to
// direct-target matching (group-only rules simply don't tie to the card).
export function egMembers(egMap, gid) {
  const g = egMap && gid ? egMap[gid] : null;
  return g && Array.isArray(g.members) ? g.members : [];
}

// True when one action's drive targets include the given cover entity —
// directly (a.target) or through an entity group whose members the egMap
// resolves. Non-cover kinds never match.
export function actionCovers(action, coverId, egMap) {
  if (!action || !coverId || !COVER_KINDS.includes(action.kind)) return false;
  if (action.target === coverId) return true;
  return !!(action.group && egMembers(egMap, action.group).includes(coverId));
}

export function matchEngineRules(rollup, engine, egMap) {
  if (!rollup || !rollup.id || !engine) return [];
  const summaries = new Map((engine.summaries || []).map((s) => [s.a.group_id, s]));
  const faults = new Map((engine.faults || []).map((f) => [f.a.group_id, f]));
  const matched = [];
  for (const r of engine.results || []) {
    const acts = Array.isArray(r.a.actions) ? r.a.actions : [];
    if (!acts.some((a) => actionCovers(a, rollup.id, egMap))) continue;
    const sum = summaries.get(r.a.group_id);
    matched.push({
      id: r.a.rule_id,
      name: (r.a.rule && r.a.rule.name) || r.a.group || r.a.rule_id || "",
      group: r.a.group || (sum && sum.a.name) || "",
      groupId: r.a.group_id,
      lane: r.a.lane || "",
      trigger: r.a.trigger || "level",
      matched: !!r.a.matched,
      state: r.st,
      cooldown: Number.isFinite(Number(r.a.cooldown)) ? Number(r.a.cooldown) : 0,
      lastFired: Number.isFinite(Number(r.a.last_fired)) ? Number(r.a.last_fired) : null,
      firedCount: Number.isFinite(Number(r.a.fired_count)) ? Number(r.a.fired_count) : 0,
      actuationEnabled: r.a.actuation_enabled !== undefined ? !!r.a.actuation_enabled : null,
      autoMaster: sum ? !!sum.a.auto_master : null,
      enabled: sum ? !!sum.a.enabled : null,
      durationSeconds: r.a.rule && Number.isFinite(Number(r.a.rule.duration_seconds)) ? Number(r.a.rule.duration_seconds) : 0,
      maxRuntimeSeconds: r.a.rule && Number.isFinite(Number(r.a.rule.max_runtime_seconds)) ? Number(r.a.rule.max_runtime_seconds) : 0,
      chips: engineConditionChips(r.a.conditions),
      actions: acts.map((a) => ({ kind: a.kind, target: a.target, data: a.data || {}, group: a.group || "", members: a.group ? egMembers(egMap, a.group) : [] })),
      faults: (faults.get(r.a.group_id) && faults.get(r.a.group_id).a.faults) || [],
    });
  }
  matched.sort((x, y) => (Number(y.matched) - Number(x.matched)) || ((y.lastFired || 0) - (x.lastFired || 0)) || String(x.name).localeCompare(String(y.name)));
  return matched;
}

export function engineActionText(a, egMap) {
  if (!a) return "";
  const status = a.status ? `（${a.status === "executed" ? "已執行" : a.status === "failed" ? "失敗" : a.status === "skipped" ? "跳過" : a.status === "record-only" ? "僅記錄" : a.status}）` : "";
  const feedback = a.feedback === "confirmed" ? " · 已確認" : a.feedback === "unconfirmed" ? " · 未確認" : "";
  let tgt = a.target;
  if (!tgt && a.group) {
    // v0.29.0: entity-group actions resolve to name+members when the
    // card's WS-fetched egMap knows the group; otherwise the raw gid.
    const g = egMap && egMap[a.group];
    tgt = g && g.name
      ? `實體群組「${g.name}」` + (Array.isArray(g.members) && g.members.length ? `（${g.members.join("、")}）` : "")
      : `實體群組 ${a.group}`;
  }
  return `${a.kind}${tgt ? " → " + tgt : ""}${status}${feedback}`;
}

export function engineFeedItem(rec, egMap) {
  if (!rec || typeof rec !== "object") return null;
  const conds = Array.isArray(rec.conditions) ? rec.conditions : [];
  const matched = conds.filter((c) => c && c.matched).length;
  const total = conds.length;
  const acts = Array.isArray(rec.actions) ? rec.actions : [];
  const n =
    (rec.cooldown_skipped ? "冷卻跳過 · " : "") +
    `命中條件 ${matched}/${total}` +
    (acts.length ? " · " + acts.map((a) => engineActionText(a, egMap)).join("；") : " · 無動作");
  return {
    t: fmtEpochTime(rec.ts),
    a: "引擎 · " + (rec.rule || ""),
    n,
    ts: typeof rec.ts === "number" ? rec.ts : Number(rec.ts),
    engine: true,
    // v0.29.0: raw payloads for the 命中紀錄 page (leaf chips + action rows).
    conds,
    acts,
    // v0.30.1: engine records store fire-time snapshots — label 當時, not 現在.
    chips: engineConditionChips(conds, "當時"),
    group: rec.group || "",
    recOnly: acts.some((a) => a && a.status === "record-only"),
    cooldownSkipped: !!rec.cooldown_skipped,
  };
}

function engineLastDrive(records, coverId, egMap) {
  for (const rec of records || []) {
    if (!rec || typeof rec !== "object") continue;
    const acts = Array.isArray(rec.actions) ? rec.actions : [];
    if (!acts.some((a) => actionCovers(a, coverId, egMap))) continue;
    const matched = (rec.conditions || []).filter((c) => c && c.matched).length;
    return {
      group: rec.group || "",
      rule: rec.rule || "",
      t: fmtEpochTime(rec.ts),
      matchedConditions: `${matched}/${(rec.conditions || []).length}`,
      actions: acts.map((a) => engineActionText(a, egMap)).join("；"),
      cooldownSkipped: !!rec.cooldown_skipped,
      lane: rec.lane || "",
    };
  }
  return null;
}

function fnum(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

// v0.29.0: join summary sensors (full rule lists) with result sensors
// (condition snapshots + actions) into per-group rows for the 規則 drawer's
// slim index and the 命中紀錄 page. A group is RELEVANT when any of its
// rules drives one of this card's roll-ups — directly or through an entity
// group whose members the (optional) egMap resolves. Without egMap,
// group-only rules can't tie to the card and such groups drop out
// (graceful degrade — direct-target rules still keep the group relevant).
function engineGroups(engine, mine, egMap) {
  const groups = [];
  const resultsByGroup = new Map();
  for (const r of engine.results || []) {
    const gid = r.a.group_id;
    if (!gid) continue;
    if (!resultsByGroup.has(gid)) resultsByGroup.set(gid, []);
    resultsByGroup.get(gid).push(r);
  }
  const faultByGroup = new Map((engine.faults || []).map((f) => [f.a.group_id, f]));
  for (const s of engine.summaries || []) {
    const gid = s.a.group_id;
    if (!gid) continue;
    const gRes = resultsByGroup.get(gid) || [];
    const relevant = gRes.some((r) =>
      (Array.isArray(r.a.actions) ? r.a.actions : []).some((a) =>
        COVER_KINDS.includes(a.kind) &&
        (mine.has(a.target) || !!(a.group && egMembers(egMap, a.group).some((m) => mine.has(m))))
      )
    );
    if (!relevant) continue;
    const byRule = new Map(gRes.map((r) => [r.a.rule_id, r]));
    const rules = (Array.isArray(s.a.rules) ? s.a.rules : []).map((rr) => {
      const res = byRule.get(rr.id) || null;
      const ra = (res && res.a) || {};
      const conds = Array.isArray(ra.conditions) ? ra.conditions : [];
      const acts = Array.isArray(ra.actions) ? ra.actions : [];
      return {
        id: rr.id || "",
        name: rr.name || "",
        enabled: rr.enabled !== false,
        lane: rr.lane || "",
        trigger: rr.trigger || "level",
        matched: res ? !!ra.matched : !!rr.matched,
        lastFired: fnum(res ? ra.last_fired : rr.last_fired, null),
        firedCount: fnum(res ? ra.fired_count : rr.fired_count, 0),
        cooldown: fnum(ra.cooldown, 0),
        actuationEnabled: ra.actuation_enabled !== undefined ? !!ra.actuation_enabled : null,
        conds,
        acts,
        chips: engineConditionChips(conds),
        state: res ? res.st : "",
      };
    });
    const fb = faultByGroup.get(gid);
    groups.push({
      groupId: gid,
      name: s.a.name || gid,
      autoMaster: s.a.auto_master !== undefined ? !!s.a.auto_master : null,
      actuationEnabled: s.a.actuation_enabled !== undefined ? !!s.a.actuation_enabled : null,
      enabledCount: fnum(s.a.enabled_count, rules.filter((r) => r.enabled).length),
      matchedCount: fnum(s.a.matched, rules.filter((r) => r.matched && r.enabled).length),
      locked: !!s.a.locked,
      faults: (fb && Array.isArray(fb.a.faults) && fb.a.faults) || (Array.isArray(s.a.faults) ? s.a.faults : []),
      rules,
    });
  }
  return groups;
}

// v0.31.0 (方案乙): synthesize the engine's CURRENT matched rules into the
// one-line conclusion shown on the verdict banner's main line (引擎判斷：…).
// Scope: rules that are matched && not-disabled AND drive one of this card's
// covers at the banner's level — byRollup is already relevance-filtered per
// roll-up, so this just aggregates their actions. A group action displays the
// group's name with its level suffix stripped (the banner is level-scoped, so
// 「1區上捲揚」→「1區」); a direct cover action displays the roll-up label.
// Conflict = the same cover is both opened and closed by matched rules.
export function engineVerdictSynthesis(vm, egMap, level) {
  const eng = vm && vm.engine;
  if (!eng || !eng.present) return { present: false, text: "", conflict: false, recordOnly: false, matched: 0 };
  const labelByCover = new Map();
  for (const r of vm.rollups || []) if (r.id) labelByCover.set(r.id, r.label || r.id);
  const lv = level || "";
  const VERB = { cover_open: "開啟", cover_close: "關閉", cover_stop: "停止", cover_set_position: "設定位置" };
  const ORDER = ["cover_open", "cover_close", "cover_stop", "cover_set_position"];
  const membersOf = {};
  const dispOf = {};
  for (const k of ORDER) { membersOf[k] = new Set(); dispOf[k] = new Map(); }
  let matched = 0;
  for (const r of vm.rollups || []) {
    if (lv && r.level && r.level !== lv) continue;
    const slot = eng.byRollup[r.key];
    if (!slot) continue;
    for (const rule of slot.rules || []) {
      if (!rule.matched || rule.enabled === false) continue;
      matched++;
      for (const a of rule.actions || []) {
        if (!COVER_KINDS.includes(a.kind) || !VERB[a.kind]) continue;
        const mem = membersOf[a.kind];
        const disp = dispOf[a.kind];
        if (a.target) {
          mem.add(a.target);
          disp.set(a.target, labelByCover.get(a.target) || a.target);
        } else if (a.group) {
          for (const m of egMembers(egMap, a.group)) mem.add(m);
          const g = egMap && egMap[a.group];
          const gn = g && g.name ? g.name.replace(/上捲揚$/, "").replace(/下捲揚$/, "") : "";
          disp.set("g:" + a.group, gn || "實體群組");
        }
      }
    }
  }
  const conflict = [...membersOf.cover_open].some((c) => membersOf.cover_close.has(c));
  const recordOnly = eng.actuationEnabled === false || manualMode(vm);
  const joinDisp = (k) => [...dispOf[k].values()].join("、");
  let text;
  if (!matched) {
    text = "目前無規則命中";
  } else if (conflict) {
    text = "指令衝突：" + (joinDisp("cover_open") || "—") + " vs " + (joinDisp("cover_close") || "—");
  } else {
    const parts = [];
    for (const k of ORDER) if (dispOf[k].size) parts.push(VERB[k] + " " + joinDisp(k));
    text = parts.length ? parts.join(" · ") : "命中規則無捲揚動作";
  }
  if (recordOnly && matched) text += " · 僅記錄";
  return { present: true, text, conflict, recordOnly, matched };
}

export function attachEngine(vm, states, egMap) {
  const engine = detectEngine(states || {});
  const byRollup = {};
  const feedSensor = engine.feeds[0] || null;
  const records = feedSensor && Array.isArray(feedSensor.a.recent) ? feedSensor.a.recent : [];
  const mine = new Set((vm.rollups || []).map((r) => r.id).filter(Boolean));
  const feed = [];
  for (const rec of records) {
    const acts = rec && Array.isArray(rec.actions) ? rec.actions : [];
    // v0.29.0: entity-group actions (empty target) count when their members
    // include one of this card's covers — the old target-only filter silently
    // dropped every group-driven hit record.
    if (!acts.some((a) => COVER_KINDS.includes(a.kind) &&
        (mine.has(a.target) || !!(a.group && egMembers(egMap, a.group).some((m) => mine.has(m)))))) continue;
    const item = engineFeedItem(rec, egMap);
    if (item) feed.push(item);
  }
  feed.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const max = (vm.cfg && vm.cfg.feed_max) || 3;
  const demandByTarget = new Map((engine.demands || []).map((d) => [d.a.target, d.a]));
  for (const r of vm.rollups || []) {
    const rules = matchEngineRules(r, engine, egMap);
    const rawDemand = demandByTarget.get(r.id) || null;
    const demand = rawDemand
      ? { aggregate: rawDemand.demand_on ? "on" : "off", armed: !!rawDemand.armed, gated: !!rawDemand.gated, group: rawDemand.group || "", members: rawDemand.members || [] }
      : null;
    if (!rules.length && !engineLastDrive(records, r.id, egMap) && !demand) continue;
    const faults = [...new Set(rules.flatMap((x) => x.faults || []))];
    byRollup[r.key] = { rules, faults, lastDrive: engineLastDrive(records, r.id, egMap), demand };
  }
  vm.engine = {
    present: !!(engine.results.length || engine.summaries.length || engine.feeds.length || engine.faults.length || engine.demands.length),
    demands: Object.fromEntries([...demandByTarget.entries()].map(([target, a]) => [target, { aggregate: a.demand_on ? "on" : "off", armed: !!a.armed, gated: !!a.gated, group: a.group || "", members: a.members || [] }])),
    byRollup,
    groups: engineGroups(engine, mine, egMap),
    feed: feed.slice(0, max),
    feedEntity: feedSensor ? feedSensor.id : null,
    actuationEnabled: feedSensor ? !!feedSensor.a.actuation_enabled : null,
    semantics: feedSensor ? feedSensor.a.semantics : null,
  };
  return vm.engine;
}
