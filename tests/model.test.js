import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeConfig,
  getStubConfig,
  resolveRollup,
  windDirToKey,
  windwardSides,
  sideGates,
  computeVerdict,
  classifyAutomation,
  fmtLocalTime,
  fmtLocalStamp,
  detectIntegration,
  matchVerdict,
  matchProvenance,
  factFeedItem,
  provFromRecord,
  compareVerdicts,
  attachIntegration,
  SIDES,
  TRIOS,
  WIND_CLOSE_MAP,
  DEFAULT_CONFIG,
} from "../src/model.js";

// A fake hass.states mirroring the researched 靜安溫室 snapshot (2026-12-18 21:45).
function fakeStates() {
  const cover = (state, pos) => ({ state, attributes: { current_position: pos }, last_changed: "2026-12-18T06:20:00+00:00" });
  const sensor = (state, attrs = {}, lc = "2026-12-18T13:45:00+00:00") => ({ state, attributes: attrs, last_changed: lc });
  return {
    "sensor.uss_6490_z9s1_ws_wind_s_s_1": sensor("5.1", { unit_of_measurement: "m/s" }),
    "sensor.wind_dir": sensor("東", {}),
    "sensor.rain_state": sensor("沒下雨", {}),
    "input_boolean.xia_yu_zhuang_tai": { state: "on", attributes: {}, last_changed: "2026-12-18T13:40:00+00:00" },
    "sensor.uss_6490_z9s1_ws_t_s_1": sensor("18.1", { unit_of_measurement: "°C" }),
    "sensor.uss_6490_z9s1_ws_h_s_1": sensor("91.1", { unit_of_measurement: "%" }),
    "sensor.uss_5320_z1s1_air4_temp_s_1": sensor("18.7", {}),
    "sensor.uss_5320_z1s1_air4_humd_s_1": sensor("87.3", {}),
    "sensor.uss_5320_z3s1_air4_temp_s_1": sensor("18.6", {}),
    "sensor.uss_5320_z3s1_air4_humd_s_1": sensor("87.0", {}),
    "sensor.uss_5320_z4s1_air4_temp_s_1": sensor("19.8", {}),
    "sensor.uss_5320_z4s1_air4_humd_s_1": sensor("90.8", {}),
    "input_number.up_lift_wind_th": sensor("5.0", {}),
    "input_number.up_lift_low_temp_th": sensor("20.0", {}),
    "input_number.down_lift_s1_wind_th": sensor("7.0", {}),
    "input_number.down_lift_s2_wind_th": sensor("10.0", {}),
    "input_number.down_lift_s1_low_temp_th": sensor("25.0", {}),
    "input_number.down_lift_s2_low_temp_th": sensor("27.0", {}),
    "input_number.up_lift_position_n": sensor("1.0", {}),
    "input_number.up_lift_position_e": sensor("1.0", {}),
    "input_number.up_lift_position_s": sensor("1.0", {}),
    "input_number.up_lift_position_w": sensor("1.0", {}),
    "input_number.down_lift_position_n": sensor("0.0", {}),
    "input_number.down_lift_position_e": sensor("0.0", {}),
    "input_number.down_lift_position_s": sensor("0.0", {}),
    "input_number.down_lift_position_w": sensor("0.0", {}),
    "cover.bei_shang_juan_yang": cover("closed", 0),
    "cover.dong_shang_juan_yang": cover("closed", 0),
    "cover.nan_shang_juan_yang": cover("closed", 0),
    "cover.xi_shang_juan_yang": cover("closed", 0),
    "cover.bei_xia_juan_yang": cover("closed", 0),
    "cover.dong_xia_juan_yang": cover("open", 50),
    "cover.nan_xia_juan_yang": cover("open", 100),
    "cover.xi_xia_juan_yang": cover("open", 50),
    "automation.up_lift_condition_3": { state: "on", attributes: { friendly_name: "上捲揚-條件3-風太大關閉上捲揚", last_triggered: "2026-12-18T13:43:41+00:00" }, last_changed: "2026-12-18T13:43:41+00:00" },
    "automation.up_lift_condition_2": { state: "on", attributes: { friendly_name: "上捲揚-條件2-低溫時關閉上捲揚", last_triggered: "2026-12-18T12:13:34+00:00" }, last_changed: "2026-12-18T12:13:34+00:00" },
    "automation.up_lift_condition_1": { state: "on", attributes: { friendly_name: "上捲揚-條件1-下雨時關閉全部上捲揚", last_triggered: "2026-12-10T19:55:16+00:00" }, last_changed: "2026-12-10T19:55:16+00:00" },
    "automation.up_lift_condition_4_1": { state: "on", attributes: { friendly_name: "上捲揚-條件4.1-依環控值控制北1_西側上捲揚", last_triggered: "2026-12-18T03:46:36+00:00" }, last_changed: "2026-12-18T03:46:36+00:00" },
    "automation.down_lift_condition_4_2_2": { state: "on", attributes: { friendly_name: "下捲揚-條件4.2.2-依環控值開關東側下捲揚第2段", last_triggered: "2026-12-18T09:39:33+00:00" }, last_changed: "2026-12-18T09:39:33+00:00" },
  };
}
const hass = { states: fakeStates() };

test("windDirToKey maps zh-Hant and English bearings", () => {
  assert.equal(windDirToKey("東"), "東");
  assert.equal(windDirToKey("東北"), "東北");
  assert.equal(windDirToKey("E"), "東");
  assert.equal(windDirToKey("NE"), "東北");
  assert.equal(windDirToKey(""), "東"); // fallback
  assert.equal(windDirToKey(null), "東");
});

test("normalizeConfig falls back to defaults and rejects bad entities", () => {
  const c = normalizeConfig({ wind_speed: "not an entity", level: "down", title: "  my title " });
  assert.equal(c.wind_speed, DEFAULT_CONFIG.wind_speed); // invalid → default
  assert.equal(c.level, "down");
  assert.equal(c.title, "my title");
  assert.equal(c.cover.up_north, DEFAULT_CONFIG.cover.up_north);
  assert.equal(c.zones.length, 3);
  assert.deepEqual(c.zones[0].sides, ["北", "西"]);
});

test("normalizeConfig keeps valid overrides (user zones are source of truth)", () => {
  const c = normalizeConfig({ wind_speed: "sensor.my_wind", zones: [{ label: "自訂", sides: ["東"], temp: "sensor.t", humd: "sensor.h" }] });
  assert.equal(c.wind_speed, "sensor.my_wind");
  assert.equal(c.zones.length, 1); // variable count — no positional fallback to defaults
  assert.equal(c.zones[0].label, "自訂");
  assert.deepEqual(c.zones[0].sides, ["東"]);
  assert.equal(c.zones[0].temp, "sensor.t");
  assert.equal(c.zones[0].lux, ""); // lux optional → empty when unbound
});

test("normalizeConfig supports variable station count + lux + optional sides", () => {
  const d = normalizeConfig({});
  assert.equal(d.zones.length, 3); // no zones → built-in 靜安 defaults
  assert.equal(d.zones[0].lux, "");
  assert.deepEqual(d.zones[0].sides, ["北", "西"]);
  const u = normalizeConfig({
    zones: [
      { label: "A", sides: ["北", "東"], temp: "sensor.a_t", humd: "sensor.a_h", lux: "sensor.a_l" },
      { label: "B", temp: "sensor.b_t" },
      { label: "C" },
    ],
  });
  assert.equal(u.zones.length, 3);
  assert.equal(u.zones[0].lux, "sensor.a_l");
  assert.deepEqual(u.zones[0].sides, ["北", "東"]);
  assert.deepEqual(u.zones[1].sides, []); // optional sides → empty
  assert.equal(u.zones[1].humd, ""); // unbound → empty
  assert.equal(u.zones[2].temp, ""); // fully unbound station
  assert.equal(u.zones[2].label, "C");
});

test("resolveRollup reads environment, zones, thresholds from hass", () => {
  const vm = resolveRollup(hass, {});
  assert.equal(vm.wind.ms, 5.1);
  assert.equal(vm.wind.dir, "東");
  assert.equal(vm.rain.raining, false);
  assert.equal(vm.rain.text, "沒下雨");
  assert.equal(vm.rain.boolOn, true);
  assert.equal(vm.rain.mismatch, true); // boolean on but not raining
  assert.equal(vm.out.t, 18.1);
  assert.equal(vm.out.h, 91.1);
  assert.equal(vm.th.upWind, 5.0);
  assert.equal(vm.th.upLow, 20);
  assert.equal(vm.th.s2Low, 27);
  assert.equal(vm.zones.length, 3);
  assert.equal(vm.zones[0].t, 18.7);
  assert.equal(vm.zones[2].h, 90.8);
});

test("resolveRollup reads covers for both levels with position + provenance", () => {
  const vm = resolveRollup(hass, {});
  assert.equal(vm.covers.up["北"].name, "北上");
  assert.equal(vm.covers.up["北"].state, "closed");
  assert.equal(vm.covers.up["北"].pos, 0);
  assert.equal(vm.covers.down["東"].state, "open");
  assert.equal(vm.covers.down["東"].pos, 50);
  assert.equal(vm.covers.down["南"].pos, 100);
  assert.equal(vm.covers.up["東"].prov, "unknown"); // v1 best-effort
  assert.equal(vm.covers.up["北"].posKnown, true);
});

test("resolveRollup counts auto on/total and builds a best-effort feed", () => {
  const vm = resolveRollup(hass, {});
  assert.ok(vm.auto.up.total >= 4);
  assert.ok(vm.auto.up.on >= 1);
  assert.ok(Array.isArray(vm.feed.up));
  assert.ok(vm.feed.up.length >= 1);
  // feed rows: local time + friendly name + inferred note
  const row = vm.feed.up[0];
  assert.match(row.t, /^\d{2}:\d{2}$/);
  assert.ok(row.a.includes("上捲揚"));
  assert.equal(row.inf, true);
});

test("windwardSides marks the full windward sector (NE wind → 北+東) for both levels", () => {
  // A 東北 (NE) wind puts the north AND east sides into the wind. Both the
  // upper (WIND_CLOSE_MAP) and lower (TRIOS) maps use complete 90° sectors
  // (cardinal + its two adjacent inter-cardinals), so both sides must be marked.
  // Regression: 北 once lacked 東北, so an NE wind marked only 東.
  const stNE = fakeStates();
  stNE["sensor.wind_dir"] = { state: "東北", attributes: {}, last_changed: "2026-12-18T13:45:00+00:00" };
  const vmNE = resolveRollup({ states: stNE }, {});
  assert.deepEqual(windwardSides("up", vmNE), ["北", "東"]);
  assert.deepEqual(windwardSides("down", vmNE), ["北", "東"]);
  // Both maps follow the same complete-sector rule and now agree.
  assert.deepEqual(WIND_CLOSE_MAP["北"], ["北", "東北", "西北"]);
  assert.deepEqual(WIND_CLOSE_MAP, TRIOS);
  // A pure east wind still marks only 東.
  const vmE = resolveRollup(hass, {});
  assert.deepEqual(windwardSides("up", vmE), ["東"]);
  assert.deepEqual(windwardSides("down", vmE), ["東"]);
});

test("computeVerdict: up level blocked by wind (5.1≥5.0) + all zones below 20°C", () => {
  const vm = resolveRollup(hass, {});
  const v = computeVerdict("up", vm);
  assert.equal(v.st, "blocked");
  assert.equal(v.head, "開啟受阻");
  assert.match(v.sub, /風速 5\.1 ≥ 5 m\/s/);
  assert.match(v.sub, /全低於開啟閘門 20/);
});

test("computeVerdict: up level ok when wind below line and zones warm", () => {
  const states = fakeStates();
  states["sensor.uss_6490_z9s1_ws_wind_s_s_1"].state = "3.0"; // < 5.0
  states["sensor.uss_5320_z1s1_air4_temp_s_1"].state = "22";
  states["sensor.uss_5320_z3s1_air4_temp_s_1"].state = "23";
  states["sensor.uss_5320_z4s1_air4_temp_s_1"].state = "24";
  const vm = resolveRollup({ states }, {});
  const v = computeVerdict("up", vm);
  assert.equal(v.st, "ok");
  assert.equal(v.head, "可開啟");
});

test("computeVerdict: down level guard exempt when wind < s1", () => {
  const vm = resolveRollup(hass, {}); // wind 5.1 < s1 7.0 → exempt
  const v = computeVerdict("down", vm);
  assert.match(v.sub, /經風速豁免/);
});

test("sideGates: up shows temp gate; down shows guard + s1 + s2", () => {
  const vm = resolveRollup(hass, {});
  const upGates = sideGates("up", "東", vm);
  assert.equal(upGates.length, 1);
  assert.equal(upGates[0].k, "溫度閘門");
  assert.equal(upGates[0].ok, false); // 18.6 < 20
  const downGates = sideGates("down", "東", vm);
  assert.equal(downGates.length, 3);
  assert.deepEqual(downGates.map((g) => g.k), ["風向守衛", "s1 閘門", "s2 閘門"]);
  assert.equal(downGates[0].ok, true); // 東風 in trio but exempt (5.1<7)
  assert.equal(downGates[0].warn, true);
  assert.equal(downGates[1].ok, false); // 18.6 < 25
});

test("classifyAutomation maps friendly names to condition labels", () => {
  assert.equal(classifyAutomation("automation.up_lift_condition_1", "上捲揚-條件1-下雨時關閉全部上捲揚"), "下雨關閉");
  assert.equal(classifyAutomation("automation.up_lift_condition_2", "上捲揚-條件2-低溫時關閉上捲揚"), "低溫關閉");
  assert.equal(classifyAutomation("automation.up_lift_condition_3", "上捲揚-條件3-風太大關閉上捲揚"), "強風關閉");
  assert.equal(classifyAutomation("automation.up_lift_condition_4_1", "上捲揚-條件4.1-依環控值控制北1_西側上捲揚"), "環控開關");
});

test("fmtLocalTime / fmtLocalStamp format ISO timestamps", () => {
  assert.equal(fmtLocalTime("2026-12-18T13:43:41+00:00"), fmtLocalTime("2026-12-18T13:43:41+00:00"));
  assert.match(fmtLocalTime("2026-12-18T13:43:41+00:00"), /^\d{2}:\d{2}$/);
  assert.equal(fmtLocalTime(""), "");
  assert.equal(fmtLocalTime(null), "");
  assert.match(fmtLocalStamp("2026-12-18T13:45:00+00:00"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test("getStubConfig returns a usable default stub", () => {
  const stub = getStubConfig();
  assert.equal(stub.type, "custom:uninus-greenhouse-rollup-causal-card");
  assert.equal(stub.level, "up");
  assert.equal(stub.wind_speed, DEFAULT_CONFIG.wind_speed);
});

test("resolveRollup tolerates missing hass / missing entities", () => {
  const vm = resolveRollup({}, {});
  assert.equal(vm.wind.ms, null);
  assert.equal(vm.rain.text, "沒下雨"); // fallback
  assert.equal(vm.covers.up["北"].state, "unknown");
  const v = computeVerdict("up", vm);
  assert.ok(v.st === "blocked" || v.st === "partial" || v.st === "ok"); // no crash
});

test("computeVerdict: up ok with UNSET wind threshold → 閾值未設定 (na), never 未達關閉線", () => {
  const states = fakeStates();
  states["sensor.uss_6490_z9s1_ws_wind_s_s_1"].state = "3.0";
  states["sensor.uss_5320_z1s1_air4_temp_s_1"].state = "22";
  states["sensor.uss_5320_z3s1_air4_temp_s_1"].state = "23";
  states["sensor.uss_5320_z4s1_air4_temp_s_1"].state = "24";
  delete states["input_number.up_lift_wind_th"]; // upWind → null
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.th.upWind, null);
  const v = computeVerdict("up", vm);
  assert.equal(v.st, "ok");
  assert.ok(v.pills.some((x) => x.t === "閾值未設定" && x.type === "na"), "wind pill must be 閾值未設定/na");
  assert.ok(!v.sub.includes("未達關閉線"), "must not assert 未達關閉線 without a threshold");
});

test("sideGates: UNSET temperature threshold → ok=null (undecidable), txt 閾值未設定", () => {
  const states = fakeStates();
  delete states["input_number.up_lift_low_temp_th"]; // upLow → null
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.th.upLow, null);
  const g = sideGates("up", "東", vm)[0];
  assert.equal(g.k, "溫度閘門");
  assert.equal(g.ok, null); // undecidable → neutral chip, not a false "fail"
  assert.ok(g.txt.includes("閾值未設定"), "txt should say 閾值未設定");
});

test("computeVerdict: down windward + UNSET s1 wind threshold → guard na, NOT hard-blocked by the guard", () => {
  const states = fakeStates();
  states["sensor.uss_5320_z1s1_air4_temp_s_1"].state = "28"; // warm: temp must not block
  states["sensor.uss_5320_z3s1_air4_temp_s_1"].state = "29";
  states["sensor.uss_5320_z4s1_air4_temp_s_1"].state = "30";
  delete states["input_number.down_lift_s1_wind_th"]; // s1Wind → null
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.th.s1Wind, null);
  const v = computeVerdict("down", vm);
  assert.ok(v.pills.some((x) => x.k === "風向守衛" && x.type === "na"), "guard must be na/undecidable");
  assert.notEqual(v.st, "blocked", "an undecidable guard must not hard-block");
});

test("normalizeConfig: explicit EMPTY zones array → zero stations; absent zones → defaults", () => {
  assert.equal(normalizeConfig({ zones: [] }).zones.length, 0); // explicit empty honored
  assert.equal(normalizeConfig({}).zones.length, 3); // absent → 靜安 defaults
});

// ---- M5: integration source layer (v0.18.0) ----
//
// The fixtures below mirror the REAL attribute shapes produced by the
// companion integration `uninus_greenhouse_rollup_causal` (v0.3.2+):
// verdict sensors (pills/gates/head/side/level/cover/label/order/reasons),
// provenance sensors (cover/side/level/last_action/recent/record_count) and
// the entry-level causal-feed sensor (feed/stats/covers/feed_limit).

function integStates(extra = {}) {
  return { ...fakeStates(), ...extra };
}

function verdictState(st, attrs = {}) {
  return {
    state: st,
    attributes: {
      head: attrs.head !== undefined ? attrs.head : "可開啟",
      sub: attrs.sub !== undefined ? attrs.sub : "",
      pills: attrs.pills !== undefined ? attrs.pills : [],
      side: attrs.side !== undefined ? attrs.side : "北",
      level: attrs.level !== undefined ? attrs.level : "up",
      cover: attrs.cover !== undefined ? attrs.cover : "cover.bei_shang_juan_yang",
      label: attrs.label !== undefined ? attrs.label : "北上",
      order: attrs.order !== undefined ? attrs.order : 1,
      reasons: attrs.reasons !== undefined ? attrs.reasons : [],
      gates: attrs.gates !== undefined ? attrs.gates : [],
      wind_dir: "東",
      wind_ms: 5.1,
      raining: false,
      friendly_name: "北上捲揚裁決",
    },
    last_changed: "2026-12-18T13:45:00+00:00",
  };
}

function provState(attrs = {}) {
  return {
    state: attrs.state !== undefined ? attrs.state : "尚無記錄",
    attributes: {
      side: attrs.side !== undefined ? attrs.side : "北",
      level: attrs.level !== undefined ? attrs.level : "up",
      cover: attrs.cover !== undefined ? attrs.cover : "cover.bei_shang_juan_yang",
      label: attrs.label !== undefined ? attrs.label : "北上",
      order: attrs.order !== undefined ? attrs.order : 1,
      last_action: attrs.last_action !== undefined ? attrs.last_action : null,
      recent: attrs.recent !== undefined ? attrs.recent : [],
      record_count: attrs.record_count !== undefined ? attrs.record_count : 0,
      friendly_name: "北上捲揚溯源",
    },
    last_changed: "2026-12-18T13:45:00+00:00",
  };
}

function feedState(attrs = {}) {
  return {
    state: attrs.state !== undefined ? attrs.state : "尚無記錄",
    attributes: {
      feed: attrs.feed !== undefined ? attrs.feed : [],
      record_count: attrs.record_count !== undefined ? attrs.record_count : 0,
      stats: attrs.stats !== undefined ? attrs.stats : { automation: 0, manual: 0, unknown: 0, total: 0 },
      covers: attrs.covers !== undefined ? attrs.covers : ["cover.bei_shang_juan_yang"],
      feed_limit: attrs.feed_limit !== undefined ? attrs.feed_limit : 20,
      friendly_name: "溫室 因果動態",
    },
    last_changed: "2026-12-18T13:45:00+00:00",
  };
}

function causalRecord(over = {}) {
  return {
    ts: "2026-12-18T13:43:00+00:00",
    cover: "cover.bei_shang_juan_yang",
    from_state: "closed",
    to_state: "open",
    position: 100,
    actor: "automation",
    automation: "automation.up_lift_condition_3",
    automation_name: "強風關閉",
    trigger_source: "state",
    join: "direct",
    context_id: "ctxB",
    summary: "自動化·強風關閉",
    side: "北",
    level: "up",
    label: "北上",
    ...over,
  };
}

test("detectIntegration: buckets verdict/provenance/feed sensors by attribute fingerprint", () => {
  const states = integStates({
    "sensor.verdict_n": verdictState("ok", {}),
    "sensor.prov_n": provState({}),
    "sensor.feed_all": feedState({}),
  });
  const integ = detectIntegration(states);
  assert.deepEqual(integ.verdicts.map((v) => v.id), ["sensor.verdict_n"]);
  assert.deepEqual(integ.provs.map((v) => v.id), ["sensor.prov_n"]);
  assert.deepEqual(integ.feeds.map((v) => v.id), ["sensor.feed_all"]);
  // fakeStates' plain sensors/covers are NOT picked up (decoys by construction).
});

test("matchVerdict: cover key first, side+level fallback (pre-v0.3.2), order tie-break", () => {
  const rollup = { id: "cover.bei_shang_juan_yang", side: "北", level: "up", order: 1 };
  const withCover = [
    { id: "sensor.v", st: "ok", a: { cover: "cover.bei_shang_juan_yang", side: "北", level: "up", order: 1, head: "可開啟", sub: "s", pills: [], reasons: [], gates: [] } },
  ];
  assert.equal(matchVerdict(rollup, withCover).id, "sensor.v");
  // Pre-v0.3.2 sensors carry no cover attr → side+level fallback.
  const noCover = [
    { id: "sensor.v2", st: "blocked", a: { side: "北", level: "up", head: "開啟受阻", sub: "x", pills: [], reasons: [], gates: [] } },
  ];
  const mv = matchVerdict(rollup, noCover);
  assert.equal(mv.id, "sensor.v2");
  assert.equal(mv.st, "blocked");
  // Shared cover (several segments) → order breaks the tie.
  const shared = [
    { id: "s.a", st: "ok", a: { cover: rollup.id, side: "北", level: "up", order: 2, head: "h", sub: "", pills: [], reasons: [], gates: [] } },
    { id: "s.b", st: "partial", a: { cover: rollup.id, side: "北", level: "up", order: 1, head: "h", sub: "", pills: [], reasons: [], gates: [] } },
  ];
  assert.equal(matchVerdict(rollup, shared).id, "s.b");
  // Nothing matches → null (self-computed fallback takes over).
  assert.equal(matchVerdict({ id: "cover.other", side: "南", level: "down", order: 1 }, shared), null);
});

test("matchVerdict: shared cover refines by side+level (test-fixture case, order null)", () => {
  // The .223 fixture points 北上 AND 東下 at ONE cover — cover-only filtering
  // would pick whichever sensor scans first; side+level must refine.
  const cover = "cover.rollup_validation_chun_mo_ni_juan_yang";
  const vs = [
    { id: "s.east", st: "ok", a: { cover, side: "東", level: "down", order: null, head: "h", sub: "", pills: [], reasons: [], gates: [] } },
    { id: "s.north", st: "blocked", a: { cover, side: "北", level: "up", order: null, head: "h", sub: "", pills: [], reasons: [], gates: [] } },
  ];
  assert.equal(matchVerdict({ id: cover, side: "北", level: "up", order: null }, vs).id, "s.north");
  assert.equal(matchVerdict({ id: cover, side: "東", level: "down", order: null }, vs).id, "s.east");
});

test("matchProvenance: cover+side+level key, cover-only fallback", () => {
  const rollup = { id: "cover.bei_shang_juan_yang", side: "北", level: "up" };
  const provs = [
    { id: "p.east", a: { cover: "cover.bei_shang_juan_yang", side: "東", level: "down" } },
    { id: "p.north", a: { cover: "cover.bei_shang_juan_yang", side: "北", level: "up", last_action: null, recent: [], record_count: 0 } },
  ];
  assert.equal(matchProvenance(rollup, provs).id, "p.north");
  const noSideLevel = [{ id: "p.any", a: { cover: "cover.bei_shang_juan_yang" } }];
  assert.equal(matchProvenance(rollup, noSideLevel).id, "p.any");
  assert.equal(matchProvenance({ id: "cover.x", side: "北", level: "up" }, provs), null);
});

test("factFeedItem: record → fact item (inf=false) with actor/transition/position", () => {
  const item = factFeedItem(causalRecord());
  assert.equal(item.a, "強風關閉");
  assert.equal(item.inf, false);
  assert.ok(item.n.includes("自動化·強風關閉"));
  assert.ok(item.n.includes("關閉→開啟"));
  assert.ok(item.n.includes("100%"));
  const manual = factFeedItem(causalRecord({ actor: "manual", automation: null, automation_name: null, summary: "手動", join: "user", position: null }));
  assert.equal(manual.a, "手動");
  assert.ok(!manual.n.includes("%"));
  const unknown = factFeedItem(causalRecord({ actor: "unknown", summary: "不明", join: "none", automation: null, automation_name: null }));
  assert.equal(unknown.a, "不明");
  assert.equal(factFeedItem(null), null);
  assert.equal(factFeedItem("garbage"), null);
});

test("provFromRecord: attributed record → fact; join=none → honest unknown", () => {
  const f = provFromRecord(causalRecord());
  assert.equal(f.prov, "fact");
  assert.ok(f.note.includes("自動化·強風關閉"));
  assert.ok(f.note.includes("（強風關閉）"));
  assert.ok(!f.note.includes("無可歸屬"));
  const u = provFromRecord(causalRecord({ join: "none", actor: "unknown", summary: "不明", automation: null, automation_name: null }));
  assert.equal(u.prov, "unknown");
  assert.ok(u.note.includes("無可歸屬 context"));
  const user = provFromRecord(causalRecord({ join: "user", actor: "manual", summary: "手動", automation: null, automation_name: null }));
  assert.equal(user.prov, "fact");
  assert.equal(provFromRecord(null), null);
});

test("compareVerdicts: identical → []; drift → per-field entries; null-safe", () => {
  const v = { st: "ok", head: "可開啟", sub: "s" };
  assert.deepEqual(compareVerdicts(v, { ...v }), []);
  const d = compareVerdicts(v, { ...v, st: "blocked", head: "開啟受阻" });
  assert.equal(d.length, 2);
  assert.deepEqual(d[0], { field: "st", self: "ok", integration: "blocked" });
  assert.deepEqual(compareVerdicts(null, v), []);
  assert.deepEqual(compareVerdicts(v, null), []);
});

test("resolveRollup integration mode: fact provenance + integration verdict + feed replaces inference", () => {
  const rec = causalRecord();
  const states = integStates({
    "sensor.verdict_n": verdictState("blocked", { head: "開啟受阻" }),
    "sensor.prov_n": provState({ state: "自動化·強風關閉", last_action: rec, recent: [rec], record_count: 1 }),
    "sensor.feed_all": feedState({ state: "自動化", record_count: 1, stats: { automation: 1, manual: 0, unknown: 0, total: 1 }, feed: [rec] }),
  });
  const vm = resolveRollup({ states }, {});
  // Provenance fact override on the matched (北上 up) roll-up…
  const northUp = vm.rollups.find((r) => r.key === "up_north");
  assert.equal(northUp.prov, "fact");
  assert.ok(northUp.provNote.includes("自動化·強風關閉"));
  // …while unmatched roll-ups keep the v1 fallback untouched.
  const eastDown = vm.rollups.find((r) => r.key === "down_east");
  assert.equal(eastDown.prov, "unknown");
  assert.ok(eastDown.provNote.includes("v1 溯源未接通"));
  // Banner verdict source = integration for the matched level only.
  assert.equal(vm.integrated.verdictsByLevel.up.st, "blocked");
  assert.equal(vm.integrated.verdictsByLevel.down, null);
  // Fact feed replaced the inferred feed (inf=false, level-split).
  assert.equal(vm.integrated.feedEntity, "sensor.feed_all");
  assert.equal(vm.feed.up.length, 1);
  assert.equal(vm.feed.up[0].inf, false);
  assert.equal(vm.feed.up[0].a, "強風關閉");
  assert.deepEqual(vm.feed.down, []);
});

test("resolveRollup dual-run comparison: card-vs-integration drift surfaces in mismatches", () => {
  // fakeStates self-computes up=blocked (wind 5.1 ≥ threshold 5.0); the
  // integration sensor claims ok → drift must be reported, not hidden.
  const states = integStates({
    "sensor.verdict_n": verdictState("ok", { head: "可開啟", sub: "" }),
  });
  const vm = resolveRollup({ states }, {});
  const mm = vm.integrated.mismatches;
  assert.ok(mm.length >= 1, "drift must surface");
  assert.equal(mm[0].level, "up");
  assert.equal(mm[0].field, "st");
  assert.equal(mm[0].self, "blocked");
  assert.equal(mm[0].integration, "ok");
  assert.equal(mm[0].entity, "sensor.verdict_n");
});

test("resolveRollup without integration: uniform empty integrated shape, v1 behavior intact", () => {
  const vm = resolveRollup({ states: fakeStates() }, {});
  assert.equal(vm.integrated.feedEntity, null);
  assert.equal(vm.integrated.feed, null);
  assert.equal(vm.integrated.verdictsByLevel.up, null);
  assert.deepEqual(vm.integrated.mismatches, []);
  assert.deepEqual(Object.keys(vm.integrated.byRollup), []);
  const northUp = vm.rollups.find((r) => r.key === "up_north");
  assert.equal(northUp.prov, "unknown");
  assert.ok(northUp.provNote.includes("v1 溯源未接通"));
  assert.ok(vm.feed.up.length >= 1); // inferred feed still present
  assert.equal(vm.feed.up[0].inf, true);
});

test("resolveRollup: provenance sensor connected but empty → 尚無記錄 note (not the v1 note)", () => {
  const states = integStates({
    "sensor.prov_n": provState({ state: "尚無記錄", last_action: null, recent: [], record_count: 0 }),
  });
  const vm = resolveRollup({ states }, {});
  const northUp = vm.rollups.find((r) => r.key === "up_north");
  assert.equal(northUp.prov, "unknown");
  assert.equal(northUp.provNote, "溯源已接通·尚無記錄");
});

test("resolveRollup: empty fact feed (sensor connected, no records) replaces the inferred feed", () => {
  const states = integStates({
    "sensor.feed_all": feedState({ state: "尚無記錄", feed: [], covers: ["cover.bei_shang_juan_yang"] }),
  });
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.integrated.feedEntity, "sensor.feed_all");
  assert.deepEqual(vm.feed, { up: [], down: [] });
});

test("resolveRollup: feed sensor watching foreign covers only → inferred feed kept", () => {
  const states = integStates({
    "sensor.feed_other": feedState({ covers: ["cover.someone_else"] }),
  });
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.integrated.feedEntity, null);
  assert.ok(vm.feed.up.length >= 1);
  assert.equal(vm.feed.up[0].inf, true);
});

test("attachIntegration: per-rollup reasons ride along for tip/detail rendering", () => {
  const reasons = [{ k: "強風關閉", cls: "no", txt: "迎風北側·風速 5.1≥5.0 強制關閉" }];
  const states = integStates({
    "sensor.verdict_n": verdictState("blocked", { reasons }),
  });
  const vm = resolveRollup({ states }, {});
  const slot = vm.integrated.byRollup["up_north"];
  assert.ok(slot.verdict, "matched roll-up has an integration verdict slot");
  assert.deepEqual(slot.verdict.reasons, reasons);
  assert.equal(slot.verdict.id, "sensor.verdict_n");
});
