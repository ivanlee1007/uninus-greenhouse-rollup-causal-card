// UNiNUS Greenhouse Rollup Causal — firewall-style rules editor card (M8.2).
//
// A management card (not a display card): pick the integration entry, edit the
// user-managed thresholds (built-ins editable inline through their number
// entities), edit the ordered rule chain (drag to reorder), flip the D5
// actuation switch, dry-run against live states, then save atomically through
// the integration's WS commands. UI is tabbed (rules / thresholds / about)
// with a theme-aware palette: primary actions filled, secondary outlined,
// destructive outlined-red, actuation-on solid red. All dynamic values pass
// through esc(); UI text is zh-Hant.

import {
  ACTION_KINDS,
  ACTION_LABELS,
  DEFAULT_COOLDOWN,
  LOGICS,
  LOGIC_LABELS,
  OPS,
  OP_LABELS,
  emptyCondition,
  emptyRule,
  emptyThreshold,
  getStubRulesConfig,
  moveItem,
  normalizeRulesConfig,
  ruleFromWs,
  ruleToSave,
  thresholdFromWs,
  thresholdSelectOptions,
  thresholdToSave,
  validateStaged,
} from "./rules-model.js";

const esc = (s) =>
  String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const STYLES = `
  .rc { padding: 12px; font: 14px/1.5 var(--primary-font-family, sans-serif); color: var(--primary-text-color, #e8eaed); }
  .rc .hd { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
  .rc h2 { margin: 0; font-size: 16px; }
  .rc .chip { padding: 2px 8px; border-radius: 10px; font-size: 12px; border: 1px solid var(--divider-color, #4a505c); color: var(--secondary-text-color, #9aa0a6); }
  .rc .chip.on { background: #b71c1c; border-color: #b71c1c; color: #fff; }
  .rc .chip.ok { border-color: #2e7d32; color: #81c784; }
  .rc .btn { background: var(--primary-color, #03a9f4); color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 13px; font-weight: 600; }
  .rc .btn.sec { background: transparent; color: var(--primary-text-color, #e8eaed); border: 1px solid var(--divider-color, #4a505c); font-weight: 400; }
  .rc .btn.danger { background: transparent; color: #e57373; border: 1px solid #b71c1c; font-weight: 400; }
  .rc .btn.warn { background: #b71c1c; color: #fff; border: 0; }
  .rc .btn:disabled { opacity: .5; cursor: not-allowed; }
  .rc .tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--divider-color, #4a505c); margin-bottom: 10px; }
  .rc .tabs button { background: transparent; border: 0; border-bottom: 2px solid transparent; color: var(--secondary-text-color, #9aa0a6); padding: 8px 12px; cursor: pointer; font-size: 14px; border-radius: 0; font-weight: 400; }
  .rc .tabs button.on { color: var(--primary-color, #03a9f4); border-bottom-color: var(--primary-color, #03a9f4); font-weight: 600; }
  .rc input, .rc select { background: var(--card-background-color, #1c222b); color: inherit; border: 1px solid var(--divider-color, #4a505c); border-radius: 5px; padding: 4px 6px; font-size: 13px; }
  .rc input.num { width: 78px; }
  .rc input.txt { width: 150px; }
  .rc .sec { border: 1px solid var(--divider-color, #4a505c); border-radius: 8px; margin-bottom: 10px; }
  .rc .sec > h3 { margin: 0; padding: 8px 10px; font-size: 14px; border-bottom: 1px solid var(--divider-color, #4a505c); display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .rc .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 7px 10px; border-bottom: 1px solid var(--divider-color, #2c313a); }
  .rc .row:last-child { border-bottom: 0; }
  .rc .row.drag { cursor: grab; }
  .rc .row.drag.over { outline: 2px dashed var(--primary-color, #03a9f4); }
  .rc .grip { opacity: .55; font-size: 15px; }
  .rc .sub { padding: 8px 10px 10px 26px; background: var(--secondary-background-color, #262b33); }
  .rc .sub .row { border-bottom: 0; padding: 4px 0; }
  .rc .muted { opacity: .72; font-size: 12px; }
  .rc .err { color: #ff8a80; font-size: 12px; margin: 4px 10px; }
  .rc .hit { padding: 4px 10px; font-size: 13px; border-bottom: 1px dashed var(--divider-color, #2c313a); }
  .rc label.ck { display: flex; gap: 4px; align-items: center; font-size: 13px; }
  .rc .doc { padding: 8px 12px; font-size: 13px; }
  .rc .doc li { margin: 4px 0; }
  .rc table.ft { width: 100%; border-collapse: collapse; }
  .rc table.ft th { position: sticky; top: 0; background: var(--card-background-color, #1c222b); color: var(--secondary-text-color, #8fa0b0); font-size: 11px; text-transform: uppercase; letter-spacing: .4px; text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--divider-color, #4a505c); white-space: nowrap; z-index: 2; }
  .rc table.ft td { padding: 6px 8px; border-bottom: 1px solid var(--divider-color, #2c313a); vertical-align: middle; font-size: 12.5px; }
  .rc table.ft tr:nth-child(even) td { background: var(--secondary-background-color, #181e27); }
  .rc table.ft tr.tr-hit td { box-shadow: inset 3px 0 0 #2e7d32; }
  .rc table.ft tr.tr-off td.nm { color: var(--secondary-text-color, #6b7885); }
  .rc td.nm { font-weight: 600; cursor: pointer; }
  .rc td.nm:hover { color: var(--primary-color, #6db3f2); }
  .rc .cond .op { color: #e0b341; }
  .rc .cond .thr { color: #6db3f2; }
  .rc .cond .and { color: #5b6a78; }
  .rc .badge { display: inline-block; border-radius: 3px; padding: 1px 7px; font-size: 11px; margin-right: 4px; border: 1px solid; }
  .rc .badge.close { color: #ff9d9d; border-color: #8a2f2f; background: #2a1518; }
  .rc .badge.open { color: #93d69a; border-color: #2e7d32; background: #14251a; }
  .rc .badge.stop { color: #e6c07b; border-color: #8a6d2f; background: #262013; }
  .rc .audit { color: var(--secondary-text-color, #7d8b99); font-size: 11.5px; white-space: nowrap; }
  .rc .sw { position: relative; width: 30px; height: 16px; display: inline-block; }
  .rc .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
  .rc .sw .tr { position: absolute; inset: 0; background: var(--divider-color, #33414f); border-radius: 8px; transition: .15s; cursor: pointer; }
  .rc .sw .tr:before { content: ""; position: absolute; width: 12px; height: 12px; left: 2px; top: 2px; background: var(--secondary-text-color, #9fb0c0); border-radius: 50%; transition: .15s; }
  .rc .sw input:checked + .tr { background: var(--primary-color, #1f6feb); }
  .rc .sw input:checked + .tr:before { transform: translateX(14px); background: #fff; }
  .rc tr.detail td { background: var(--primary-background-color, #10161d) !important; padding: 10px 14px; }
  .rc tr.detail h4 { color: var(--secondary-text-color, #8fa0b0); font-size: 11px; text-transform: uppercase; margin: 8px 0 4px; }
  .rc tr.detail .kv { color: var(--secondary-text-color, #9fb0c0); margin: 2px 0; font-size: 12.5px; }
  .rc tr.detail .kv b { color: var(--primary-text-color, #d7dce4); }
  .rc .fbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
  .rc .fbar input { width: 220px; }
  .rc .fbar .count { color: var(--secondary-text-color, #7d8b99); font-size: 12px; margin-left: auto; }
  .rc .kv { color: var(--secondary-text-color, #9fb0c0); font-size: 12px; margin: 1px 0; }
`;

const TABS = [
  ["rules", "規則鏈"],
  ["thresholds", "門檻值"],
  ["records", "紀錄"],
  ["about", "說明"],
];

export class UninusGreenhouseRollupCausalRulesCard extends HTMLElement {
  constructor() {
    super();
    this._config = normalizeRulesConfig({});
    this._hass = null;
    this._entries = null;
    this._staged = { thresholds: [], rules: [] };
    this._builtins = [];
    this._actuation = false;
    this._semantics = "evaluate-all";
    this._dirty = false;
    this._tab = "rules";
    this._openRule = null;
    this._dragFrom = null;
    this._dragOver = null;
    this._testHits = null;
    this._hitIds = null;
    this._runtime = {};
    this._q = "";
    this._fstate = "all";
    this._records = [];
    this._recFilter = "all";
    this._ioOpen = false;
    this._ioIncBuiltins = false;
    this._ioIncActuation = false;
    this._ioImport = null;
    this._refocusQ = false;
    this._errors = [];
    this._notice = "";
    this._loading = true;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLES}</style><div class="rc" part="card"></div>`;
    this._el = root.querySelector(".rc");
  }

  setConfig(config) {
    this._config = normalizeRulesConfig(config);
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._entries === null) this._loadEntries();
  }

  getCardSize() {
    return 8;
  }
  // NO getConfigElement: a visual-editor element would make the card picker
  // open a (broken, unregistered) editor panel and stall the add flow. The
  // entry is selected on-card instead (header dropdown), so the picker can
  // add this card directly.
  static getStubConfig() {
    return getStubRulesConfig();
  }
  connectedCallback() {
    this._render();
  }

  // ---------------------------------------------------------------- loading
  async _loadEntries() {
    if (!this._hass) return;
    try {
      const entries = await this._hass.callApi("get", "config/config_entries/entry");
      this._entries = entries
        .filter((e) => e.domain === "uninus_greenhouse_rollup_causal")
        .map((e) => ({ entry_id: e.entry_id, title: e.title }));
    } catch (e) {
      this._entries = [];
    }
    this._render();
    this._loadState();
  }

  get _entryId() {
    if (this._config.entry_id) return this._config.entry_id;
    // Default to the first entry so a multi-entry dashboard is never in a
    // dead "nothing selected" state; the picker can still switch.
    if (this._entries && this._entries.length) return this._entries[0].entry_id;
    return "";
  }

  async _loadState() {
    const entryId = this._entryId;
    if (!entryId || !this._hass) {
      // No entry selected (multi-entry dashboard): show the picker instead of
      // sticking on the loading state forever.
      this._loading = false;
      this._render();
      return;
    }
    this._loading = true;
    this._render();
    const D = "uninus_greenhouse_rollup_causal/";
    try {
      const [rl, tl, recRes] = await Promise.all([
        this._hass.connection.sendMessagePromise({ type: D + "rules_list", entry_id: entryId }),
        this._hass.connection.sendMessagePromise({ type: D + "thresholds_list", entry_id: entryId }),
        this._hass.connection
          .sendMessagePromise({ type: D + "rules_records_list", entry_id: entryId, limit: 100 })
          .catch(() => ({ records: [] })),
      ]);
      this._records = recRes.records || [];
      this._staged = {
        rules: (rl.rules || []).map(ruleFromWs),
        thresholds: (tl.thresholds || []).map(thresholdFromWs),
      };
      this._builtins = tl.builtins || [];
      this._runtime = rl.runtime || {};
      this._actuation = !!tl.actuation_enabled;
      this._semantics = tl.semantics || "evaluate-all";
      this._dirty = false;
      this._testHits = null;
      this._hitIds = null;
      this._errors = [];
      this._notice = "";
    } catch (e) {
      this._notice = "載入失敗：" + (e && e.message ? e.message : String(e));
    }
    this._loading = false;
    this._render();
  }

  _markDirty() {
    this._dirty = true;
    this._render();
  }

  // ------------------------------------------------------------------ actions
  async _save() {
    const entryId = this._entryId;
    if (!entryId || !this._hass) return;
    const errors = validateStaged(this._staged);
    if (errors.length) {
      this._errors = errors;
      this._notice = "";
      this._render();
      return;
    }
    const D = "uninus_greenhouse_rollup_causal/";
    try {
      await this._hass.connection.sendMessagePromise({
        type: D + "thresholds_save",
        entry_id: entryId,
        thresholds: this._staged.thresholds.map(thresholdToSave),
      });
      await this._hass.connection.sendMessagePromise({
        type: D + "rules_save",
        entry_id: entryId,
        rules: this._staged.rules.map(ruleToSave),
      });
      this._errors = [];
    } catch (e) {
      this._notice = "儲存失敗：" + (e && e.message ? e.message : String(e));
      this._render();
      return;
    }
    await this._loadState();
    this._notice = "已儲存。";
    this._render();
  }

  async _dryRun() {
    const entryId = this._entryId;
    if (!entryId || !this._hass) return;
    const D = "uninus_greenhouse_rollup_causal/";
    try {
      const res = await this._hass.connection.sendMessagePromise({
        type: D + "rules_test",
        entry_id: entryId,
        rules: this._staged.rules.map(ruleToSave),
      });
      this._testHits = res.hits || [];
      this._hitIds = new Set((res.hits || []).map((h) => h.rule_id));
      this._notice = `Dry-run：${this._testHits.length} 條命中（語義 ${res.semantics}）`;
    } catch (e) {
      this._notice = "Dry-run 失敗：" + (e && e.message ? e.message : String(e));
    }
    this._render();
  }

  async _toggleActuation() {
    const entryId = this._entryId;
    if (!entryId || !this._hass) return;
    const target = !this._actuation;
    try {
      // Options flow: creation body is {handler: <entry_id>} (HA quirk — the
      // options-flow manager maps handler→entry) and progress posts to
      // options/flow/{flow_id}; the plain setup-flow endpoints 400 here.
      const flow = await this._hass.callApi(
        "post",
        "config/config_entries/options/flow",
        { handler: entryId }
      );
      const entries = await this._hass.callApi("get", "config/config_entries/entry");
      const entry = entries.find((e) => e.entry_id === entryId);
      const options = (entry && entry.options) || {};
      await this._hass.callApi(
        "post",
        "config/config_entries/options/flow/" + flow.flow_id,
        { ...options, actuation_enabled: target }
      );
      this._notice = target
        ? "驅動開關已開啟（first-match 語義生效）。"
        : "驅動開關已關閉（回到純判斷模式）。";
    } catch (e) {
      this._notice = "開關切換失敗：" + (e && e.message ? e.message : String(e));
    }
    this._loadState();
  }

  // Built-in threshold edit: proxy through the threshold's own number entity
  // (service call) — clamped server-side, options stay the single source of
  // truth. The options-flow merge path is unsafe from a card because
  // config_entries/get may omit options (would wipe thresholds).
  async _saveBuiltin(index, value) {
    const b = this._builtins[index];
    if (!b || !b.entity_id || !this._hass) return;
    let v = Number(value);
    if (Number.isNaN(v)) return;
    if (b.min != null && b.max != null) v = Math.max(b.min, Math.min(b.max, v));
    try {
      await this._hass.callApi("post", "services/number/set_value", {
        entity_id: b.entity_id,
        value: v,
      });
      this._notice = `內建門檻已更新：${b.key} = ${v}${b.unit || ""}`;
    } catch (e) {
      this._notice = "內建門檻寫入失敗：" + (e && e.message ? e.message : String(e));
    }
    this._loadState();
  }

  // -------------------------------------------------------------------- drag
  _onDragStart(index, ev) {
    this._dragFrom = index;
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "move";
  }
  _onDragOver(index, ev) {
    ev.preventDefault();
    this._dragOver = index;
    this._render();
  }
  _onDrop(index, ev) {
    ev.preventDefault();
    if (this._dragFrom != null && this._dragFrom !== index) {
      this._staged.rules = moveItem(this._staged.rules, this._dragFrom, index);
      this._markDirty();
    }
    this._dragFrom = null;
    this._dragOver = null;
  }

  // ------------------------------------------------------------------ render
  _render() {
    if (!this._el) return;
    if (this._loading) {
      this._el.innerHTML = `<div class="rc"><h2>捲揚因果規則編輯器</h2><div class="muted">載入中…</div></div>`;
      return;
    }
    const entries = this._entries || [];
    if (!entries.length) {
      this._el.innerHTML = `<div class="rc"><h2>捲揚因果規則編輯器</h2><div class="muted">找不到 integration config entry。</div></div>`;
      return;
    }
    const entryId = this._entryId;
    const parts = [];
    // header
    parts.push(`<div class="hd">`);
    parts.push(`<h2>捲揚因果規則編輯器</h2>`);
    if (entries.length > 1 || !this._config.entry_id) {
      parts.push(
        `<select data-act="pick-entry">` +
          entries
            .map(
              (e) =>
                `<option value="${esc(e.entry_id)}"${e.entry_id === entryId ? " selected" : ""}>${esc(e.title)}</option>`
            )
            .join("") +
          `</select>`
      );
    }
    parts.push(
      `<span class="chip ${this._actuation ? "on" : "ok"}">D5：${this._actuation ? "驅動中" : "純判斷"}</span>`,
      `<span class="chip">${this._semantics === "first-match" ? "first-match" : "evaluate-all"}</span>`,
      `<span style="flex:1"></span>`,
      `<button data-act="toggle-d5" class="${this._actuation ? "warn" : "sec"}">${this._actuation ? "關閉驅動" : "開啟驅動"}</button>`,
      `<button data-act="io-toggle" class="btn sec">匯出／匯入</button>`,
      `<button data-act="reload" class="btn sec">重新載入</button>`,
      `<button data-act="save" class="btn">${this._dirty ? "儲存 ●" : "儲存"}</button>`,
      `</div>`
    );
    if (this._notice) parts.push(`<div class="err">${esc(this._notice)}</div>`);
    (this._errors || []).forEach((e) => parts.push(`<div class="err">${esc(e)}</div>`));
    if (this._ioOpen) parts.push(this._renderIoPanel());
    // tabs
    parts.push(`<div class="tabs">`);
    TABS.forEach(([key, label]) => {
      parts.push(
        `<button data-act="tab" data-tab="${key}" class="${this._tab === key ? "on" : ""}">${label}</button>`
      );
    });
    parts.push(`</div>`);
    if (this._tab === "rules") parts.push(this._renderRulesTab());
    else if (this._tab === "thresholds") parts.push(this._renderThresholdsTab());
    else if (this._tab === "records") parts.push(this._renderRecordsTab());
    else parts.push(this._renderAboutTab());
    this._el.innerHTML = parts.join("");
    this._bind();
    if (this._refocusQ) {
      this._refocusQ = false;
      const n = this._el.querySelector('[data-act="q"]');
      if (n) {
        n.focus();
        n.setSelectionRange(n.value.length, n.value.length);
      }
    }
  }

  _fmtFired(ts) {
    if (!ts) return "—";
    const d = new Date(ts * 1000);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  _renderRulesTab() {
    const q = this._q.trim().toLowerCase();
    const list = this._staged.rules.filter((r) => {
      if (this._fstate === "on" && !r.enabled) return false;
      if (this._fstate === "off" && r.enabled) return false;
      if (!q) return true;
      const hay = [
        r.name,
        ...r.conditions.map((c) => `${c.sensor} ${c.op} ${c.threshold_id || c.value}`),
        ...r.actions.map((a) => `${a.kind} ${a.target}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    let html = `<div class="fbar">
      <input data-act="q" value="${esc(this._q)}" placeholder="-filter：規則名稱／感測器／動作…">
      <select data-act="fstate">
        <option value="all"${this._fstate === "all" ? " selected" : ""}>全部狀態</option>
        <option value="on"${this._fstate === "on" ? " selected" : ""}>已啟用</option>
        <option value="off"${this._fstate === "off" ? " selected" : ""}>已停用</option>
      </select>
      <span class="count">${list.length} / ${this._staged.rules.length} 條規則</span>
      <button data-act="dry-run" class="btn sec">Dry-run</button>
      <button data-act="add-rule" class="btn">＋ 新增規則</button>
    </div>`;
    html += `<table class="ft"><thead><tr><th>#</th><th></th><th></th><th>規則</th><th>條件（AND／OR）</th><th>Cooldown</th><th>動作</th><th>最近命中</th><th>計數</th><th></th></tr></thead><tbody>`;
    list.forEach((r) => {
      const i = this._staged.rules.indexOf(r);
      const open = this._openRule === r._seq;
      const hit = this._hitIds && this._hitIds.has(r.id);
      const conds = r.conditions
        .map(
          (c) =>
            `<span class="cond"><span>${esc(c.sensor)}</span> <span class="op">${esc(c.op)}</span> <span class="thr">${esc(c.threshold_id || c.value)}</span></span>`
        )
        .join(` <span class="and">${r.logic === "ALL" ? "AND" : "OR"}</span> `);
      const acts = r.actions.length
        ? r.actions
            .map((a) => {
              const k = a.kind === "cover_open" ? "open" : a.kind === "cover_close" ? "close" : "stop";
              const lbl = k === "open" ? "開" : k === "close" ? "閉" : "停";
              return `<span class="badge ${k}">${lbl}</span>` + (this._actuation ? `<span class="audit">${esc(a.target)}</span>` : `<span class="audit">僅記錄</span>`);
            })
            .join(" ")
        : `<span class="audit">—</span>`;
      const rt = this._runtime[r.id] || {};
      html += `<tr class="${hit ? "tr-hit " : ""}${r.enabled ? "" : "tr-off"}" data-act="rule-head" data-i="${i}" draggable="true">
        <td class="audit">${i + 1}</td>
        <td class="grip">⠿</td>
        <td><label class="sw"><input type="checkbox" data-act="row-on" data-i="${i}"${r.enabled ? " checked" : ""}><span class="tr"></span></label></td>
        <td class="nm" data-act="row-open" data-i="${i}">${esc(r.name || "（未命名）")}</td>
        <td>${conds || `<span class="audit">—</span>`}</td>
        <td class="audit">${esc(r.cooldown)}s</td>
        <td>${acts}</td>
        <td class="audit">${this._fmtFired(rt.last_fired)}</td>
        <td class="audit">${rt.fired_count || 0}</td>
        <td><button data-act="rule-del" data-i="${i}" class="btn danger">刪除</button></td>
      </tr>`;
      if (open) html += `<tr class="detail"><td colspan="10">${this._renderRuleEditor(r, i)}</td></tr>`;
    });
    if (!list.length) {
      html += `<tr><td colspan="10" class="muted" style="padding:10px">尚無符合的規則——按「＋ 新增規則」開始或調整篩選。</td></tr>`;
    }
    html += `</tbody></table>`;
    return html;
  }

  _renderThresholdsTab() {
    // Custom thresholds: dense inline-edit table (design A).
    let html = `<div class="sec"><h3>自訂門檻值（內列直接編輯）<span style="flex:1"></span><button data-act="add-threshold" class="btn">＋ 新增門檻值</button></h3>`;
    html += `<table class="ft"><thead><tr><th>#</th><th>名稱</th><th>單位</th><th>值</th><th>最小</th><th>最大</th><th>Step</th><th></th></tr></thead><tbody>`;
    this._staged.thresholds.forEach((t, i) => {
      html += `<tr>
        <td class="audit">${i + 1}</td>
        <td><input style="width:150px" data-act="th-name" data-i="${i}" value="${esc(t.name)}" placeholder="名稱"></td>
        <td><input style="width:64px" data-act="th-unit" data-i="${i}" value="${esc(t.unit)}" placeholder="單位"></td>
        <td><input class="num" type="number" step="any" data-act="th-value" data-i="${i}" value="${esc(t.value)}"></td>
        <td><input class="num" type="number" step="any" data-act="th-min" data-i="${i}" value="${esc(t.min)}"></td>
        <td><input class="num" type="number" step="any" data-act="th-max" data-i="${i}" value="${esc(t.max)}"></td>
        <td><input class="num" type="number" step="any" data-act="th-step" data-i="${i}" value="${esc(t.step)}"></td>
        <td><button data-act="th-del" data-i="${i}" class="btn danger">刪除</button></td>
      </tr>`;
    });
    if (!this._staged.thresholds.length) {
      html += `<tr><td colspan="8" class="muted" style="padding:10px">尚無自訂門檻值——按「＋ 新增門檻值」開始。</td></tr>`;
    }
    html += `</tbody></table></div>`;
    // Built-in verdict thresholds: ids read-only, values editable inline.
    html += `<div class="sec"><h3>內建裁決門檻值（值可直接編輯）<span style="flex:1"></span><span class="muted">值寫入走各門檻的 number entity（options 為單一來源、服務端 clamp）；裁決邏輯即時生效</span></h3>`;
    html += `<table class="ft"><thead><tr><th>#</th><th>ID</th><th>單位</th><th>範圍</th><th>值</th><th>number entity</th></tr></thead><tbody>`;
    this._builtins.forEach((b, i) => {
      const range = b.min != null && b.max != null ? `${b.min}～${b.max}` : "—";
      html += `<tr>
        <td class="audit">${i + 1}</td>
        <td>${esc(b.id)}</td>
        <td class="audit">${esc(b.unit || "")}</td>
        <td class="audit">${esc(range)}</td>
        <td><input class="num" type="number" step="any" data-act="bi-value" data-i="${i}" value="${b.value == null ? "" : esc(b.value)}" placeholder="unknown" ${b.entity_id ? "" : "disabled"}></td>
        <td class="audit">${esc(b.entity_id || "—")}</td>
      </tr>`;
    });
    html += `</tbody></table></div>`;
    return html;
  }

  _fmtClock(ts) {
    if (!ts) return "—";
    const d = new Date(ts * 1000);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  _renderRecordsTab() {
    const flt = this._recFilter;
    const all = this._records || [];
    const list = all.filter((r) => {
      if (flt === "hits") return !r.cooldown_skipped;
      if (flt === "actions") return (r.actions || []).length > 0;
      return true;
    });
    let html = `<div class="fbar">
      <button data-act="rec-filter" data-f="all" class="btn ${flt === "all" ? "" : "sec"}">全部</button>
      <button data-act="rec-filter" data-f="hits" class="btn ${flt === "hits" ? "" : "sec"}">命中</button>
      <button data-act="rec-filter" data-f="actions" class="btn ${flt === "actions" ? "" : "sec"}">動作</button>
      <span class="count">${list.length} / ${all.length} 筆</span>
      <button data-act="rec-refresh" class="btn sec">重新整理</button>
    </div>`;
    html += `<table class="ft"><thead><tr><th>#</th><th>時間</th><th>規則</th><th>研判</th><th>條件快照</th><th>動作</th><th>語義</th></tr></thead><tbody>`;
    list.forEach((r, i) => {
      const conds = (r.conditions || [])
        .map(
          (c) =>
            `<div class="kv"><span>${esc(c.sensor)}</span> <span class="op">${esc(c.op)}</span> <span>${esc(c.current == null ? "unknown" : c.current)}</span>${c.threshold_id ? ` <span class="thr">（${esc(c.threshold_id)}＝${esc(c.resolved == null ? "unknown" : c.resolved)}）</span>` : ""} ${c.matched ? "✓" : "✗"}</div>`
        )
        .join("");
      const acts = (r.actions || []).length
        ? r.actions
            .map((a) => {
              const k = a.kind === "cover_open" ? "open" : a.kind === "cover_close" ? "close" : "stop";
              const lbl = k === "open" ? "開" : k === "close" ? "閉" : "停";
              const st = a.status === "executed" ? "已執行" : a.status === "failed" ? "失敗" : "僅記錄";
              return `<div class="kv"><span class="badge ${k}">${lbl}</span>${esc(a.target)} <span class="audit">${st}</span></div>`;
            })
            .join("")
        : r.cooldown_skipped
          ? `<span class="audit">—（cooldown 抑制）</span>`
          : `<span class="audit">—</span>`;
      html += `<tr>
        <td class="audit">${i + 1}</td>
        <td class="audit">${this._fmtClock(r.ts)}</td>
        <td class="nm">${esc(r.rule || r.rule_id)}</td>
        <td>${r.cooldown_skipped ? `<span class="badge stop">cooldown 跳過</span>` : `<span class="badge open">命中</span>`}</td>
        <td>${conds || `<span class="audit">—</span>`}</td>
        <td>${acts}</td>
        <td class="audit">${esc(r.semantics || "")}</td>
      </tr>`;
    });
    if (!list.length) {
      html += `<tr><td colspan="7" class="muted" style="padding:10px">尚無紀錄——過 cooldown 的命中（與驅動開啟時的 cooldown 抑制）會產生紀錄。</td></tr>`;
    }
    html += `</tbody></table>`;
    return html;
  }

  _fmtStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  }

  _renderIoPanel() {
    let html = `<div class="sec"><h3>匯出／匯入<span style="flex:1"></span><button data-act="io-close" class="btn sec">關閉</button></h3>`;
    html += `<div class="row">
      <label class="ck"><input type="checkbox" data-act="io-inc-b"${this._ioIncBuiltins ? " checked" : ""}>帶入內建門檻值</label>
      <label class="ck"><input type="checkbox" data-act="io-inc-a"${this._ioIncActuation ? " checked" : ""}>帶入 D5 開關</label>
      <span style="flex:1"></span>
      <button data-act="io-export" class="btn">匯出 JSON</button>
    </div>`;
    html += `<div class="row">
      <button data-act="io-pick" class="btn sec">選擇匯入檔案…</button>
      <input type="file" accept=".json,application/json" style="display:none" data-act="io-file">
      <span class="muted">匯入＝整份替換（replace-only）；內建值走 number entity、D5 走 options。</span>
    </div>`;
    const imp = this._ioImport;
    if (imp) {
      html += `<div class="row muted">預覽：${imp.thresholds} 門檻值・${imp.rules} 規則${imp.builtins ? `・內建 ${imp.builtins} 鍵` : ""}${imp.actuation != null ? `・D5=${imp.actuation ? "開" : "關"}` : ""}（來源：${esc(imp.source || "?")}）</div>`;
      (imp.warnings || []).forEach((w) => (html += `<div class="err">警告：${esc(w)}</div>`));
      html += `<div class="row"><button data-act="io-import" class="btn">確認匯入（替換）</button><button data-act="io-cancel" class="btn sec">取消</button></div>`;
    }
    html += `</div>`;
    return html;
  }

  async _exportBundle() {
    const entryId = this._entryId;
    if (!entryId || !this._hass) return;
    const D = "uninus_greenhouse_rollup_causal/";
    try {
      const bundle = await this._hass.connection.sendMessagePromise({
        type: D + "rules_export",
        entry_id: entryId,
        include_builtins: this._ioIncBuiltins,
        include_actuation: this._ioIncActuation,
      });
      const title = (this._entries || []).find((e) => e.entry_id === entryId);
      const name = `${(title && title.title) || "entry"}_rules_${this._fmtStamp()}.json`;
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this._notice = `已匯出 ${name}（${(bundle.rules || []).length} 規則・${(bundle.thresholds || []).length} 門檻值）。`;
    } catch (e) {
      this._notice = "匯出失敗：" + (e && e.message ? e.message : String(e));
    }
    this._render();
  }

  _readImportFile(node) {
    const file = node.files && node.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const bundle = JSON.parse(String(reader.result));
        if (!bundle || !Array.isArray(bundle.thresholds) || !Array.isArray(bundle.rules)) {
          this._ioImport = {
            thresholds: 0,
            rules: 0,
            warnings: ["檔案缺少 thresholds／rules 陣列——非本產品 envelope。"],
          };
        } else {
          const thIds = new Set(
            bundle.thresholds.map((t) => t && t.id).filter(Boolean)
          );
          const warnings = [];
          const states = (this._hass && this._hass.states) || {};
          const unknown = new Set();
          const dangling = new Set();
          bundle.rules.forEach((r) => {
            (r.conditions || []).forEach((c) => {
              if (c.sensor && !states[c.sensor]) unknown.add(c.sensor);
              if (
                c.threshold_id &&
                !String(c.threshold_id).startsWith("builtin:") &&
                !thIds.has(c.threshold_id)
              )
                dangling.add(c.threshold_id);
            });
          });
          if (unknown.size) warnings.push("感測器不存在於本 instance：" + [...unknown].join("、"));
          if (dangling.size) warnings.push("門檻引用懸空：" + [...dangling].join("、"));
          this._ioImport = {
            bundle,
            thresholds: bundle.thresholds.length,
            rules: bundle.rules.length,
            builtins: bundle.builtins ? Object.keys(bundle.builtins).length : 0,
            actuation:
              typeof bundle.actuation_enabled === "boolean"
                ? bundle.actuation_enabled
                : null,
            source: bundle.source_entry || file.name,
            warnings,
          };
        }
      } catch (e) {
        this._ioImport = {
          thresholds: 0,
          rules: 0,
          warnings: ["JSON 解析失敗：" + (e && e.message ? e.message : String(e))],
        };
      }
      this._render();
    };
    reader.readAsText(file);
  }

  async _importBundle() {
    const imp = this._ioImport;
    const entryId = this._entryId;
    if (!imp || !imp.bundle || !entryId || !this._hass) return;
    const D = "uninus_greenhouse_rollup_causal/";
    const payload = {
      type: D + "rules_import",
      entry_id: entryId,
      thresholds: imp.bundle.thresholds,
      rules: imp.bundle.rules,
    };
    if (imp.bundle.builtins) payload.builtins = imp.bundle.builtins;
    if (typeof imp.bundle.actuation_enabled === "boolean")
      payload.actuation_enabled = imp.bundle.actuation_enabled;
    try {
      const res = await this._hass.connection.sendMessagePromise(payload);
      this._ioImport = null;
      this._ioOpen = false;
      await this._loadState();
      this._notice = `已匯入：${res.rules} 規則・${res.thresholds} 門檻值${res.builtins ? `・內建 ${res.builtins} 鍵` : ""}${res.actuation_enabled != null ? `・D5=${res.actuation_enabled ? "開" : "關"}` : ""}。`;
    } catch (e) {
      this._notice = "匯入失敗：" + (e && e.message ? e.message : String(e));
    }
    this._render();
  }

  _renderAboutTab() {
    const refs = this._referencedSensors();
    return `<div class="sec"><h3>說明</h3><div class="doc"><ul>
      <li><strong>雙模式語義</strong>：D5 開關開＝first-match（有序鏈，第一條命中即停，避免矛盾驅動指令）；關＝evaluate-all（全部規則獨立評估、完整可見）。</li>
      <li><strong>cooldown</strong>：每規則最小動作間隔（預設 ${DEFAULT_COOLDOWN}s）；cooldown 內跳過動作執行，但結果 sensor 仍即時反映命中狀態。</li>
      <li><strong>自動稽核</strong>：每次命中過 cooldown 即發 <code>uninus_greenhouse_rollup_causal_rule_fired</code> 事件＋計數（last_fired／fired_count）。</li>
      <li><strong>D5 驅動開關</strong>：預設關＝純判斷（整合永不驅動設備）；開＝規則可帶 cover 開／閉／停動作。</li>
      <li><strong>規則引用感測器</strong>：${refs.length ? esc(refs.join("、")) : "（尚無）"}</li>
      <li><strong>儲存</strong>＝thresholds_save＋rules_save 整份原子寫；存檔不觸發動作（避免 surprise-fire），Dry-run 可預覽命中。</li>
    </ul></div></div>`;
  }

  _referencedSensors() {
    const s = new Set();
    this._staged.rules.forEach((r) =>
      r.conditions.forEach((c) => {
        if (c.sensor) s.add(c.sensor);
      })
    );
    return [...s].sort();
  }

  _renderRuleEditor(r, i) {
    const opts = thresholdSelectOptions(this._staged.thresholds, this._builtins);
    let html = `<div class="sub">`;
    html += `<div class="row">
      <input class="txt" data-act="r-name" data-i="${i}" value="${esc(r.name)}" placeholder="規則名稱">
      <label class="ck"><input type="checkbox" data-act="r-enabled" data-i="${i}"${r.enabled ? " checked" : ""}>啟用</label>
      <select data-act="r-logic" data-i="${i}">${LOGICS.map((l) => `<option value="${l}"${r.logic === l ? " selected" : ""}>${esc(LOGIC_LABELS[l])}</option>`).join("")}</select>
      <input class="num" type="number" min="0" data-act="r-cooldown" data-i="${i}" value="${esc(r.cooldown)}" title="cooldown 秒">
    </div>`;
    r.conditions.forEach((c, j) => {
      html += `<div class="row">
        <span class="muted">感測器</span>
        <input class="txt" data-act="c-sensor" data-i="${i}" data-j="${j}" value="${esc(c.sensor)}" list="rc-entities" placeholder="entity_id">
        <select data-act="c-op" data-i="${i}" data-j="${j}">${OPS.map((o) => `<option value="${o}"${c.op === o ? " selected" : ""}>${esc(OP_LABELS[o])}</option>`).join("")}</select>
        <select data-act="c-source" data-i="${i}" data-j="${j}">
          <option value="threshold"${c.source === "threshold" ? " selected" : ""}>門檻值</option>
          <option value="literal"${c.source === "literal" ? " selected" : ""}>直接值</option>
        </select>`;
      if (c.source === "threshold") {
        html += `<select data-act="c-th" data-i="${i}" data-j="${j}"><option value="">（選門檻值）</option>${opts
          .map((o) => `<option value="${esc(o.value)}"${o.value === c.threshold_id ? " selected" : ""}>${esc(o.label)}</option>`)
          .join("")}</select>`;
      } else {
        html += `<input class="txt" data-act="c-value" data-i="${i}" data-j="${j}" value="${esc(c.value)}" placeholder="值（數字或字串）">`;
      }
      html += `<button data-act="c-del" data-i="${i}" data-j="${j}" class="btn danger">刪除</button></div>`;
    });
    html += `<div class="row"><button data-act="c-add" data-i="${i}" class="btn sec">＋ 條件</button>`;
    if (this._actuation) {
      r.actions.forEach((a, j) => {
        html += `<span class="muted">動作</span>
          <select data-act="a-kind" data-i="${i}" data-j="${j}">${ACTION_KINDS.map((k) => `<option value="${k}"${a.kind === k ? " selected" : ""}>${esc(ACTION_LABELS[k])}</option>`).join("")}</select>
          <input class="txt" data-act="a-target" data-i="${i}" data-j="${j}" value="${esc(a.target)}" list="rc-covers" placeholder="cover entity">
          <button data-act="a-del" data-i="${i}" data-j="${j}" class="btn danger">刪除</button>`;
      });
      html += `<button data-act="a-add" data-i="${i}" class="btn sec">＋ 動作</button>`;
    } else {
      html += `<span class="muted">驅動動作僅在 D5 開關開啟時可加。</span>`;
    }
    html += `</div></div>`;
    return html;
  }

  // -------------------------------------------------------------------- bind
  _bind() {
    const root = this.shadowRoot;
    root.querySelectorAll("[data-act]").forEach((node) => {
      const act = node.getAttribute("data-act");
      const i = Number(node.getAttribute("data-i") || "-1");
      const j = Number(node.getAttribute("data-j") || "-1");
      const rule = () => this._staged.rules[i];
      const cond = () => rule().conditions[j];
      const th = () => this._staged.thresholds[i];
      switch (act) {
        case "tab":
          node.addEventListener("click", () => {
            this._tab = node.getAttribute("data-tab") || "rules";
            this._render();
          });
          break;
        case "pick-entry":
          node.addEventListener("change", () => {
            this._config = { ...this._config, entry_id: node.value };
            this._dispatchConfig();
            this._loadState();
          });
          break;
        case "toggle-d5":
          node.addEventListener("click", () => this._toggleActuation());
          break;
        case "dry-run":
          node.addEventListener("click", () => this._dryRun());
          break;
        case "reload":
          node.addEventListener("click", () => this._loadEntries());
          break;
        case "q":
          node.addEventListener("input", () => {
            this._q = node.value;
            this._refocusQ = true;
            this._render();
          });
          break;
        case "fstate":
          node.addEventListener("change", () => {
            this._fstate = node.value;
            this._render();
          });
          break;
        case "row-open":
          node.addEventListener("click", () => {
            this._openRule = this._openRule === rule()._seq ? null : rule()._seq;
            this._render();
          });
          break;
        case "row-on":
          node.addEventListener("change", () => {
            rule().enabled = node.checked;
            this._markDirty();
          });
          break;
        case "rec-filter":
          node.addEventListener("click", () => {
            this._recFilter = node.getAttribute("data-f") || "all";
            this._render();
          });
          break;
        case "rec-refresh":
          node.addEventListener("click", () => this._loadState());
          break;
        case "io-toggle":
          node.addEventListener("click", () => {
            this._ioOpen = !this._ioOpen;
            this._ioImport = null;
            this._render();
          });
          break;
        case "io-close":
          node.addEventListener("click", () => {
            this._ioOpen = false;
            this._ioImport = null;
            this._render();
          });
          break;
        case "io-inc-b":
          node.addEventListener("change", () => {
            this._ioIncBuiltins = node.checked;
          });
          break;
        case "io-inc-a":
          node.addEventListener("change", () => {
            this._ioIncActuation = node.checked;
          });
          break;
        case "io-export":
          node.addEventListener("click", () => this._exportBundle());
          break;
        case "io-pick":
          node.addEventListener("click", () => {
            const f = this._el.querySelector('[data-act="io-file"]');
            if (f) f.click();
          });
          break;
        case "io-file":
          node.addEventListener("change", () => this._readImportFile(node));
          break;
        case "io-import":
          node.addEventListener("click", () => this._importBundle());
          break;
        case "io-cancel":
          node.addEventListener("click", () => {
            this._ioImport = null;
            this._render();
          });
          break;
        case "save":
          node.addEventListener("click", () => this._save());
          break;
        case "add-threshold":
          node.addEventListener("click", () => {
            this._staged.thresholds = this._staged.thresholds.concat([emptyThreshold()]);
            this._markDirty();
          });
          break;
        case "th-del":
          node.addEventListener("click", () => {
            this._staged.thresholds = this._staged.thresholds.filter((_, k) => k !== i);
            this._markDirty();
          });
          break;
        case "bi-value":
          node.addEventListener("change", () => this._saveBuiltin(i, node.value));
          break;
        case "add-rule":
          node.addEventListener("click", () => {
            const r = emptyRule();
            r._open = true;
            this._openRule = r._seq;
            this._tab = "rules";
            this._staged.rules = this._staged.rules.concat([r]);
            this._markDirty();
          });
          break;
        case "rule-toggle":
          node.addEventListener("click", () => {
            this._openRule = this._openRule === rule()._seq ? null : rule()._seq;
            this._render();
          });
          break;
        case "rule-del":
          node.addEventListener("click", () => {
            this._staged.rules = this._staged.rules.filter((_, k) => k !== i);
            this._markDirty();
          });
          break;
        case "rule-head": {
          node.addEventListener("dragstart", (ev) => this._onDragStart(i, ev));
          node.addEventListener("dragover", (ev) => this._onDragOver(i, ev));
          node.addEventListener("dragleave", () => {
            this._dragOver = null;
          });
          node.addEventListener("drop", (ev) => this._onDrop(i, ev));
          node.addEventListener("dragend", () => {
            this._dragFrom = null;
            this._dragOver = null;
          });
          break;
        }
        case "th-name":
        case "th-unit":
        case "th-value":
        case "th-min":
        case "th-max":
        case "th-step":
        case "r-name":
        case "r-cooldown":
        case "c-sensor":
        case "c-value":
        case "a-target":
          node.addEventListener("input", () => {
            const key = { "th-name": "name", "th-unit": "unit", "th-value": "value", "th-min": "min", "th-max": "max", "th-step": "step", "r-name": "name", "r-cooldown": "cooldown", "c-sensor": "sensor", "c-value": "value", "a-target": "target" }[act];
            if (act.startsWith("th-")) th()[key] = node.value;
            else if (act.startsWith("r-")) rule()[key] = node.value;
            else if (act.startsWith("c-")) cond()[key] = node.value;
            else rule().actions[j][key] = node.value;
            // Mark dirty WITHOUT re-rendering: a re-render per keystroke
            // would rebuild the input being typed into and drop focus.
            this._dirty = true;
            const sv = this._el.querySelector('[data-act="save"]');
            if (sv) sv.textContent = "儲存 ●";
          });
          break;
        case "r-enabled":
          node.addEventListener("change", () => {
            rule().enabled = node.checked;
            this._markDirty();
          });
          break;
        case "r-logic":
          node.addEventListener("change", () => {
            rule().logic = node.value;
            this._markDirty();
          });
          break;
        case "c-op":
          node.addEventListener("change", () => {
            cond().op = node.value;
            this._markDirty();
          });
          break;
        case "c-source":
          node.addEventListener("change", () => {
            cond().source = node.value;
            if (node.value === "threshold") cond().value = "";
            else cond().threshold_id = "";
            this._markDirty();
          });
          break;
        case "c-th":
          node.addEventListener("change", () => {
            cond().threshold_id = node.value;
            this._markDirty();
          });
          break;
        case "c-del":
          node.addEventListener("click", () => {
            rule().conditions = rule().conditions.filter((_, k) => k !== j);
            this._markDirty();
          });
          break;
        case "c-add":
          node.addEventListener("click", () => {
            rule().conditions = rule().conditions.concat([emptyCondition()]);
            this._markDirty();
          });
          break;
        case "a-kind":
          node.addEventListener("change", () => {
            rule().actions[j].kind = node.value;
            this._markDirty();
          });
          break;
        case "a-del":
          node.addEventListener("click", () => {
            rule().actions = rule().actions.filter((_, k) => k !== j);
            this._markDirty();
          });
          break;
        case "a-add":
          node.addEventListener("click", () => {
            rule().actions = rule().actions.concat([{ kind: "cover_close", target: "" }]);
            this._markDirty();
          });
          break;
        default:
          break;
      }
    });
    // datalists for entity pickers (sensors + covers)
    if (this._hass && !root.querySelector("datalist#rc-entities")) {
      const states = Object.values(this._hass.states || {});
      const sensors = states.map((s) => s.entity_id).sort();
      const covers = states
        .filter((s) => s.entity_id.startsWith("cover."))
        .map((s) => s.entity_id)
        .sort();
      const dl = document.createElement("datalist");
      dl.id = "rc-entities";
      dl.innerHTML = sensors.map((id) => `<option value="${esc(id)}">`).join("");
      root.appendChild(dl);
      const dl2 = document.createElement("datalist");
      dl2.id = "rc-covers";
      dl2.innerHTML = covers.map((id) => `<option value="${esc(id)}">`).join("");
      root.appendChild(dl2);
    }
  }

  _dispatchConfig() {
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      })
    );
  }
}