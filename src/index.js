import { UninusGreenhouseRollupCausalCard } from "./card.js";
import { UninusGreenhouseRollupCausalCardEditor } from "./editor.js";

const CARD_TAG = "uninus-greenhouse-rollup-causal-card";
const EDITOR_TAG = "uninus-greenhouse-rollup-causal-card-editor";
const VERSION = __CARD_VERSION__;

if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, UninusGreenhouseRollupCausalCardEditor);
if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, UninusGreenhouseRollupCausalCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === CARD_TAG)) {
  window.customCards.push({
    // Registry type carries the UNPREFIXED tag: hui-card-picker prepends
    // `custom:` itself — a prefixed entry double-prefixes and the preview
    // element lookup never resolves (perpetual spinner; rule-engine-card
    // v0.3.1, confirmed live on .223 for this card). The YAML write side is
    // unchanged: saved configs still read `type: custom:<tag>` (the picker
    // seeds that prefixed type itself; getStubConfig carries no type key).
    type: CARD_TAG,
    name: "UNiNUS Greenhouse Rollup Causal Card",
    description: "Greenhouse roll-up causal card (V4 unified): top-down plan, wind/rain, zone capsules, gate verdicts. Read-only.",
    preview: true,
    documentationURL: "https://github.com/ivanlee1007/uninus-greenhouse-rollup-causal-card",
  });
}

console.info(
  `%c UNiNUS GREENHOUSE ROLLUP CAUSAL CARD %c v${VERSION} `,
  "color:#10241d;background:#ffd54a;font-weight:800;padding:3px 6px",
  "color:#fff;background:#18382e;padding:3px 6px"
);