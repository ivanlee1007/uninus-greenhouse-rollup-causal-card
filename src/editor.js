// UNiNUS Greenhouse Rollup Causal Card — config editor.
//
// Display-only configuration surface: every field edits the Lovelace card config
// (dispatches `config-changed`); nothing here writes to Home Assistant. Uses the
// native ha-entity-picker / ha-textfield frontend elements.

import { THEME_OPTIONS, SIDES } from "./model.js";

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
  .zones .zone{border-top:1px dashed var(--divider-color,rgba(20,40,50,.12));padding-top:8px;margin-top:8px}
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
    this._render();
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
    const zones = Array.isArray(c.zones) ? c.zones : [];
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

    // --- zones ---
    const zs = this._section("分區溫溼度");
    if (!zones.length) {
      const h = document.createElement("div");
      h.className = "hint";
      h.textContent = "使用預設三分區（z1 北西／z3 東／z4 南）。";
      zs.appendChild(h);
    }
    zones.forEach((z, i) => {
      const box = document.createElement("div");
      box.className = "zone";
      box.appendChild(this._text(`分區 ${i + 1} 標籤`, z.label, (v) => this._updateZone(i, { label: v })));
      box.appendChild(this._picker(`分區 ${i + 1} 溫度`, z.temp, (v) => this._updateZone(i, { temp: v }), ["sensor"]));
      box.appendChild(this._picker(`分區 ${i + 1} 濕度`, z.humd, (v) => this._updateZone(i, { humd: v }), ["sensor"]));
      zs.appendChild(box);
    });
    this._ed.appendChild(zs);
  }

  _updateZone(i, patch) {
    const zones = (Array.isArray(this._config.zones) ? this._config.zones : []).map((z, idx) => (idx === i ? { ...z, ...patch } : z));
    this._fire({ zones });
  }
}