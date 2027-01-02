import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cpuUsage } from "node:process";
import { playableFleet } from "./playable-fleet.js";
import { clock } from "../src/clock.js";
import { buy, newGame, step } from "../src/sim.js";
import { decode } from "../src/storage.js";

function movingFleet() {
  const game = newGame(1950);
  game.sites = [];
  game.links = [];
  game.balance = 1_000_000_000;
  game.ledger[0].amount = game.balance;

  // A controlled motion workload with enough corridor capacity for the fleet.
  // This network does not use a generated map and is not a playable save.
  for (let corridor = 0; corridor < 48; corridor++) {
    const mode = corridor < 40 ? "road" : "rail";
    const a = game.sites.length;
    const b = a + 1;
    const z = corridor * 16;
    game.sites.push(
      { type: "city", name: `A${corridor}`, x: -240, z, population: 3400 },
      { type: "city", name: `B${corridor}`, x: 240, z, population: 3400 },
    );
    game.links.push({
      a,
      b,
      mode,
      ...(mode === "rail" ? { double: true } : {}),
    });
  }
  for (let corridor = 0; corridor < 48; corridor++) {
    const a = corridor * 2;
    const b = a + 1;
    const mode = game.links[corridor].mode;
    for (const [site, destination] of [
      [a, b],
      [b, a],
    ]) {
      game.sites[site].waiting = Array(game.sites.length).fill(0);
      game.sites[site].waiting[destination] = 60;
      game.sites[site].stock = 60;
    }
    const count = mode === "road" ? 24 : 5;
    for (let i = 0; i < count; i++) {
      const reverse = mode === "road" && i >= 12;
      const line = buy(game, reverse ? b : a, reverse ? a : b, mode);
      line.distance = mode === "road" ? 50 + (i % 12) * 24 : 50 + i * 70;
      line.wait = 0;
      line.load = 1;
      delete line.arrivedAt;
    }
  }
  assert.equal(game.lines.length, 1000);
  return game;
}

function percentile(samples, ratio) {
  return samples.toSorted((a, b) => a - b)[
    Math.ceil(samples.length * ratio) - 1
  ];
}

const cpuRun = (before) => {
  const { user, system } = cpuUsage(before);
  return (user + system) / 1000;
};

function run(speed, seconds, file) {
  const g = file ? decode(readFileSync(file, "utf8")) : movingFleet();
  const total = g.lines.length;
  const previous = new Float64Array(total);
  const stepTimes = [],
    frameTimes = [],
    moving = [];
  const startTick = g.tick;
  const startTrips = g.lines.reduce((n, vehicle) => n + vehicle.trips, 0);
  let allMoving = 0,
    longest = 0,
    contiguous = 0;
  const advance = clock(() => {
    for (let i = 0; i < total; i++) previous[i] = g.lines[i].distance;
    const start = performance.now();
    step(g);
    stepTimes.push(performance.now() - start);
    let count = 0;
    for (let i = 0; i < total; i++)
      if (Math.abs(g.lines[i].distance - previous[i]) > 1e-8) count++;
    moving.push(count);
    contiguous = count === total ? contiguous + 1 : 0;
    if (contiguous) allMoving++;
    longest = Math.max(longest, contiguous);
  }, 4);
  const cpu = cpuUsage();
  const start = performance.now();
  for (let frame = 0; frame < 60 * seconds; frame++) {
    const frameStart = performance.now();
    advance(1 / 60, speed);
    frameTimes.push(performance.now() - frameStart);
  }
  const wallMs = performance.now() - start;
  const cpuMs = cpuRun(cpu);
  assert.equal(g.tick - startTick, seconds * speed * 10);
  const thousandMovingSteps = moving.filter((n) => n >= 1000).length;
  if (playable)
    assert.equal(
      thousandMovingSteps,
      stepTimes.length,
      "Fewer than 1000 moving vehicles in a playable XL step",
    );
  if (!file)
    assert.ok(
      longest >= 100,
      "Expected 100 consecutive steps with motion of every vehicle",
    );
  return {
    scenario: playable ? "xl-buses" : file ? "xl-save" : "separate-corridors",
    vehicles: total,
    speed,
    seconds,
    ticks: g.tick - startTick,
    stepMeanMs: stepTimes.reduce((sum, t) => sum + t, 0) / stepTimes.length,
    stepP95Ms: percentile(stepTimes, 0.95),
    frameP95Ms: percentile(frameTimes, 0.95),
    wallMs,
    cpuMs,
    thousandMovingSteps,
    movingMin: moving.reduce((a, b) => Math.min(a, b), total),
    movingMedian: percentile(moving, 0.5),
    movingPeak: moving.reduce((a, b) => Math.max(a, b), 0),
    allMovingSteps: allMoving,
    longestAllMoving: longest,
    trips: g.lines.reduce((n, vehicle) => n + vehicle.trips, 0) - startTrips,
  };
}

const [, , time = "120", source] = process.argv;
const seconds = Number(time);
assert.ok(Number.isSafeInteger(seconds) && seconds >= 10);
const playable = source === "--playable";
const file = playable ? playableFleet() : source;
for (const speed of [1, 2, 4, 8])
  console.log(JSON.stringify(run(speed, seconds, file)));
