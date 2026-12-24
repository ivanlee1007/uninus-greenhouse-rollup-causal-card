// UNiNUS Greenhouse Rollup Causal Card — config editor.
//
// Display-only configuration surface: every field edits the Lovelace card config
// (dispatches `config-changed`); nothing here writes to Home Assistant. Uses the
// native ha-entity-picker / ha-textfield frontend elements.

import { THEME_OPTIONS, FONT_LEVEL_OPTIONS, SIDES, DEFAULT_CONFIG, EDIT_STATE, resolveRollups, textDefaults } from "./model.js";

const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ENV_FIELDS = [
  ["wind_speed", "風速感測器（m/s）"],
  ["wind_dir", "風向感測器"],
  ["rain_state", "下雨狀態感測器"],
  ["rain_boolean", "下雨 boolean"],
  ["out_temp", "戶外站溫度"],
  ["out_humd", "戶外站濕度"],
];
const TH_FIELDS = [
  ["up_wind", "上捲揚風速門檻"],
  ["up_low_temp", "上捲揚低溫門檻"],
  ["s1_wind", "下捲揚 s1 風速門檻"],
  ["s2_wind", "下捲揚 s2 風速門檻"],
  ["s1_low_temp", "下捲揚 s1 低溫門檻"],
  ["s2_low_temp", "下捲揚 s2 低溫門檻"],
];
const COVER_SIDES = [
  ["north", "北"],
  ["east", "東"],
  ["south", "南"],
  ["west", "西"],
];

const STYLES = `
  .ed{display:flex;flex-direction:column;gap:14px;padding:4px 2px;font-family:var(--paper-font-body1_-_font-family,system-ui,sans-serif)}
  .sec{border:1px solid var(--divider-color,rgba(20,40,50,.12));border-radius:12px;padding:10px 12px}
  .sec > h3{margin:0 0 8px;font-size:13px;font-weight:800;color:var(--primary-text-color,#15262e)}
  .row{display:grid;grid-template-columns:1fr 1.4fr;gap:8px;align-items:center;margin-bottom:8px}
  .row:last-child{margin-bottom:0}
  .row label{font-size:12px;font-weight:600;color:var(--secondary-text-color,#51636c)}
  ha-entity-picker,ha-textfield{width:100%}
  .hint{font-size:11px;color:var(--secondary-text-color,#51636c);margin:2px 0 8px;line-height:1.5}
  .zone{border-top:1px dashed var(--divider-color,rgba(20,40,50,.12));padding-top:8px;margin-top:8px}
  .zone-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
  .zone-title{font-size:12px;font-weight:800;color:var(--primary-text-color,#15262e)}
  .btn{font:inherit;font-size:12px;font-weight:700;padding:6px 10px;border-radius:8px;border:1px solid var(--divider-color,rgba(20,40,50,.2));background:var(--card-background-color,#fff);color:var(--primary-text-color,#15262e);cursor:pointer}
  .add-btn{width:100%;margin-bottom:4px}
  .del-btn{color:var(--error-color,#b3261e);border-color:var(--error-color,#b3261e)}
  .sides{display:flex;gap:12px;flex-wrap:wrap}
  .side-cb{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:var(--secondary-text-color,#51636c);cursor:pointer}
  .tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:2px solid var(--divider-color,rgba(20,40,50,.12));padding-bottom:0;margin-bottom:10px}
  .tab{font:inherit;font-size:12px;font-weight:700;padding:7px 12px;border:none;border-bottom:3px solid transparent;background:transparent;color:var(--secondary-text-color,#51636c);cursor:pointer;border-radius:8px 8px 0 0}
  .tab:hover{background:var(--divider-color,rgba(20,40,50,.06))}
  .tab.on{color:var(--primary-color,#03a9f4);border-bottom-color:var(--primary-color,#03a9f4);background:color-mix(in srgb,var(--primary-color,#03a9f4) 8%,transparent)}
  .tabpanel{display:block}
`;

export class UninusGreenhouseRollupCausalCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
    this._hass = null;
    this._tab = "basic";
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLES}</style><div class="ed" part="editor"></div>`;
    this._ed = root.querySelector(".ed");
  }

  setConfig(config) {
    const next = config && typeof config === "object" ? config : {};
    // HA syncs this editor with the config we just fired via config-changed.
    // Rebuilding the form on that echo would tear down the field the user is
    // typing in (focus is lost after a single character), so skip the re-render
    // when the config hasn't actually changed.
    if (this._ed && this._cfgEq(next, this._config)) {
      this._config = next;
      return;
    }
    this._config = next;
    this._render();
  }

  _cfgEq(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return a === b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => this._cfgEq(a[k], b[k]));
  }
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) {
      this._render();
    } else if (this._ed) {
      // Update existing pickers in place. Do NOT re-render: HA keeps the
      // editor's hass current (many updates per second); re-rendering would
      // destroy and recreate every picker/select each tick, so a dropdown
      // could never stay open long enough to interact with it.
      this._ed.querySelectorAll("ha-entity-picker").forEach((pk) => (pk.hass = hass));
    }
  }
  connectedCallback() {
    // Catch drag-to-place layout events from the preview card and persist them
    // via config-changed — the only channel hui-dialog-edit-card saves (a
    // preview card's own config-changed is not handled by HA). See card.js
    // _commitZones, which dispatches `uninus-rollup-layout`.
    this._onLayout = (e) => {
      const d = (e && e.detail) || {};
      if (Array.isArray(d.zones) && d.zones.length) this._fire({ zones: d.zones });
      if (d.out_px != null || d.out_py != null) this._fire({ out_px: d.out_px, out_py: d.out_py });
    };
    document.addEventListener("uninus-rollup-layout", this._onLayout);
    this._render();
  }

  disconnectedCallback() {
    // Dialog closed — clear the shared editor UI state so the next session starts
    // fresh. (The preview card may have been re-created many times during editing,
    // but this editor element persists, so this fires only on a real close.)
    EDIT_STATE.mode = false;
    EDIT_STATE.locked = false;
    EDIT_STATE.hitPage = false;
    EDIT_STATE.rulesOpen = false;
    EDIT_STATE.selRollup = null;
    if (this._onLayout) {
      document.removeEventListener("uninus-rollup-layout", this._onLayout);
      this._onLayout = null;
    }
  }

  _fire(patch) {
    const config = { ...this._config, ...patch };
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  _picker(label, value, onPick, domains) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    const pk = document.createElement("ha-entity-picker");
    if (domains && domains.length) pk.includeDomains = domains;
    pk.allowCustomEntity = true;
    pk.hass = this._hass;
    pk.value = value || "";
    pk.addEventListener("value-changed", (e) => onPick(e.detail.value));
    wrap.appendChild(lab);
    wrap.appendChild(pk);
    return wrap;
  }

  _text(label, value, onInput, placeholder = "留白＝預設") {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    // Native text input: ha-textfield doesn't reliably show an editable box inside this
    // editor's shadow DOM (HA may not have lazy-loaded the element when the editor renders),
    // so use a native input styled like the native selects — it always renders and works.
    const tf = document.createElement("input");
    tf.type = "text";
    tf.value = value || "";
    tf.placeholder = placeholder;
    tf.style.cssText = "width:100%;box-sizing:border-box;padding:6px;border-radius:8px;border:1px solid var(--divider-color,#ccc);background:var(--card-background-color,#fff);color:var(--primary-text-color,#15262e)";
    tf.addEventListener("input", (e) => onInput(e.target.value));
    wrap.appendChild(lab);
    wrap.appendChild(tf);
    return wrap;
  }

  _select(label, value, options, onPick) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    // Native select for simplicity/reliability inside the editor.
    const native = document.createElement("select");
    native.style.cssText = "width:100%;box-sizing:border-box;padding:6px;border-radius:8px;border:1px solid var(--divider-color,#ccc);background:var(--card-background-color,#fff);color:var(--primary-text-color,#15262e)";
    for (const opt of options) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === value) o.selected = true;
      native.appendChild(o);
    }
    native.addEventListener("change", (e) => onPick(e.target.value));
    wrap.appendChild(lab);
    wrap.appendChild(native);
    return wrap;
  }

  // Native checkbox row (HA frontend toggles do not reliably render inside this
  // shadow DOM — same reason _text/_select use native controls). Defaults on.
  _bool(label, value, onToggle) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = value !== false;
    cb.style.cssText = "width:18px;height:18px;cursor:pointer;justify-self:start;accent-color:var(--primary-color,#0a6ed1)";
    cb.addEventListener("change", (e) => onToggle(e.target.checked));
    wrap.appendChild(lab);
    wrap.appendChild(cb);
    return wrap;
  }

  // Color picker row: native <input type="color"> + a reset-to-theme-default button.
  // current empty/invalid → show defaultHex in the picker (it needs a value), but the
  // config stays "" so the card keeps its theme-adaptive default until changed.
  _colorRow(label, current, defaultHex, onPick) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    const box = document.createElement("div");
    box.style.cssText = "display:flex;gap:6px;align-items:center";
    const inp = document.createElement("input");
    inp.type = "color";
    inp.value = /^#[0-9a-fA-F]{6}$/.test(String(current || "").trim()) ? String(current).trim() : defaultHex;
    inp.style.cssText = "flex:0 0 auto;width:46px;height:30px;padding:1px;border:1px solid var(--divider-color,#ccc);border-radius:6px;background:var(--card-background-color,#fff);cursor:pointer";
    inp.addEventListener("change", (e) => onPick(e.target.value));
    const rst = document.createElement("button");
    rst.type = "button";
    rst.className = "btn";
    rst.textContent = "預設";
    rst.title = "重設為隨主題的預設色";
    rst.addEventListener("click", () => { inp.value = defaultHex; onPick(""); });
    box.appendChild(inp);
    box.appendChild(rst);
    wrap.appendChild(lab);
    wrap.appendChild(box);
    return wrap;
  }

  _section(title) {
    const sec = document.createElement("div");
    sec.className = "sec";
    const h = document.createElement("h3");
    h.textContent = title;
    sec.appendChild(h);
    return sec;
  }

  _render() {
    if (!this._ed) return;
    this._ed.innerHTML = "";
    this._ed.appendChild(this._tabBar());
    const t = this._tab || "basic";
    if (t === "env") this._ed.appendChild(this._secEnv());
    else if (t === "th") this._ed.appendChild(this._secTh());
    else if (t === "rollups") this._ed.appendChild(this._secRollups());
    else if (t === "zones") this._ed.appendChild(this._secZones());
    else if (t === "asw") this._ed.appendChild(this._secAsw());
    else this._ed.appendChild(this._secBasic());
  }

  // Tab bar: the config grew long (basic + env + thresholds + a variable roll-up
  // list + a variable station list), so group it into focused pages instead of one
  // endless scroll. Counts on 捲揚/感測站 show the current list sizes.
  _tabBar() {
    const bar = document.createElement("div");
    bar.className = "tabs";
    const cur = this._tab || "basic";
    const tabs = [
      ["basic", "基本"],
      ["env", "環境"],
      ["th", "門檻"],
      ["rollups", "捲揚 " + this._effRollups().length],
      ["zones", "感測站 " + this._effZones().length],
      ["asw", "自動控制 " + this._effAutoSwitches().length],
    ];
    for (const [id, label] of tabs) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tab" + (cur === id ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", () => {
        this._tab = id;
        this._render();
      });
      bar.appendChild(b);
    }
    return bar;
  }

  _secBasic() {
    const c = this._config;
    const basic = this._section("基本");
    basic.appendChild(this._select("實例層級", c.level || "up", [
      { value: "up", label: "上捲揚卡" },
      { value: "down", label: "下捲揚卡" },
      { value: "both", label: "上下捲揚" },
    ], (v) => { this._fire({ level: v }); this._render(); }));
    basic.appendChild(this._select("指北方向", c.north_dir || "up", [
      { value: "up", label: "上為北" },
      { value: "right", label: "右為北" },
      { value: "down", label: "下為北" },
      { value: "left", label: "左為北" },
    ], (v) => this._fire({ north_dir: v })));
    basic.appendChild(this._select("主題", c.theme || "auto", THEME_OPTIONS, (v) => this._fire({ theme: v })));
    // v0.30.0: font-scale levels for the verdict banner and the 命中紀錄 page
    basic.appendChild(this._select("裁決橫幅文字", c.verdict_font || "m", FONT_LEVEL_OPTIONS, (v) => this._fire({ verdict_font: v })));
    basic.appendChild(this._select("命中紀錄文字", c.hit_font || "m", FONT_LEVEL_OPTIONS, (v) => this._fire({ hit_font: v })));
    basic.appendChild(this._colorRow("全開啟顏色（填充）", c.open_color, "#a5d6a7", (v) => this._fire({ open_color: v })));
    basic.appendChild(this._colorRow("全關閉顏色（底軌）", c.close_color, "#37474f", (v) => this._fire({ close_color: v })));
    const td = textDefaults(c.level);
    basic.appendChild(this._text("卡片標題（留白＝不顯示）", c.title == null ? td.title : c.title, (v) => this._fire({ title: v }), "留白＝不顯示"));
    basic.appendChild(this._text("溫室標題（留白＝不顯示）", c.gh_title == null ? td.gh_title : c.gh_title, (v) => this._fire({ gh_title: v }), "留白＝不顯示"));
    basic.appendChild(this._text("溫室圖例（留白＝不顯示）", c.gh_legend == null ? td.gh_legend : c.gh_legend, (v) => this._fire({ gh_legend: v }), "留白＝不顯示"));
    basic.appendChild(this._select("做動原因顯示方式", this._config.hover_reasons === false ? "box" : "hover", [
      { value: "hover", label: "滑鼠經過浮動顯示" },
      { value: "box", label: "下方說明框（點擊開啟）" },
    ], (v) => this._fire({ hover_reasons: v !== "box" })));
    const hoverHint = document.createElement("div");
    hoverHint.className = "hint";
    hoverHint.textContent = "二擇一：選 hover 時以浮層顯示原因（不顯示下方說明框）；選下方說明框時以點擊開啟（不使用 hover）。";
    basic.appendChild(hoverHint);
    basic.appendChild(this._bool("顯示規則說明", c.show_rules !== false, (v) => this._fire({ show_rules: v })));
    return basic;
  }

  _secEnv() {
    const c = this._config;
    const env = this._section("環境感測器");
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "留空＝使用內建靜安溫室預設實體。";
    env.appendChild(hint);
    for (const [key, label] of ENV_FIELDS) {
      env.appendChild(this._picker(label, c[key], (v) => this._fire({ [key]: v }), ["sensor", "input_boolean"]));
    }
    return env;
  }

  _secTh() {
    const th = this._config.th || {};
    const ths = this._section("門檻（input_number / number）");
    for (const [key, label] of TH_FIELDS) {
      ths.appendChild(this._picker(label, th[key], (v) => this._fire({ th: { ...th, [key]: v } }), ["input_number", "number"]));
    }
    return ths;
  }

  _secRollups() {
    const c = this._config;
    const rolls = this._section("捲揚（可變數量）");
    const rlist = this._effRollups();
    const usingLegacy = !(Array.isArray(c.rollups) && c.rollups.length);
    const rh = document.createElement("div");
    rh.className = "hint";
    rh.textContent = usingLegacy
      ? "目前使用預設 4 面×上/下 8 捲揚；新增或編輯任一欄位後，會轉為可自由增減的捲揚清單。每筆指定面向＋層級，同面同層的捲揚用 ▲▼ 調整順序（＝俯視圖沿邊排列）。"
      : "每筆捲揚指定面向（北/東/南/西）＋層級（上/下）；同面同層的捲揚用 ▲▼ 調整順序（＝俯視圖沿邊排列）。一面可拆成多個捲揚。";
    rolls.appendChild(rh);
    const rAdd = document.createElement("button");
    rAdd.type = "button";
    rAdd.className = "btn add-btn";
    rAdd.textContent = "➕ 新增捲揚";
    rAdd.addEventListener("click", () => this._addRollup());
    rolls.appendChild(rAdd);
    rlist.forEach((r, i) => rolls.appendChild(this._rollupBox(i, r, rlist)));
    return rolls;
  }

  _secZones() {
    const zs = this._section("感測站（溫溼度·光照）");
    const list = this._effZones();
    const zonesArr = Array.isArray(this._config.zones);
    if (!zonesArr) {
      const h = document.createElement("div");
      h.className = "hint";
      h.textContent = "目前使用預設靜安 3 站；新增或編輯任一欄位後，預設站會轉為可編輯的自訂感測站。";
      zs.appendChild(h);
    } else if (this._config.zones.length === 0) {
      const h = document.createElement("div");
      h.className = "hint";
      h.textContent = "尚未設定感測站——卡片不會顯示溫溼度胶囊；點「新增感測站」加入。";
      zs.appendChild(h);
    }
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn add-btn";
    addBtn.textContent = "➕ 新增感測站";
    addBtn.addEventListener("click", () => this._addZone());
    zs.appendChild(addBtn);
    list.forEach((z, i) => {
      const box = document.createElement("div");
      box.className = "zone";
      const head = document.createElement("div");
      head.className = "zone-head";
      const title = document.createElement("span");
      title.className = "zone-title";
      title.textContent = "感測站 " + (i + 1);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn del-btn";
      del.textContent = "🗑 刪除";
      del.addEventListener("click", () => this._removeZone(i));
      head.appendChild(title);
      head.appendChild(del);
      box.appendChild(head);
      box.appendChild(this._text("標籤", z.label, (v) => this._updateZone(i, { label: v })));
      box.appendChild(this._picker("溫度", z.temp, (v) => this._updateZone(i, { temp: v }), ["sensor"]));
      box.appendChild(this._picker("濕度", z.humd, (v) => this._updateZone(i, { humd: v }), ["sensor"]));
      box.appendChild(this._picker("光照度（選填）", z.lux, (v) => this._updateZone(i, { lux: v }), ["sensor"]));
      box.appendChild(this._sideToggles(i, z.sides));
      zs.appendChild(box);
    });
    return zs;
  }

  // Effective station list: the user's config.zones when set, else the built-in
  // 靜安 defaults as editable copies. Never mutates DEFAULT_CONFIG (frozen).
  _effZones() {
    const uz = Array.isArray(this._config.zones) ? this._config.zones.filter((z) => z && typeof z === "object") : [];
    // An explicit `zones` array is the source of truth — even when EMPTY (zero
    // stations). Only fall back to the 靜安 defaults when `zones` is absent.
    if (Array.isArray(this._config.zones)) {
      return uz.map((z) => ({
        key: z.key || "",
        label: z.label || "",
        sides: Array.isArray(z.sides) ? z.sides.filter((s) => SIDES.includes(s)) : [],
        temp: z.temp || "",
        humd: z.humd || "",
        lux: z.lux || "",
        px: z.px == null || !Number.isFinite(Number(z.px)) ? null : Number(z.px),
        py: z.py == null || !Number.isFinite(Number(z.py)) ? null : Number(z.py),
      }));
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

  _addZone() {
    const zones = this._effZones();
    zones.push({ key: "z" + (zones.length + 1), label: "感測站 " + (zones.length + 1), sides: [], temp: "", humd: "", lux: "", px: null, py: null });
    this._fire({ zones });
    this._render();
  }

  _removeZone(i) {
    const zones = this._effZones();
    zones.splice(i, 1);
    this._fire({ zones });
    // Structural change: re-render the panel explicitly. The card updates via
    // config-changed, but HA's setConfig echo is skipped by the _cfgEq guard
    // (this._config is already current), so without this the removed box lingers.
    this._render();
  }

  _toggleSide(i, side) {
    const zones = this._effZones();
    const z = zones[i];
    if (!z) return;
    const s = Array.isArray(z.sides) ? [...z.sides] : [];
    const at = s.indexOf(side);
    if (at >= 0) s.splice(at, 1);
    else s.push(side);
    zones[i] = { ...z, sides: SIDES.filter((x) => s.includes(x)) };
    this._fire({ zones });
    this._render();
  }

  _sideToggles(i, sides) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = "對應側（選填）";
    const boxes = document.createElement("div");
    boxes.className = "sides";
    const cur = Array.isArray(sides) ? sides : [];
    for (const side of SIDES) {
      const item = document.createElement("label");
      item.className = "side-cb";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = cur.includes(side);
      cb.addEventListener("change", () => this._toggleSide(i, side));
      item.appendChild(cb);
      item.appendChild(document.createTextNode(side));
      boxes.appendChild(item);
    }
    wrap.appendChild(lab);
    wrap.appendChild(boxes);
    return wrap;
  }

  _updateZone(i, patch) {
    const zones = this._effZones().map((z, idx) => (idx === i ? { ...z, ...patch } : z));
    this._fire({ zones });
  }

  // ---- roll-up list (variable count; replaces the legacy fixed cover/pos map) ----
  // Effective roll-up list: the user's config.rollups when set, else the legacy
  // 8-key cover/pos map migrated by the shared resolveRollups() (same logic the
  // card uses, so the editor and the card never disagree).
  _effRollups() {
    const list = resolveRollups(this._config);
    // Normalize display order: group by side (SIDES order) + level (up first), then
    // by order, so the array sequence matches the rendered along-edge sequence and
    // ▲▼ always moves against a visible neighbour.
    list.sort((a, b) => {
      const sa = SIDES.indexOf(a.side), sb = SIDES.indexOf(b.side);
      if (sa !== sb) return sa - sb;
      if (a.level !== b.level) return a.level === "up" ? -1 : 1;
      return a.order - b.order;
    });
    return list;
  }
  _fireRollups(list) {
    this._fire({ rollups: list });
  }
  _addRollup() {
    const list = this._effRollups();
    list.push({ key: "r" + Date.now().toString(36), label: "捲揚 " + (list.length + 1), side: "北", level: "up", order: list.length + 1, cover: "", pos: "" });
    this._fireRollups(this._renumberRollups(list));
    this._render();
  }
  _removeRollup(i) {
    const list = this._effRollups();
    list.splice(i, 1);
    this._fireRollups(this._renumberRollups(list));
    this._render();
  }
  _updateRollup(i, patch) {
    const list = this._effRollups().map((r, idx) => (idx === i ? { ...r, ...patch } : r));
    this._fireRollups(list);
  }
  // Structural edit (side/level change): renumber + re-render so the roll-up
  // regroups and its summary/order controls refresh.
  _updateRollupStruct(i, patch) {
    const list = this._effRollups().map((r, idx) => (idx === i ? { ...r, ...patch } : r));
    this._fireRollups(this._renumberRollups(list));
    this._render();
  }
  // Move roll-up i up/down within its own (side, level) group by swapping array
  // slots with the nearest same-group neighbour, then renumbering order so the
  // plan view's along-edge sequence follows the new order.
  _moveRollup(i, dir) {
    const list = this._effRollups();
    const r = list[i];
    if (!r) return;
    let j = i + dir;
    while (j >= 0 && j < list.length && !(list[j].side === r.side && list[j].level === r.level)) j += dir;
    if (j < 0 || j >= list.length) return;
    const a = list[i];
    list[i] = list[j];
    list[j] = a;
    this._fireRollups(this._renumberRollups(list));
    this._render();
  }
  // Reassign `order` = 1..n by array position within each (side, level) group.
  _renumberRollups(list) {
    const seen = {};
    return list.map((r) => {
      const g = r.side + "|" + r.level;
      seen[g] = (seen[g] || 0) + 1;
      return { ...r, order: seen[g] };
    });
  }
  _rollupBox(i, r, list) {
    const box = document.createElement("div");
    box.className = "zone";
    const head = document.createElement("div");
    head.className = "zone-head";
    const title = document.createElement("span");
    title.className = "zone-title";
    title.textContent = r.label || "捲揚";
    title.title = "面向 " + r.side + " · " + (r.level === "up" ? "上捲揚" : "下捲揚");
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn del-btn";
    del.textContent = "🗑 刪除";
    del.addEventListener("click", () => this._removeRollup(i));
    head.appendChild(title);
    head.appendChild(del);
    box.appendChild(head);
    box.appendChild(this._text("標籤", r.label, (v) => this._updateRollup(i, { label: v })));
    box.appendChild(this._select("面向", r.side, SIDES.map((s) => ({ value: s, label: s })), (v) => this._updateRollupStruct(i, { side: v })));
    box.appendChild(this._select("層級", r.level, [
      { value: "up", label: "上捲揚（屋簷）" },
      { value: "down", label: "下捲揚（側牆）" },
    ], (v) => this._updateRollupStruct(i, { level: v })));
    box.appendChild(this._picker("cover", r.cover, (v) => this._updateRollup(i, { cover: v }), ["cover"]));
    box.appendChild(this._picker("位置 sensor（選填）", r.pos, (v) => this._updateRollup(i, { pos: v }), ["input_number"]));
    // order within this (side, level) group: ▲▼ swap with the nearest neighbour
    const grp = list.filter((x) => x.side === r.side && x.level === r.level);
    const posInGrp = grp.findIndex((x) => x.key === r.key) + 1;
    const ord = document.createElement("div");
    ord.className = "row";
    const olab = document.createElement("label");
    olab.textContent = "順序（同面同層 " + posInGrp + "/" + grp.length + "）";
    const octl = document.createElement("div");
    octl.style.cssText = "display:flex;gap:6px";
    const up = document.createElement("button");
    up.type = "button";
    up.className = "btn";
    up.textContent = "▲";
    up.disabled = posInGrp <= 1;
    up.addEventListener("click", () => this._moveRollup(i, -1));
    const dn = document.createElement("button");
    dn.type = "button";
    dn.className = "btn";
    dn.textContent = "▼";
    dn.disabled = posInGrp >= grp.length;
    dn.addEventListener("click", () => this._moveRollup(i, 1));
    octl.appendChild(up);
    octl.appendChild(dn);
    ord.appendChild(olab);
    ord.appendChild(octl);
    box.appendChild(ord);
    return box;
  }

  // ---- v0.27.0: auto-control switch list (rule-engine group switches) ----
  _effAutoSwitches() {
    const raw = Array.isArray(this._config.auto_switches) ? this._config.auto_switches : [];
    return raw
      .filter((x) => x && typeof x === "object")
      .map((x) => ({
        entity: typeof x.entity === "string" ? x.entity : "",
        label: typeof x.label === "string" ? x.label : "",
      }));
  }
  _fireAutoSwitches(list) {
    this._fire({ auto_switches: list });
  }
  _addAutoSwitch() {
    const list = this._effAutoSwitches();
    list.push({ entity: "", label: "" });
    this._fireAutoSwitches(list);
    this._render();
  }
  _removeAutoSwitch(i) {
    const list = this._effAutoSwitches();
    list.splice(i, 1);
    this._fireAutoSwitches(list);
    this._render();
  }
  // Text/picker handlers do NOT re-render (focus discipline — same rule as
  // _updateRollup/_updateZone); structural add/remove re-render explicitly.
  _updateAutoSwitch(i, patch) {
    const list = this._effAutoSwitches().map((x, idx) => (idx === i ? { ...x, ...patch } : x));
    this._fireAutoSwitches(list);
  }
  _secAsw() {
    const sec = this._section("自動控制開關（規則引擎）");
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "設定規則引擎各群組的「自動控制」switch 實體（規則引擎會為每個群組建立一顆，名稱「{群組名} 自動控制」）。頁首會顯示每組一顆的自動／手動膠囊，可直接點擊切換；關閉前需確認，重新開啟不會立即驅動。留空＝不顯示膠囊。";
    sec.appendChild(hint);
    const list = this._effAutoSwitches();
    list.forEach((sw, i) => {
      const box = document.createElement("div");
      box.className = "zone";
      const head = document.createElement("div");
      head.className = "zone-head";
      const title = document.createElement("span");
      title.className = "zone-title";
      title.textContent = (sw.label || "").trim() || (sw.entity || "自動控制 " + (i + 1));
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn del-btn";
      del.textContent = "🗑 刪除";
      del.addEventListener("click", () => this._removeAutoSwitch(i));
      head.appendChild(title);
      head.appendChild(del);
      box.appendChild(head);
      box.appendChild(this._text("標籤（留白＝用實體名稱）", sw.label, (v) => this._updateAutoSwitch(i, { label: v }), "留白＝用實體名稱"));
      box.appendChild(this._picker("自動控制 switch", sw.entity, (v) => this._updateAutoSwitch(i, { entity: v }), ["switch"]));
      sec.appendChild(box);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "btn add-btn";
    add.textContent = "＋ 新增自動控制開關";
    add.addEventListener("click", () => this._addAutoSwitch());
    sec.appendChild(add);
    return sec;
  }
}