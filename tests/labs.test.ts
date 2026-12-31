import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEconomyPromptHint,
  consumeEconomyBypassOnce,
  ECONOMY_MODE_PROMPT_HINT,
  isEconomyBypassedOnce,
  parseLabsSettings,
  resolveEconomyEffort,
  resolveEconomySpeed,
  setEconomyBypassOnce,
} from "@/lib/labs";

test("parseLabsSettings defaults all experimental flags off and coerces strictly", () => {
  assert.deepEqual(parseLabsSettings(null), {
    economyMode: false,
    blindRecall: false,
    closedBookReader: false,
  });
  assert.deepEqual(parseLabsSettings({}), {
    economyMode: false,
    blindRecall: false,
    closedBookReader: false,
  });
  assert.deepEqual(parseLabsSettings({ economyMode: "true", blindRecall: 1 }), {
    economyMode: false,
    blindRecall: false,
    closedBookReader: false,
  });
  assert.deepEqual(
    parseLabsSettings({ economyMode: true, blindRecall: true, closedBookReader: true }),
    {
      economyMode: true,
      blindRecall: true,
      closedBookReader: true,
    },
  );
});

test("economy one-shot bypass sets, consumes once, and resets", () => {
  setEconomyBypassOnce(false);
  assert.equal(isEconomyBypassedOnce(), false);
  assert.equal(consumeEconomyBypassOnce(), false);

  setEconomyBypassOnce(true);
  assert.equal(isEconomyBypassedOnce(), true);
  assert.equal(consumeEconomyBypassOnce(), true);
  assert.equal(isEconomyBypassedOnce(), false);
  assert.equal(consumeEconomyBypassOnce(), false);
});

test("resolveEconomyEffort picks minimal or low when available, falling back to low", () => {
  assert.equal(
    resolveEconomyEffort([
      { value: "low", name: "Low" },
      { value: "minimal", name: "Minimal" },
      { value: "high", name: "High" },
    ]),
    "minimal",
  );
  assert.equal(
    resolveEconomyEffort([
      { value: "default", name: "Default" },
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ]),
    "low",
  );
  assert.equal(resolveEconomyEffort([]), "low");
});

test("resolveEconomySpeed avoids fast tier and prefers flex/default/standard", () => {
  assert.equal(
    resolveEconomySpeed(
      [
        { value: "default", name: "Default" },
        { value: "fast", name: "Fast" },
      ],
      "fast",
    ),
    "default",
  );
  assert.equal(
    resolveEconomySpeed(
      [
        { value: "flex", name: "Flex" },
        { value: "default", name: "Default" },
        { value: "fast", name: "Fast" },
      ],
      "fast",
    ),
    "flex",
  );
  assert.equal(resolveEconomySpeed([], "fast"), "default");
  assert.equal(resolveEconomySpeed([], undefined), undefined);
});

test("applyEconomyPromptHint appends once when enabled and preserves base when disabled", () => {
  assert.equal(applyEconomyPromptHint("Be brief.", false), "Be brief.");
  assert.equal(applyEconomyPromptHint(undefined, false), undefined);
  assert.equal(applyEconomyPromptHint(undefined, true), ECONOMY_MODE_PROMPT_HINT);

  const combined = applyEconomyPromptHint("Be brief.", true);
  assert.equal(combined, `Be brief.\n\n${ECONOMY_MODE_PROMPT_HINT}`);
  assert.equal(applyEconomyPromptHint(combined, true), combined);
});
