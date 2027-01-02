import assert from "node:assert/strict";
import test from "node:test";
import { Matrix4, Scene } from "three";
import { industryComplex, noteProduction } from "../src/industry-complex.js";
import { createSites } from "../src/sites.js";
import { newGame } from "../src/sim.js";

test("the steelworks has more production bays, and smoke and stock follow live state", () => {
  const game = newGame(1950, { size: "xl", scenario: "industrial" });
  const site = game.sites.find(({ type }) => type === "steelworks");
  assert.ok(
    industryComplex("steelworks").footprint >
      industryComplex("machine-works").footprint,
  );
  const scene = new Scene();
  const group = createSites(
    scene,
    game.sites,
    game.seed,
    game.links,
    new Map(),
    game.size,
  );
  const smoke = group.getObjectByName("industrial-smoke");
  const stock = group.getObjectByName("industrial-warehouse-stock");
  const update = group.userData.updateIndustry;
  assert.ok(stock.count > 0);
  update(70, 0, "high", true);
  assert.equal(smoke.count, 0);
  noteProduction(site, 1);
  update(140, 1, "medium", true);
  assert.equal(smoke.count, 3);
  update(210, 2, "high", true);
  assert.equal(smoke.count, 5);
  update(280, 2, "low", true);
  assert.equal(smoke.count, 0);
  site.stock = 120;
  update(350, 2, "low", true);
  const matrix = new Matrix4();
  const heights = [];
  for (let i = 0; i < stock.count; i++) {
    stock.getMatrixAt(i, matrix);
    heights.push(matrix.elements[5]);
  }
  assert.equal(heights.filter((height) => height > 0.8).length, 2);
  update(420, 40, "high", true);
  assert.equal(smoke.count, 0);
});
