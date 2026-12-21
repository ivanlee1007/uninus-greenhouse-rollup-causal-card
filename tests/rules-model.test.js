import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyCondition,
  emptyRule,
  emptyThreshold,
  fmtHit,
  moveItem,
  normalizeRulesConfig,
  ruleFromWs,
  ruleToSave,
  thresholdFromWs,
  thresholdSelectOptions,
  thresholdToSave,
  validateStaged,
} from "../src/rules-model.js";

test("normalizeRulesConfig defaults", () => {
  const cfg = normalizeRulesConfig({});
  assert.equal(cfg.entry_id, "");
  assert.equal(cfg.type, "uninus-greenhouse-rollup-causal-rules-card");
  assert.equal(normalizeRulesConfig(null).entry_id, "");
});

test("moveItem reorders and guards bounds", () => {
  const list = ["a", "b", "c", "d"];
  assert.deepEqual(moveItem(list, 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(list, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(list, 1, 1), list);
  assert.deepEqual(moveItem(list, 9, 0), list);
  assert.deepEqual(moveItem(list, 0, 9), list);
  assert.notEqual(moveItem(list, 0, 1), list); // new array
});

test("ruleToSave omits id for new rules, keeps for existing", () => {
  const fresh = emptyRule();
  fresh.name = "R";
  const saved = ruleToSave(fresh);
  assert.equal("id" in saved, false);
  const existing = ruleFromWs({ id: "abc", name: "R", conditions: [], actions: [] });
  assert.equal(ruleToSave(existing).id, "abc");
});

test("conditionToSave: threshold vs literal", () => {
  const th = { sensor: "sensor.x", op: "gt", source: "threshold", threshold_id: "t1", value: "" };
  assert.deepEqual(ruleToSave({ ...emptyRule(), conditions: [th] }).conditions[0], {
    sensor: "sensor.x",
    op: "gt",
    threshold_id: "t1",
  });
  const litNum = { sensor: "sensor.x", op: "gt", source: "literal", threshold_id: "", value: "10" };
  assert.equal(ruleToSave({ ...emptyRule(), conditions: [litNum] }).conditions[0].value, 10);
  const litStr = { sensor: "sensor.rain", op: "eq", source: "literal", threshold_id: "", value: "下雨中" };
  assert.equal(ruleToSave({ ...emptyRule(), conditions: [litStr] }).conditions[0].value, "下雨中");
});

test("ruleFromWs round-trip keeps threshold refs", () => {
  const raw = {
    id: "r1",
    name: "R1",
    enabled: true,
    logic: "any",
    cooldown: 60,
    conditions: [{ sensor: "sensor.x", op: "ge", threshold_id: "t1" }],
    actions: [{ kind: "cover_close", target: "cover.a" }],
  };
  const row = ruleFromWs(raw);
  assert.equal(row.conditions[0].source, "threshold");
  assert.equal(row.conditions[0].threshold_id, "t1");
  const back = ruleToSave(row);
  assert.deepEqual(back.conditions[0], { sensor: "sensor.x", op: "ge", threshold_id: "t1" });
  assert.equal(back.logic, "any");
  assert.equal(back.cooldown, 60);
});

test("ruleFromWs maps literal value to string row field", () => {
  const row = ruleFromWs({
    name: "R",
    conditions: [{ sensor: "sensor.rain", op: "eq", value: "下雨中" }],
    actions: [],
  });
  assert.equal(row.conditions[0].source, "literal");
  assert.equal(row.conditions[0].value, "下雨中");
});

test("thresholdToSave omits id for new, keeps for existing", () => {
  const fresh = emptyThreshold();
  fresh.name = "T";
  assert.equal("id" in thresholdToSave(fresh), false);
  const existing = thresholdFromWs({ id: "t9", name: "T", value: 3 });
  assert.equal(thresholdToSave(existing).id, "t9");
});

test("thresholdSelectOptions lists custom then builtins", () => {
  const opts = thresholdSelectOptions(
    [{ id: "t1", name: "風速", unit: "m/s" }],
    [{ id: "builtin:th_up_wind", key: "th_up_wind", unit: "m/s" }]
  );
  assert.equal(opts.length, 2);
  assert.equal(opts[0].builtin, false);
  assert.equal(opts[1].builtin, true);
  assert.ok(opts[1].label.includes("內建"));
});

test("validateStaged catches missing names/sensors/values", () => {
  const staged = {
    thresholds: [{ name: "", value: 1, min: 0, max: 10, step: 1 }],
    rules: [
      {
        name: "",
        enabled: true,
        logic: "all",
        cooldown: 0,
        conditions: [{ sensor: "", op: "gt", source: "threshold", threshold_id: "", value: "" }],
        actions: [{ kind: "cover_close", target: "" }],
      },
    ],
  };
  const errors = validateStaged(staged);
  assert.ok(errors.some((e) => e.includes("名稱必填")));
  assert.ok(errors.some((e) => e.includes("感測器必填")));
  assert.ok(errors.some((e) => e.includes("請選擇門檻值")));
  assert.ok(errors.some((e) => e.includes("cover entity")));
});

test("validateStaged passes a clean staged set", () => {
  const staged = {
    thresholds: [{ id: "t1", name: "風速", value: 10, min: 0, max: 50, step: 0.5 }],
    rules: [
      {
        id: "r1",
        name: "R1",
        enabled: true,
        logic: "all",
        cooldown: 180,
        conditions: [{ sensor: "sensor.x", op: "gt", source: "threshold", threshold_id: "t1", value: "" }],
        actions: [],
      },
    ],
  };
  assert.deepEqual(validateStaged(staged), []);
});

test("validateStaged rejects bad ranges and steps", () => {
  const staged = {
    thresholds: [{ name: "T", value: 1, min: 10, max: 5, step: 0 }],
    rules: [],
  };
  const errors = validateStaged(staged);
  assert.ok(errors.some((e) => e.includes("最小值")));
  assert.ok(errors.some((e) => e.includes("step")));
});

test("fmtHit summarizes conditions and would-act", () => {
  const line = fmtHit({
    name: "R1",
    conditions: [
      { sensor: "sensor.x", op: "gt", threshold_id: "t1", current: "33", value: null },
    ],
    would_act: [{ kind: "cover_close", target: "cover.a" }],
  });
  assert.ok(line.includes("R1"));
  assert.ok(line.includes("sensor.x"));
  assert.ok(line.includes("門檻值 t1"));
  assert.ok(line.includes("33"));
  assert.ok(line.includes("cover.a"));
});