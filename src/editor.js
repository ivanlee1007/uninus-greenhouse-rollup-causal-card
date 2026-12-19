// UNiNUS Greenhouse Rollup Causal Card — config editor.
//
// Display-only configuration surface: every field edits the Lovelace card config
// (dispatches `config-changed`); nothing here writes to Home Assistant. Uses the
// native ha-entity-picker / ha-textfield frontend elements.

import { THEME_OPTIONS, SIDES, DEFAULT_CONFIG, EDIT_STATE } from "./model.js";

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
`;

export class UninusGreenhouseRollupCausalCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
    this._hass = null;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLES}</style><div class="ed" part="editor"></div>`;
    this._ed = root.querySelector(".ed");
  }

  setConfig(config) {
    this._config = config && typeof config === "object" ? config : {};
    this._render();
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
      const zones = e.detail && e.detail.zones;
      if (Array.isArray(zones) && zones.length) this._fire({ zones });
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
    EDIT_STATE.feedOpen = false;
    EDIT_STATE.rulesOpen = false;
    EDIT_STATE.selSide = null;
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

  _text(label, value, onInput) {
    const wrap = document.createElement("div");
    wrap.className = "row";
    const lab = document.createElement("label");
    lab.textContent = label;
    const tf = document.createElement("ha-textfield");
    tf.value = value || "";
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
    native.style.cssText = "width:100%;padding:6px;border-radius:8px;border:1px solid var(--divider-color,#ccc);background:var(--card-background-color,#fff);color:var(--primary-text-color,#15262e)";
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
    const c = this._config;
    const cover = c.cover || {};
    const th = c.th || {};
    this._ed.innerHTML = "";

    // --- basic ---
    const basic = this._section("基本");
    basic.appendChild(this._select("實例層級", c.level || "up", [
      { value: "up", label: "上捲揚卡" },
      { value: "down", label: "下捲揚卡" },
    ], (v) => this._fire({ level: v })));
    basic.appendChild(this._select("主題", c.theme || "auto", THEME_OPTIONS, (v) => this._fire({ theme: v })));
    basic.appendChild(this._text("標題（留白＝預設）", c.title || "", (v) => this._fire({ title: v })));
    this._ed.appendChild(basic);

    // --- environment ---
    const env = this._section("環境感測器");
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "留空＝使用內建靜安溫室預設實體。";
    env.appendChild(hint);
    for (const [key, label] of ENV_FIELDS) {
      env.appendChild(this._picker(label, c[key], (v) => this._fire({ [key]: v }), ["sensor", "input_boolean"]));
    }
    this._ed.appendChild(env);

    // --- thresholds ---
    const ths = this._section("門檻（input_number）");
    for (const [key, label] of TH_FIELDS) {
      ths.appendChild(this._picker(label, th[key], (v) => this._fire({ th: { ...th, [key]: v } }), ["input_number"]));
    }
    this._ed.appendChild(ths);

    // --- covers ---
    const covers = this._section("捲揚 cover（8）");
    for (const level of ["up", "down"]) {
      const lv = document.createElement("div");
      lv.className = "hint";
      lv.textContent = level === "up" ? "上捲揚（屋簷）" : "下捲揚（側牆）";
      covers.appendChild(lv);
      for (const [k, sideZh] of COVER_SIDES) {
        covers.appendChild(this._picker(sideZh + (level === "up" ? "上" : "下"), cover[`${level}_${k}`], (v) => this._fire({ cover: { ...cover, [`${level}_${k}`]: v } }), ["cover"]));
      }
    }
    this._ed.appendChild(covers);

    // --- sensor stations (variable count; temp/humd/lux + optional sides) ---
    const zs = this._section("感測站（溫溼度·光照）");
    const list = this._effZones();
    const usingDefaults = !(Array.isArray(c.zones) && c.zones.length);
    if (usingDefaults) {
      const h = document.createElement("div");
      h.className = "hint";
      h.textContent = "目前使用預設靜安 3 站；新增或編輯任一欄位後，預設站會轉為可編輯的自訂感測站。";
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
    this._ed.appendChild(zs);
  }

  // Effective station list: the user's config.zones when set, else the built-in
  // 靜安 defaults as editable copies. Never mutates DEFAULT_CONFIG (frozen).
  _effZones() {
    const uz = Array.isArray(this._config.zones) ? this._config.zones.filter((z) => z && typeof z === "object") : [];
    if (uz.length) {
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
  }

  _removeZone(i) {
    const zones = this._effZones();
    zones.splice(i, 1);
    this._fire({ zones });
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
}