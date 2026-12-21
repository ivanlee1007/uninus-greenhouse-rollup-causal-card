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
  fmtHit,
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
`;

const TABS = [
  ["rules", "規則鏈"],
  ["thresholds", "門檻值"],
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
      const [rl, tl] = await Promise.all([
        this._hass.connection.sendMessagePromise({ type: D + "rules_list", entry_id: entryId }),
        this._hass.connection.sendMessagePromise({ type: D + "thresholds_list", entry_id: entryId }),
      ]);
      this._staged = {
        rules: (rl.rules || []).map(ruleFromWs),
        thresholds: (tl.thresholds || []).map(thresholdFromWs),
      };
      this._builtins = tl.builtins || [];
      this._actuation = !!tl.actuation_enabled;
      this._semantics = tl.semantics || "evaluate-all";
      this._dirty = false;
      this._testHits = null;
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
      this._notice = "已儲存。";
      this._errors = [];
    } catch (e) {
      this._notice = "儲存失敗：" + (e && e.message ? e.message : String(e));
    }
    this._loadState();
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
      `<button data-act="reload" class="btn sec">重新載入</button>`,
      `<button data-act="save" class="btn">${this._dirty ? "儲存 ●" : "儲存"}</button>`,
      `</div>`
    );
    if (this._notice) parts.push(`<div class="err">${esc(this._notice)}</div>`);
    (this._errors || []).forEach((e) => parts.push(`<div class="err">${esc(e)}</div>`));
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
    else parts.push(this._renderAboutTab());
    this._el.innerHTML = parts.join("");
    this._bind();
  }

  _renderRulesTab() {
    let html = `<div class="sec"><h3>規則鏈（拖曳排序）<span style="flex:1"></span><button data-act="dry-run" class="btn sec">Dry-run 測試</button><button data-act="add-rule" class="btn">＋ 新增規則</button></h3>`;
    this._staged.rules.forEach((r, i) => {
      const open = this._openRule === r._seq;
      html += `<div class="row drag${this._dragOver === i ? " over" : ""}" draggable="true" data-act="rule-head" data-i="${i}">
        <span class="grip">⠿</span>
        <span>${r.enabled ? "" : "［停用］"}</span>
        <strong>${esc(r.name || "（未命名）")}</strong>
        <span class="muted">${r.conditions.length} 條件・cooldown ${esc(r.cooldown)}s</span>
        <span style="flex:1"></span>
        <button data-act="rule-toggle" data-i="${i}" class="btn sec">${open ? "收合" : "編輯"}</button>
        <button data-act="rule-del" data-i="${i}" class="btn danger">刪除</button>
      </div>`;
      if (open) html += this._renderRuleEditor(r, i);
    });
    if (!this._staged.rules.length) {
      html += `<div class="row muted">尚無規則——按「＋ 新增規則」開始。</div>`;
    }
    html += `</div>`;
    if (this._testHits) {
      html += `<div class="sec"><h3>Dry-run 結果</h3>`;
      if (!this._testHits.length) html += `<div class="row muted">無命中。</div>`;
      this._testHits.forEach((h) => (html += `<div class="hit">${esc(fmtHit(h))}</div>`));
      html += `</div>`;
    }
    return html;
  }

  _renderThresholdsTab() {
    let html = `<div class="sec"><h3>自訂門檻值（可增刪）<span style="flex:1"></span><button data-act="add-threshold" class="btn">＋ 新增門檻值</button></h3>`;
    this._staged.thresholds.forEach((t, i) => {
      html += `<div class="row">
        <input class="txt" data-act="th-name" data-i="${i}" value="${esc(t.name)}" placeholder="名稱">
        <input class="txt" style="width:70px" data-act="th-unit" data-i="${i}" value="${esc(t.unit)}" placeholder="單位">
        <input class="num" type="number" step="any" data-act="th-value" data-i="${i}" value="${esc(t.value)}" title="值">
        <input class="num" type="number" step="any" data-act="th-min" data-i="${i}" value="${esc(t.min)}" title="最小">
        <input class="num" type="number" step="any" data-act="th-max" data-i="${i}" value="${esc(t.max)}" title="最大">
        <input class="num" type="number" step="any" data-act="th-step" data-i="${i}" value="${esc(t.step)}" title="step">
        <button data-act="th-del" data-i="${i}" class="btn danger">刪除</button>
      </div>`;
    });
    if (!this._staged.thresholds.length) {
      html += `<div class="row muted">尚無自訂門檻值。</div>`;
    }
    html += `</div>`;
    html += `<div class="sec"><h3>內建裁決門檻值（可直接編輯值）</h3>`;
    this._builtins.forEach((b, i) => {
      const range =
        b.min != null && b.max != null ? `${b.min}～${b.max}${b.unit || ""}` : "";
      html += `<div class="row">
        <code>${esc(b.id)}</code>
        <span class="muted">${esc(b.unit || "")}${range ? "　範圍 " + esc(range) : ""}</span>
        <span style="flex:1"></span>
        <input class="num" type="number" step="any" data-act="bi-value" data-i="${i}" value="${b.value == null ? "" : esc(b.value)}" placeholder="unknown" ${b.entity_id ? "" : "disabled"}>
      </div>`;
    });
    html += `<div class="row muted">值寫入走各門檻的 number entity（options 為單一來源、服務端 clamp）；裁決邏輯即時生效。</div></div>`;
    return html;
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
            this._dirty = true;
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