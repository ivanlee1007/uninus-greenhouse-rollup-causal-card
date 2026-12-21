// UNiNUS Greenhouse Rollup Causal — rules editor card model (M8.2).
//
// Pure logic for the firewall-style rules editor card: staged list
// manipulation (drag reorder, add/remove), WS payload ↔ editor row mapping,
// client-side pre-validation and dry-run formatting. No DOM, no hass —
// unit-tested in tests/rules-model.test.js.

export const OPS = ["gt", "lt", "ge", "le", "eq", "ne"];
export const OP_LABELS = {
  gt: "大於 >",
  lt: "小於 <",
  ge: "大於等於 ≥",
  le: "小於等於 ≤",
  eq: "等於 =",
  ne: "不等於 ≠",
};
export const LOGICS = ["all", "any"];
export const LOGIC_LABELS = { all: "全部條件成立 (all)", any: "任一條件成立 (any)" };
export const ACTION_KINDS = ["cover_open", "cover_close", "cover_stop"];
export const ACTION_LABELS = {
  cover_open: "開啟 cover",
  cover_close: "關閉 cover",
  cover_stop: "停止 cover",
};
export const DEFAULT_COOLDOWN = 180;
export const WIDE_MIN = -1000000;
export const WIDE_MAX = 1000000;

export function normalizeRulesConfig(config) {
  const cfg = config && typeof config === "object" ? config : {};
  return {
    type: cfg.type || "uninus-greenhouse-rollup-causal-rules-card",
    entry_id: typeof cfg.entry_id === "string" ? cfg.entry_id : "",
    entry_title: typeof cfg.entry_title === "string" ? cfg.entry_title : "",
  };
}

export function getStubRulesConfig() {
  return { type: "uninus-greenhouse-rollup-causal-rules-card" };
}

let _seq = 0;
function nextSeq() {
  _seq += 1;
  return _seq;
}

export function emptyThreshold() {
  return {
    id: "", // empty = new; server assigns
    name: "",
    unit: "",
    value: 0,
    min: WIDE_MIN,
    max: WIDE_MAX,
    step: 0.1,
    _seq: nextSeq(),
  };
}

export function emptyCondition() {
  return {
    sensor: "",
    op: "gt",
    source: "threshold", // "threshold" | "literal"
    threshold_id: "",
    value: "",
  };
}

export function emptyRule() {
  return {
    id: "", // empty = new; server assigns
    name: "",
    enabled: true,
    logic: "all",
    cooldown: DEFAULT_COOLDOWN,
    conditions: [emptyCondition()],
    actions: [],
    _open: false,
    _seq: nextSeq(),
  };
}

/** Move an item from→to in a list (drag reorder). Returns a new list. */
export function moveItem(list, from, to) {
  const out = list.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) {
    return out;
  }
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Editor row → WS save payload (rule). New rules omit id (server assigns). */
export function ruleToSave(rule) {
  const payload = {
    name: rule.name,
    enabled: !!rule.enabled,
    logic: rule.logic,
    cooldown: Number(rule.cooldown) || 0,
    conditions: rule.conditions.map(conditionToSave),
    actions: rule.actions.map((a) => ({ kind: a.kind, target: a.target })),
  };
  if (rule.id) payload.id = rule.id;
  return payload;
}

export function conditionToSave(cond) {
  const base = { sensor: cond.sensor, op: cond.op };
  if (cond.source === "threshold") {
    return { ...base, threshold_id: cond.threshold_id };
  }
  const raw = cond.value;
  const asNumber = Number(raw);
  const isNumber = raw !== "" && raw !== null && !Number.isNaN(asNumber);
  return { ...base, value: isNumber ? asNumber : String(raw) };
}

/** Editor row → WS save payload (threshold). New ones omit id. */
export function thresholdToSave(item) {
  const payload = {
    name: item.name,
    unit: item.unit || "",
    value: Number(item.value),
    min: Number(item.min),
    max: Number(item.max),
    step: Number(item.step),
  };
  if (item.id) payload.id = item.id;
  return payload;
}

/** WS rule payload → editor row (adds UI-only fields). */
export function ruleFromWs(raw) {
  return {
    id: raw.id || "",
    name: raw.name || "",
    enabled: raw.enabled !== false,
    logic: raw.logic === "any" ? "any" : "all",
    cooldown: Number(raw.cooldown) || DEFAULT_COOLDOWN,
    conditions: (raw.conditions || []).map((c) => ({
      sensor: c.sensor || "",
      op: OPS.includes(c.op) ? c.op : "gt",
      source: c.threshold_id ? "threshold" : "literal",
      threshold_id: c.threshold_id || "",
      value: c.threshold_id ? "" : String(c.value ?? ""),
    })),
    actions: (raw.actions || []).map((a) => ({ kind: a.kind, target: a.target || "" })),
    _open: false,
    _seq: nextSeq(),
  };
}

export function thresholdFromWs(raw) {
  return {
    id: raw.id || "",
    name: raw.name || "",
    unit: raw.unit || "",
    value: Number(raw.value) || 0,
    min: raw.min != null ? Number(raw.min) : WIDE_MIN,
    max: raw.max != null ? Number(raw.max) : WIDE_MAX,
    step: raw.step != null ? Number(raw.step) : 0.1,
    _seq: nextSeq(),
  };
}

/** Select options for condition threshold pickers (custom + built-in refs). */
export function thresholdSelectOptions(thresholds, builtins) {
  const custom = (thresholds || []).map((t) => ({
    value: t.id,
    label: t.name + (t.unit ? `（${t.unit}）` : ""),
    builtin: false,
  }));
  const builtin = (builtins || []).map((b) => ({
    value: b.id,
    label: `內建 ${b.key}${b.unit ? `（${b.unit}）` : ""}`,
    builtin: true,
  }));
  return custom.concat(builtin);
}

/** Client-side pre-validation before save; returns a list of zh-Hant errors. */
export function validateStaged(staged) {
  const errors = [];
  (staged.thresholds || []).forEach((t, i) => {
    if (!String(t.name || "").trim()) errors.push(`門檻值 #${i + 1}：名稱必填`);
    if (Number.isNaN(Number(t.value))) errors.push(`門檻值 #${i + 1}：值必須是數字`);
    if (Number(t.min) > Number(t.max)) {
      errors.push(`門檻值 #${i + 1}：最小值不得大於最大值`);
    }
    if (!(Number(t.step) > 0)) errors.push(`門檻值 #${i + 1}：step 必須大於 0`);
  });
  (staged.rules || []).forEach((r, i) => {
    const tag = `規則 #${i + 1}`;
    if (!String(r.name || "").trim()) errors.push(`${tag}：名稱必填`);
    if (!(Number(r.cooldown) >= 0)) errors.push(`${tag}：cooldown 不得為負`);
    if (!r.conditions || !r.conditions.length) errors.push(`${tag}：至少需要一個條件`);
    (r.conditions || []).forEach((c, j) => {
      const ctag = `${tag} 條件 #${j + 1}`;
      if (!String(c.sensor || "").trim()) errors.push(`${ctag}：感測器必填`);
      if (!OPS.includes(c.op)) errors.push(`${ctag}：運算子無效`);
      if (c.source === "threshold") {
        if (!String(c.threshold_id || "").trim()) errors.push(`${ctag}：請選擇門檻值`);
      } else if (c.value === "" || c.value == null) {
        errors.push(`${ctag}：請填值或改選門檻值`);
      }
    });
    (r.actions || []).forEach((a, j) => {
      const atag = `${tag} 動作 #${j + 1}`;
      if (!ACTION_KINDS.includes(a.kind)) errors.push(`${atag}：動作類型無效`);
      if (ACTION_KINDS.includes(a.kind) && !String(a.target || "").trim()) {
        errors.push(`${atag}：請填 cover entity`);
      }
    });
  });
  return errors;
}

/** One-line zh-Hant summary of a dry-run hit. */
export function fmtHit(hit) {
  const conds = (hit.conditions || [])
    .map((c) => {
      const target =
        c.threshold_id != null ? `門檻值 ${c.threshold_id}` : `值 ${c.value}`;
      return `${c.sensor} ${c.op} ${target}（現值 ${c.current == null ? "unknown" : c.current}）`;
    })
    .join("；");
  const acts = (hit.would_act || [])
    .map((a) => `${ACTION_LABELS[a.kind] || a.kind} ${a.target}`)
    .join("、");
  return `${hit.name}：${conds}${acts ? ` → 將${acts}` : ""}`;
}