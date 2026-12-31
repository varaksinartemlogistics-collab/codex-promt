import test from "node:test";
import assert from "node:assert/strict";
import {
  graphicsSettings,
  initialQuality,
  loadQuality,
  qualities,
  qualityNames,
  qualityNotes,
  saveQuality,
  storageKey,
} from "../src/graphics.js";

test("profiles set the resolution scale and shadows", () => {
  assert.deepEqual(qualities, ["low", "medium", "high"]);
  assert.deepEqual(graphicsSettings("low", 2), {
    pixelRatio: 0.7,
    shadows: false,
  });
  assert.deepEqual(graphicsSettings("medium", 2), {
    pixelRatio: 1,
    shadows: true,
  });
  assert.deepEqual(graphicsSettings("high", 2), {
    pixelRatio: 1.5,
    shadows: true,
  });
  // A screen at 1× never gets upscaled by the high profile.
  assert.equal(graphicsSettings("high", 1).pixelRatio, 1);
  assert.equal(graphicsSettings("high", 1.25).pixelRatio, 1.25);
  // Strange device values fall back to 1.
  assert.equal(graphicsSettings("high", 0).pixelRatio, 1);
  assert.equal(graphicsSettings("high", NaN).pixelRatio, 1);
  for (const quality of qualities) {
    assert.ok(qualityNames[quality], quality);
    assert.ok(qualityNotes[quality], quality);
  }
});

test("a saved profile wins over ?low; a fresh profile follows the address", () => {
  assert.equal(initialQuality("", null), "high");
  assert.equal(initialQuality("?low", null), "low");
  assert.equal(initialQuality("?seed=1&low", null), "low");
  assert.equal(initialQuality("?low", "medium"), "medium");
  assert.equal(initialQuality("", "low"), "low");
  assert.equal(initialQuality("?low", "high"), "high");
  // A damaged stored value is ignored.
  for (const bad of ["", "ultra", "HIGH", 42, {}])
    assert.equal(initialQuality("?low", bad), "low");
});

test("the choice is stored under its own key and survives blocked storage", () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  assert.equal(loadQuality(storage), null);
  saveQuality("medium", storage);
  assert.equal(store.get(storageKey), "medium");
  assert.equal(loadQuality(storage), "medium");
  assert.equal(initialQuality("?low", loadQuality(storage)), "medium");
  // Not a profile: nothing is written.
  saveQuality("ultra", storage);
  assert.equal(store.get(storageKey), "medium");
  // Storage that throws leaves the game playable: no stored choice.
  const blocked = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.equal(loadQuality(blocked), null);
  assert.doesNotThrow(() => saveQuality("high", blocked));
  assert.equal(loadQuality(undefined), null);
  assert.doesNotThrow(() => saveQuality("high", undefined));
});
