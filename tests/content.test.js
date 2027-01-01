import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateContent } from "../src/content.js";
import { newGame } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

function definitions() {
  const sources = {
    assets: "assets/procedural",
    buildings: "buildings/catalog",
    cargo: "cargo/catalog",
    city: "cities/default",
    eras: "eras/catalog",
    infrastructure: "infrastructure/facilities",
    industries: "industries/catalog",
    map: "maps/genesis",
    recipes: "production-chains/recipes",
    vehicles: "vehicles/catalog",
  };
  return Object.fromEntries(
    Object.entries(sources).map(([key, path]) => [
      key,
      JSON.parse(
        readFileSync(new URL("../data/" + path + ".json", import.meta.url)),
      ),
    ]),
  );
}

test("content definitions reject duplicate IDs, missing assets and unresolved links", () => {
  const valid = definitions();
  assert.equal(validateContent(valid).map.id, "genesis");
  for (const [field, damage] of [
    ["cargo", (value) => value.cargo.push(value.cargo[0])],
    ["buildings/factory", (value) => value.assets.splice(2, 1)],
    ["recipes/brick", (value) => (value.recipes[1].inputs.missing = 1)],
    [
      "vehicles/truck",
      (value) => (value.vehicles[0].availableFrom = "missing"),
    ],
    ["maps/genesis/links", (value) => (value.map.links[0].a = "missing-town")],
  ]) {
    const corrupted = structuredClone(valid);
    damage(corrupted);
    assert.throws(() => validateContent(corrupted), new RegExp(field));
  }
});

test("data-driven town and industry placement preserves legacy seed and save indices", () => {
  const legacy = decode(
    readFileSync(
      new URL("./fixtures/legacy-save.json", import.meta.url),
      "utf8",
    ),
  );
  const game = newGame(legacy.seed);
  const position = ({ x, z, type, name }) => ({ x, z, type, name });
  assert.deepEqual(legacy.sites.map(position), game.sites.map(position));
  assert.deepEqual(decode(encode(legacy)), legacy);
});
