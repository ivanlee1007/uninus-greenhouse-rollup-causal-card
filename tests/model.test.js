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
  fmtLocalTime,
  fmtLocalStamp,
  SIDES,
  TRIOS,
  WIND_CLOSE_MAP,
  DEFAULT_CONFIG,
  detectEngine,
  engineConditionChips,
  matchEngineRules,
  engineFeedItem,
  attachEngine,
  fmtEpochTime,
  resolveAutoSwitches,
  egMembers,
  actionCovers,
  engineActionText,
  FONT_LEVELS,
  manualMode,
  engineVerdictSynthesis,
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

test("resolveRollup drops the automation feed entirely (v0.28.0)", () => {
  const vm = resolveRollup(hass, {});
  assert.equal(vm.auto, undefined); // old automation on/total count removed (v0.27.0)
  assert.equal(vm.feed, undefined); // automation last_triggered feed removed (v0.28.0)
  assert.deepEqual(vm.autoSwitches, []); // nothing configured → no pills
});

test("normalizeConfig parses auto_switches: valid entities, trimmed labels, dedupe, junk dropped", () => {
  const c = normalizeConfig({
    auto_switches: [
      { entity: "switch.up_group_auto", label: " 上捲揚 " },
      { entity: "switch.down_group_auto" },
      { entity: "switch.up_group_auto", label: "dup" },
      { entity: "Not An Entity" },
      { entity: 42 },
      null,
      "switch.string_entry",
    ],
  });
  assert.deepEqual(c.auto_switches, [
    { entity: "switch.up_group_auto", label: "上捲揚" },
    { entity: "switch.down_group_auto" },
  ]);
  assert.deepEqual(normalizeConfig({}).auto_switches, []);
  assert.deepEqual(normalizeConfig({ auto_switches: "nope" }).auto_switches, []);
});

test("resolveAutoSwitches maps switch states and the label chain", () => {
  const states = {
    "switch.a_auto": { state: "on", attributes: { friendly_name: "上捲揚 自動控制" } },
    "switch.b_auto": { state: "off", attributes: { friendly_name: "下捲揚 自動控制" } },
    "switch.c_auto": { state: "unavailable", attributes: {} },
    // switch.d_auto: missing entirely
  };
  const cfg = normalizeConfig({
    auto_switches: [
      { entity: "switch.a_auto" },
      { entity: "switch.b_auto", label: "側牆群組" },
      { entity: "switch.c_auto" },
      { entity: "switch.d_auto" },
    ],
  });
  assert.deepEqual(resolveAutoSwitches(cfg, states), [
    { entity: "switch.a_auto", label: "上捲揚", state: "on" },
    { entity: "switch.b_auto", label: "側牆群組", state: "off" },
    { entity: "switch.c_auto", label: "switch.c_auto", state: "unknown" },
    { entity: "switch.d_auto", label: "switch.d_auto", state: "missing" },
  ]);
  // resolveRollup wires the resolver into the view model
  const vm = resolveRollup({ states }, cfg);
  assert.equal(vm.autoSwitches.length, 4);
  assert.equal(vm.autoSwitches[0].state, "on");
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

test("computeVerdict: windward pill = conditional 側迎風 wording + strong-wind hover title (v0.30.0)", () => {
  const vm = resolveRollup(hass, {}); // fakeStates wind_dir = 東
  const v = computeVerdict("up", vm);
  const wp = v.pills.find((x) => x.type === "windward");
  assert.ok(wp, "windward pill missing");
  assert.equal(wp.t, "東側迎風");
  assert.equal(wp.title, "東側為強風關閉標的側");
  assert.ok(!wp.t.includes("強風"), "visible text must not assert current strong wind");
});

test("normalizeConfig: verdict_font / hit_font sanitize to font levels (v0.30.0)", () => {
  assert.equal(normalizeConfig({}).verdict_font, "m");
  assert.equal(normalizeConfig({}).hit_font, "m");
  assert.equal(normalizeConfig({ verdict_font: "xl", hit_font: "s" }).verdict_font, "xl");
  assert.equal(normalizeConfig({ verdict_font: "huge", hit_font: 3 }).hit_font, "m");
  assert.equal(FONT_LEVELS.l, 1.15);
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

test("fmtLocalTime / fmtLocalStamp format ISO timestamps", () => {
  assert.equal(fmtLocalTime("2026-12-18T13:43:41+00:00"), fmtLocalTime("2026-12-18T13:43:41+00:00"));
  assert.match(fmtLocalTime("2026-12-18T13:43:41+00:00"), /^\d{2}:\d{2}$/);
  assert.equal(fmtLocalTime(""), "");
  assert.equal(fmtLocalTime(null), "");
  assert.match(fmtLocalStamp("2026-12-18T13:45:00+00:00"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test("getStubConfig returns a usable default stub", () => {
  const stub = getStubConfig();
  // Write-side contract (family v0.3.2): the stub carries no type key —
  // the card picker seeds {type: 'custom:<tag>'} itself.
  assert.equal("type" in stub, false);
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

// ---- Engine layer (v0.25.0): rule-engine sensors, read-only fingerprint ----
function engineResultState(over = {}) {
  return {
    state: over.state !== undefined ? over.state : "match",
    attributes: {
      rule_id: over.rule_id !== undefined ? over.rule_id : "r-east",
      group_id: over.group_id !== undefined ? over.group_id : "g1",
      group: over.group !== undefined ? over.group : "捲揚測試",
      lane: over.lane !== undefined ? over.lane : "control",
      trigger: "level",
      cooldown: 0,
      matched: over.matched !== undefined ? over.matched : true,
      conditions: over.conditions !== undefined ? over.conditions : [
        { kind: "compare", sensor: "sensor.wind", op: "ge", target_kind: "threshold", target: { threshold_id: "th_wind" }, resolved: 10, current: "12", matched: true },
        { kind: "state", sensor: "sensor.wind_dir", op: "eq", value: "東", current: "東", matched: true },
      ],
      actions: over.actions !== undefined ? over.actions : [{ kind: "cover_close", target: "cover.dong_shang_juan_yang", service: "", event_type: "", data: {}, delay_after: 0, on_failure: "stop" }],
      last_fired: over.last_fired !== undefined ? over.last_fired : 1797929067.15,
      fired_count: over.fired_count !== undefined ? over.fired_count : 1,
      actuation_enabled: over.actuation_enabled !== undefined ? over.actuation_enabled : true,
      rule: { id: "r-east", name: "上強風關閉-east", enabled: true, trigger: "level", cooldown: 0, duration_seconds: 0, max_runtime_seconds: 0 },
      friendly_name: "上強風關閉-east",
    },
  };
}

function engineSummaryState(over = {}) {
  return {
    state: over.state !== undefined ? over.state : "1/2",
    attributes: {
      group_id: over.group_id !== undefined ? over.group_id : "g1",
      name: over.name !== undefined ? over.name : "捲揚測試",
      enabled: true,
      auto_master: over.auto_master !== undefined ? over.auto_master : true,
      rules: over.rules !== undefined ? over.rules : [
        { id: "r-east", name: "上強風關閉-east", enabled: true, lane: "control", trigger: "level", matched: true, last_fired: 1797929067.15, fired_count: 1 },
        { id: "r-north", name: "上強風關閉-north", enabled: true, lane: "control", trigger: "level", matched: false, last_fired: null, fired_count: 0 },
      ],
      matched: 1,
      enabled_count: 2,
      referenced_sensors: ["sensor.wind"],
      faults: over.faults !== undefined ? over.faults : [],
      actuation_enabled: true,
      semantics: "dual-lane",
    },
  };
}

function engineFeedState(over = {}) {
  return {
    state: over.state !== undefined ? over.state : "捲揚測試·上強風關閉-east",
    attributes: {
      recent: over.recent !== undefined ? over.recent : [{
        ts: 1797929067.15, group_id: "g1", group: "捲揚測試", rule_id: "r-east", rule: "上強風關閉-east",
        lane: "control", edge: false, cooldown_skipped: false,
        conditions: [{ kind: "compare", sensor: "sensor.wind", op: "ge", target_kind: "threshold", target: { threshold_id: "th_wind" }, resolved: 10, current: "12", matched: true }],
        actions: [{ index: 0, kind: "cover_close", target: "cover.dong_shang_juan_yang", status: "executed", detail: "", feedback: "confirmed" }],
        fired_count: 1,
      }],
      record_count: over.record_count !== undefined ? over.record_count : 1,
      actuation_enabled: over.actuation_enabled !== undefined ? over.actuation_enabled : true,
      semantics: "dual-lane",
    },
  };
}

function engineFaultState(over = {}) {
  return {
    state: over.state !== undefined ? over.state : "off",
    attributes: { group_id: over.group_id !== undefined ? over.group_id : "g1", faults: over.faults !== undefined ? over.faults : [] },
  };
}

test("detectEngine: buckets result/summary/feed/fault by fingerprint, excludes provenance-shaped sensors", () => {
  const states = {
    "sensor.r1": engineResultState({}),
    "sensor.g1": engineSummaryState({}),
    "sensor.feed": engineFeedState({}),
    "binary_sensor.fault_g1": engineFaultState({}),
    "sensor.prov_like": { state: "尚無記錄", attributes: { cover: "cover.x", recent: [], record_count: 0 } },
    "sensor.plain": { state: "25", attributes: {} },
  };
  const d = detectEngine(states);
  assert.equal(d.results.length, 1);
  assert.equal(d.summaries.length, 1);
  assert.equal(d.feeds.length, 1);
  assert.equal(d.faults.length, 1);
  assert.equal(d.results[0].id, "sensor.r1");
  assert.equal(d.faults[0].id, "binary_sensor.fault_g1");
});

test("engineConditionChips: compare/state/band/no-reading/unresolved mapping", () => {
  const chips = engineConditionChips([
    { kind: "compare", sensor: "sensor.wind", op: "ge", resolved: 10, current: "12", matched: true },
    { kind: "compare", sensor: "sensor.wind", op: "lt", resolved: 6, current: "12", matched: false },
    { kind: "compare", sensor: "sensor.t", op: "ge", resolved: null, current: "25", matched: false },
    { kind: "state", sensor: "sensor.rain", op: "eq", value: "下雨中", current: "unavailable", matched: false },
    { kind: "band", sensor: "sensor.t", zone: "in", low: 20, high: 30, current: "18", computed_zone: "below", matched: false },
  ]);
  assert.deepEqual(chips.map((c) => c.cls), ["ok", "no", "wn", "wn", "no"]);
  assert.ok(chips[0].txt.includes("≥") && chips[0].txt.includes("10") && chips[0].txt.includes("12"));
  assert.ok(chips[4].txt.includes("below"));
  assert.equal(chips[0].k, "sensor.wind");
});

test("engineFeedItem: history chips labeled 當時; live default is 最近評估 (v0.31.1)", () => {
  const conds = [
    { kind: "compare", sensor: "sensor.wind", op: "gt", resolved: 5, current: "5.1", matched: true },
    { kind: "state", sensor: "sensor.wind_dir", op: "eq", value: "北", current: "北", matched: true },
    { kind: "band", sensor: "sensor.t", zone: "in", low: 20, high: 30, current: "18", computed_zone: "below", matched: false },
  ];
  const item = engineFeedItem({ ts: 1798091519.4, rule: "風太大關閉上捲揚(北)", conditions: conds, actions: [] }, {});
  assert.equal(item.chips.length, 3);
  for (const c of item.chips) {
    assert.ok(c.txt.includes("當時"), "history chip not 當時: " + c.txt);
    assert.ok(!c.txt.includes("現在"), "history chip must not say 現在: " + c.txt);
  }
  const live = engineConditionChips(conds);
  for (const c of live) assert.ok(c.txt.includes("最近評估"), "live chip not 最近評估: " + c.txt);
  for (const c of live) assert.ok(!c.txt.includes("現在"), "live chip must not say 現在: " + c.txt);
});

test("manualMode: true only when switches configured and none on (v0.30.2)", () => {
  assert.equal(manualMode({ autoSwitches: [{ state: "off" }, { state: "missing" }] }), true);
  assert.equal(manualMode({ autoSwitches: [{ state: "unknown" }] }), true);
  assert.equal(manualMode({ autoSwitches: [{ state: "on" }, { state: "off" }] }), false);
  assert.equal(manualMode({ autoSwitches: [] }), false);
  assert.equal(manualMode({}), false);
  assert.equal(manualMode(null), false);
});

test("engineVerdictSynthesis: aggregates matched group actions + 僅記錄 (v0.31.0)", () => {
  const vm = {
    engine: {
      present: true, actuationEnabled: false,
      byRollup: {
        r1: { rules: [{ matched: true, enabled: true, actions: [{ kind: "cover_open", target: "", group: "gA" }] }] },
        r2: { rules: [{ matched: true, enabled: true, actions: [{ kind: "cover_open", target: "", group: "gA" }] }] },
        r3: { rules: [{ matched: false, enabled: true, actions: [{ kind: "cover_open", target: "", group: "gA" }] }] },
      },
    },
    rollups: [
      { key: "r1", id: "cover.x1", label: "X1上", level: "up" },
      { key: "r2", id: "cover.x2", label: "X2上", level: "up" },
      { key: "r3", id: "cover.x3", label: "X3上", level: "up" },
    ],
  };
  const egMap = { gA: { name: "1區上捲揚", members: ["cover.x1", "cover.x2", "cover.x3"] } };
  const syn = engineVerdictSynthesis(vm, egMap, "up");
  assert.equal(syn.present, true);
  assert.equal(syn.matched, 2);            // r3 unmatched is excluded
  assert.equal(syn.conflict, false);
  assert.ok(syn.text.includes("開啟"), syn.text);
  assert.ok(syn.text.includes("1區"), "group name stripped of 上捲揚: " + syn.text);
  assert.ok(!syn.text.includes("上捲揚"), "level suffix must be stripped: " + syn.text);
  assert.ok(syn.text.includes("僅記錄"), "actuationEnabled=false → 僅記錄: " + syn.text);
});

test("engineVerdictSynthesis: conflict, no-match, engine-absent (v0.31.0)", () => {
  const egMap = {};
  const rollup = { key: "r1", id: "cover.x1", label: "X1上", level: "up" };
  const conf = engineVerdictSynthesis(
    { engine: { present: true, actuationEnabled: true, byRollup: { r1: { rules: [{ matched: true, enabled: true, actions: [{ kind: "cover_open", target: "cover.x1" }, { kind: "cover_close", target: "cover.x1" }] }] } } },
      rollups: [rollup] },
    egMap, "up");
  assert.equal(conf.conflict, true);
  assert.ok(conf.text.includes("指令衝突"), conf.text);
  assert.ok(!conf.text.includes("僅記錄"), "actuation on → no 僅記錄: " + conf.text);
  const none = engineVerdictSynthesis(
    { engine: { present: true, actuationEnabled: true, byRollup: { r1: { rules: [{ matched: false, enabled: true, actions: [] }] } } }, rollups: [rollup] },
    egMap, "up");
  assert.equal(none.matched, 0);
  assert.ok(none.text.includes("無規則命中"), none.text);
  const absent = engineVerdictSynthesis({ engine: { present: false } }, egMap, "up");
  assert.equal(absent.present, false);
  // level scoping: an up rule must not leak into the down banner
  const scoped = engineVerdictSynthesis(
    { engine: { present: true, actuationEnabled: true, byRollup: { r1: { rules: [{ matched: true, enabled: true, actions: [{ kind: "cover_open", target: "cover.x1" }] }] } } },
      rollups: [{ key: "r1", id: "cover.x1", label: "X1上", level: "up" }] },
    egMap, "down");
  assert.equal(scoped.matched, 0);
});

test("fmtEpochTime: epoch float -> HH:MM in local time", () => {
  const ts = 1797929067.15;
  const d = new Date(ts * 1000);
  const expected = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  assert.equal(fmtEpochTime(ts), expected);
  assert.equal(fmtEpochTime(null), "");
  assert.equal(fmtEpochTime("garbage"), "");
});

test("matchEngineRules: cover-kind + target only, enriched, matched-first sort", () => {
  const engine = detectEngine({
    "sensor.r1": engineResultState({ rule_id: "r-east", matched: true, last_fired: 100 }),
    "sensor.r2": engineResultState({ rule_id: "r-north", state: "no_match", matched: false, last_fired: null, conditions: [], actions: [{ kind: "cover_close", target: "cover.bei_shang_juan_yang" }] }),
    "sensor.r3": engineResultState({ rule_id: "r-dev", actions: [{ kind: "device_turn_on", target: "input_boolean.x" }] }),
    "sensor.g1": engineSummaryState({}),
  });
  const rules = matchEngineRules({ id: "cover.dong_shang_juan_yang", side: "東", level: "up" }, engine);
  assert.equal(rules.length, 1);
  assert.equal(rules[0].id, "r-east");
  assert.equal(rules[0].group, "捲揚測試");
  assert.equal(rules[0].autoMaster, true);
  assert.equal(rules[0].lastFired, 100);
  assert.deepEqual(matchEngineRules({ id: "cover.unknown", side: "東", level: "up" }, engine), []);
});

test("engineFeedItem: epoch ts, executed+confirmed, cooldown prefix, judgment no-actions", () => {
  const item = engineFeedItem({
    ts: 1797929067.15, group: "捲揚測試", rule: "上強風關閉-east", lane: "control", cooldown_skipped: false,
    conditions: [{ matched: true }, { matched: true }],
    actions: [{ kind: "cover_close", target: "cover.dong_shang_juan_yang", status: "executed", feedback: "confirmed" }],
  });
  assert.equal(item.engine, true);
  assert.equal(item.t, fmtEpochTime(1797929067.15));
  assert.ok(item.n.includes("cover_close") && item.n.includes("已執行") && item.n.includes("已確認"));
  const skipped = engineFeedItem({ ts: 1797929067.15, group: "G", rule: "R", lane: "control", cooldown_skipped: true, conditions: [], actions: [] });
  assert.ok(skipped.n.startsWith("冷卻跳過"));
  const judgment = engineFeedItem({ ts: 1797929067.15, group: "G", rule: "R", lane: "judgment", cooldown_skipped: false, conditions: [], actions: [] });
  assert.ok(judgment.n.includes("無動作"));
  assert.equal(engineFeedItem(null), null);
});

test("attachEngine via resolveRollup: fills vm.engine, filters feed to card covers, leaves prov/feed alone", () => {
  const states = { ...fakeStates(), "sensor.r1": engineResultState({}), "sensor.g1": engineSummaryState({}), "sensor.feed": engineFeedState({}) };
  const vm = resolveRollup({ states }, {});
  assert.equal(vm.engine.present, true);
  const east = vm.rollups.find((r) => r.id === "cover.dong_shang_juan_yang");
  assert.equal(vm.engine.byRollup[east.key].rules.length, 1);
  assert.equal(vm.engine.byRollup[east.key].lastDrive.rule, "上強風關閉-east");
  assert.equal(vm.engine.feed.length, 1);
  assert.equal(vm.engine.feedEntity, "sensor.feed");
  assert.equal(vm.engine.actuationEnabled, true);
  assert.equal(east.prov, "unknown"); // engine layer never touches provenance
});

test("attachEngine without engine sensors: present=false, self path unchanged", () => {
  const vm = resolveRollup({ states: fakeStates() }, {});
  assert.equal(vm.engine.present, false);
  assert.deepEqual(vm.engine.byRollup, {});
  assert.deepEqual(vm.engine.feed, []);
  assert.equal(vm.engine.feedEntity, null);
});


test("detectEngine: demand sensors bucketed by target/demand_on/armed/members fingerprint", () => {
  const d = detectEngine({
    "sensor.cover_x_gong_yong_xu_qiu": { state: "on", attributes: { target: "cover.dong_shang_juan_yang", demand_on: true, armed: true, gated: false, members: [{ rule_id: "r1", rule: "強風共用需求開", matched: true }] } },
    "sensor.plain": { state: "25", attributes: {} },
  });
  assert.equal(d.demands.length, 1);
  assert.equal(d.demands[0].a.target, "cover.dong_shang_juan_yang");
});

test("attachEngine: demand row attaches to the matching roll-up slot", () => {
  const states = { ...fakeStates(),
    "sensor.demand_east": { state: "on", attributes: { target: "cover.dong_shang_juan_yang", group_id: "g1", group: "共用需求測試", demand_on: true, armed: true, gated: false, members: [{ rule_id: "r1", rule: "強風共用需求開", matched: true }] } } };
  const vm = resolveRollup({ states }, {});
  const east = vm.rollups.find((r) => r.id === "cover.dong_shang_juan_yang");
  assert.equal(vm.engine.present, true);
  assert.equal(vm.engine.demands["cover.dong_shang_juan_yang"].aggregate, "on");
  assert.equal(vm.engine.byRollup[east.key].demand.aggregate, "on");
  assert.equal(vm.engine.byRollup[east.key].demand.armed, true);
});

test("egMembers + actionCovers: entity-group resolution (v0.29.0 option B)", () => {
  const egMap = { gAll: { name: "全部上捲揚", members: ["cover.east", "cover.west"] } };
  assert.deepEqual(egMembers(egMap, "gAll"), ["cover.east", "cover.west"]);
  assert.deepEqual(egMembers(egMap, "gNope"), []);
  assert.deepEqual(egMembers(null, "gAll"), []);
  assert.equal(actionCovers({ kind: "cover_close", target: "cover.east" }, "cover.east", egMap), true);
  assert.equal(actionCovers({ kind: "cover_close", target: "", group: "gAll" }, "cover.west", egMap), true);
  assert.equal(actionCovers({ kind: "cover_close", target: "", group: "gAll" }, "cover.north", egMap), false);
  assert.equal(actionCovers({ kind: "cover_close", target: "", group: "gAll" }, "cover.west", null), false); // degrade without map
  assert.equal(actionCovers({ kind: "device_turn_on", target: "", group: "gAll" }, "cover.west", egMap), false); // non-cover kind
});

test("matchEngineRules with egMap: group-action rules match member covers; without egMap they don't", () => {
  const engine = detectEngine({
    "sensor.r1": engineResultState({
      rule_id: "r-group",
      actions: [{ kind: "cover_close", target: "", group: "gAll" }],
    }),
    "sensor.g1": engineSummaryState({}),
  });
  const egMap = { gAll: { name: "全部上捲揚", members: ["cover.dong_shang_juan_yang"] } };
  const withMap = matchEngineRules({ id: "cover.dong_shang_juan_yang", side: "東", level: "up" }, engine, egMap);
  assert.equal(withMap.length, 1);
  assert.equal(withMap[0].id, "r-group");
  assert.deepEqual(withMap[0].actions[0].members, ["cover.dong_shang_juan_yang"]);
  const noMap = matchEngineRules({ id: "cover.dong_shang_juan_yang", side: "東", level: "up" }, engine);
  assert.deepEqual(noMap, []); // graceful degrade: target-only
});

test("engineActionText with egMap: group resolves to name+members; gid fallback without", () => {
  const a = { kind: "cover_close", target: "", group: "gAll" };
  assert.ok(engineActionText(a, { gAll: { name: "全部上捲揚", members: ["cover.a", "cover.b"] } }).includes("實體群組「全部上捲揚」（cover.a、cover.b）"));
  assert.ok(engineActionText(a, null).includes("實體群組 gAll"));
  assert.ok(engineActionText({ kind: "cover_open", target: "cover.x" }).includes("cover.x"));
});

test("attachEngine with egMap: feed includes group-action records; groups join summary×result; relevance gate", () => {
  const states = {
    ...fakeStates(),
    "sensor.r1": engineResultState({ rule_id: "r-group", matched: false, actions: [{ kind: "cover_close", target: "", group: "gAll" }] }),
    "sensor.r2": engineResultState({ rule_id: "r-other", group_id: "g2", actions: [{ kind: "cover_close", target: "cover.other_zone" }] }),
    "sensor.g1": engineSummaryState({
      rules: [
        { id: "r-group", name: "群組關閉規則", enabled: true, lane: "control", trigger: "level", matched: false, last_fired: null, fired_count: 0 },
        { id: "r-east", name: "上強風關閉-east", enabled: true, lane: "control", trigger: "level", matched: true, last_fired: 1797929067.15, fired_count: 1 },
      ],
    }),
    "sensor.g2": engineSummaryState({
      group_id: "g2", name: "其他區",
      rules: [{ id: "r-other", name: "其他規則", enabled: true, lane: "control", trigger: "level", matched: false, last_fired: null, fired_count: 0 }],
    }),
    "sensor.feed": engineFeedState({
      recent: [{
        ts: 1797929067.15, group_id: "g1", group: "捲揚測試", rule_id: "r-group", rule: "群組關閉規則",
        lane: "control", edge: false, cooldown_skipped: false,
        conditions: [{ kind: "compare", sensor: "sensor.wind", op: "ge", target_kind: "threshold", target: { threshold_id: "th_wind" }, resolved: 10, current: "12", matched: true }],
        actions: [{ index: 0, kind: "cover_close", target: "", group: "gAll", status: "record-only", detail: "", feedback: "" }],
        fired_count: 1,
      }],
    }),
  };
  const egMap = { gAll: { name: "全部上捲揚", members: ["cover.dong_shang_juan_yang"] } };
  const vm = resolveRollup({ states }, {}, egMap);
  // ③ feed filter fix: the group-action record now passes (the old target-only filter dropped it)
  assert.equal(vm.engine.feed.length, 1);
  assert.equal(vm.engine.feed[0].recOnly, true);
  assert.equal(vm.engine.feed[0].conds.length, 1);
  assert.ok(vm.engine.feed[0].n.includes("實體群組「全部上捲揚」"));
  // groups join: g1 relevant (its group action touches an east cover via egMap); g2 dropped (targets another zone)
  assert.equal(vm.engine.groups.length, 1);
  assert.equal(vm.engine.groups[0].groupId, "g1");
  assert.equal(vm.engine.groups[0].rules.length, 2); // the summary lists both rules of g1
  const grp = vm.engine.groups[0].rules.find((r) => r.id === "r-group");
  assert.equal(grp.acts.length, 1);
  assert.equal(grp.chips.length, 2); // joined from the result sensor's condition snapshots
  // byRollup/pill path: the group rule now matches the east roll-up (v0.29.0 ⑤)
  const east = vm.rollups.find((r) => r.id === "cover.dong_shang_juan_yang");
  assert.ok(vm.engine.byRollup[east.key].rules.some((r) => r.id === "r-group"));
});

test("attachEngine without egMap: groups drop group-only relevance; feed drops group records (graceful degrade)", () => {
  const states = {
    ...fakeStates(),
    "sensor.r1": engineResultState({ rule_id: "r-group", matched: false, actions: [{ kind: "cover_close", target: "", group: "gAll" }] }),
    "sensor.g1": engineSummaryState({ rules: [{ id: "r-group", name: "群組關閉規則", enabled: true, lane: "control", trigger: "level", matched: false, last_fired: null, fired_count: 0 }] }),
    "sensor.feed": engineFeedState({
      recent: [{
        ts: 1797929067.15, group_id: "g1", group: "捲揚測試", rule_id: "r-group", rule: "群組關閉規則",
        lane: "control", edge: false, cooldown_skipped: false, conditions: [],
        actions: [{ index: 0, kind: "cover_close", target: "", group: "gAll", status: "record-only" }],
        fired_count: 1,
      }],
    }),
  };
  const vm = resolveRollup({ states }, {}); // no egMap
  assert.equal(vm.engine.groups.length, 0); // group-only rule can't tie to the card
  assert.equal(vm.engine.feed.length, 0); // group record dropped (pre-fix behaviour preserved without the map)
});
