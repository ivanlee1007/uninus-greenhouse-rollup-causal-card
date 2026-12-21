import { UninusGreenhouseRollupCausalCard } from "./card.js";
import { UninusGreenhouseRollupCausalRulesCard } from "./rules-card.js";
import { UninusGreenhouseRollupCausalCardEditor } from "./editor.js";

const CARD_TAG = "uninus-greenhouse-rollup-causal-card";
const EDITOR_TAG = "uninus-greenhouse-rollup-causal-card-editor";
const RULES_TAG = "uninus-greenhouse-rollup-causal-rules-card";
const VERSION = __CARD_VERSION__;

if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, UninusGreenhouseRollupCausalCardEditor);
if (!customElements.get(RULES_TAG)) customElements.define(RULES_TAG, UninusGreenhouseRollupCausalRulesCard);
if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, UninusGreenhouseRollupCausalCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "custom:" + CARD_TAG)) {
  window.customCards.push({
    // Registry type carries the custom: prefix — the card picker inserts it
    // verbatim, and Lovelace validation rejects un-prefixed unknown types.
    type: "custom:" + CARD_TAG,
    name: "UNiNUS Greenhouse Rollup Causal Card",
    description: "Greenhouse roll-up causal card (V4 unified): top-down plan, wind/rain, zone capsules, gate verdicts. Read-only.",
    preview: true,
    documentationURL: "https://github.com/ivanlee1007/uninus-greenhouse-rollup-causal-card",
  });
}

window.customCards.push({
  type: "custom:" + RULES_TAG,
  name: "UNiNUS Greenhouse Rollup Causal Rules Editor",
  description: "Firewall-style rules editor: thresholds + ordered rule chain + D5 actuation switch (management card).",
  preview: false,
  documentationURL: "https://github.com/ivanlee1007/uninus-greenhouse-rollup-causal-card",
});

console.info(
  `%c UNiNUS GREENHOUSE ROLLUP CAUSAL CARD %c v${VERSION} `,
  "color:#10241d;background:#ffd54a;font-weight:800;padding:3px 6px",
  "color:#fff;background:#18382e;padding:3px 6px"
);