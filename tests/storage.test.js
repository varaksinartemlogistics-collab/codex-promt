import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, build, buy, step } from "../src/sim.js";
import { encode, decode, save, load } from "../src/storage.js";

test("export and import preserve a moving vehicle and deterministic continuation", () => {
  const game = newGame(377);
  build(game, 1, 2, "road");
  buy(game, 1, 2, "road");
  for (let i = 0; i < 30; i++) step(game);
  const exported = encode(game);
  const copy = decode(exported);
  assert.deepEqual(copy, game);
  assert.notEqual(copy.lines[0], game.lines[0]);
  for (let i = 0; i < 100; i++) {
    step(game);
    step(copy);
  }
  assert.deepEqual(game, copy);
  assert.equal(decode(exported).tick, 30);
});

test("reject truncated, foreign and silently modified JSON", () => {
  const data = encode(newGame());
  assert.throws(() => decode(data.slice(0, -1)), /прочитать/);
  assert.throws(() => decode("null"), /формат/);
  const parsed = JSON.parse(data);
  parsed.game.tick++;
  assert.throws(() => decode(JSON.stringify(parsed)), /целостность/);
  assert.throws(
    () => decode(JSON.stringify({ ...parsed, format: "future" })),
    /формат/,
  );
});

test("refuse invalid saves before opening browser storage", async () => {
  const game = newGame();
  game.balance++;
  assert.throws(() => encode(game));
  await assert.rejects(save("1", game));
  await assert.rejects(save("1.bak", newGame()), /недоступен/);
  await assert.rejects(load("unknown"), /слот/);
});
