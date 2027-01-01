import { mkdirSync, writeFileSync } from "node:fs";
import { cpuUsage, memoryUsage } from "node:process";
import { pathToFileURL } from "node:url";
import { Scene } from "three";
import { mapSize } from "../src/maps.js";
import { createWorld } from "../src/world.js";
import { addJunction } from "../src/junctions.js";
import { addVehicle, build, buy, newGame, route, step } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

function optional(action) {
  try {
    return action();
  } catch {
    // Infrastructure that violates construction rules is skipped.
    return undefined;
  }
}

export function scenario(seed, vehicles, size) {
  const started = performance.now();
  const game = newGame(seed, { size });
  const { scale } = mapSize(size);
  const grant = 1_000_000_000;
  game.balance += grant;
  game.ledger.push({ tick: 0, label: "Тестовый взнос", amount: grant });
  const bases = game.sites.map((_, i) => i);
  for (const [mode, side] of [
    ["road", -1],
    ["rail", 1],
  ]) {
    for (let z = -36 * scale; z <= 36 * scale; z += 12)
      for (let x = -54 * scale; x <= 54 * scale; x += 12) {
        if (x * side < 6) continue;
        const id = optional(() => addJunction(game, mode, { x, z }));
        if (id === undefined) continue;
        const nearby = game.sites
          .map((site, i) => [i, Math.hypot(site.x - x, site.z - z)])
          .filter(([i, d]) => i !== id && d <= 21)
          .sort((a, b) => a[1] - b[1]);
        for (const [i] of nearby) optional(() => build(game, id, i, mode, 0));
      }
  }
  for (const mode of ["road", "rail"])
    for (const a of bases)
      for (const b of bases) {
        if (a === b) continue;
        const from = game.sites[a],
          to = game.sites[b];
        if (scale > 1 && Math.hypot(from.x - to.x, from.z - to.z) > 48)
          continue;
        optional(() => build(game, a, b, mode, 0));
      }
  const routes = [];
  for (const mode of ["road", "rail"])
    for (const a of bases)
      for (const b of bases) {
        if (a === b || routes.length === vehicles) continue;
        const service = optional(() => buy(game, a, b, mode));
        if (service) routes.push(service);
      }
  if (vehicles && !routes.length) throw Error("No benchmark routes were built");
  while (game.lines.length < vehicles)
    addVehicle(game, routes[game.lines.length % routes.length].id);
  return {
    game,
    setupMs: performance.now() - started,
    services: routes.length,
  };
}

const rounded = (n) => Math.round(n * 1000) / 1000;
const mib = (bytes) => rounded(bytes / 1048576);

function measure(action) {
  const start = performance.now();
  const value = action();
  return { value, ms: rounded(performance.now() - start) };
}

function stats(samples) {
  samples.sort((a, b) => a - b);
  return {
    mean: rounded(samples.reduce((a, b) => a + b, 0) / samples.length),
    p95: rounded(samples[Math.ceil(samples.length * 0.95) - 1]),
    max: rounded(samples.at(-1)),
  };
}

function run(seed, vehicles, steps, size) {
  const { game, setupMs, services } = scenario(seed, vehicles, size);
  const routes = [];
  for (let i = 0; i < 500; i++) {
    const line = game.lines[i % vehicles];
    routes.push(measure(() => route(game, line.a, line.b, line.mode)).ms);
  }
  for (let i = 0; i < 100; i++) step(game);
  global.gc?.();
  const memoryBefore = memoryUsage();
  const samples = [];
  const cpu = cpuUsage();
  const moved = new Set();
  for (let i = 0; i < steps; i++) {
    samples.push(measure(() => step(game)).ms);
    for (const line of game.lines) if (!line.wait) moved.add(line.id);
  }
  const used = cpuUsage(cpu);
  global.gc?.();
  const memoryAfter = memoryUsage();
  const save = measure(() => encode(game));
  const load = measure(() => decode(save.value));
  if (
    load.value.lines.length !== vehicles ||
    load.value.balance !== game.balance
  )
    throw Error("Save round-trip changed the measured game");
  mkdirSync("artifacts", { recursive: true });
  writeFileSync(
    `artifacts/benchmark-${seed}-${vehicles}${size === "classic" ? "" : `-${size}`}.json`,
    save.value,
  );
  const trips = (passenger) =>
    game.lines
      .filter((l) => l.passenger === passenger)
      .reduce((n, l) => n + l.trips, 0);
  return {
    seed,
    size,
    vehicles,
    steps,
    sites: game.sites.length,
    links: game.links.length,
    services,
    moved: moved.size,
    freightTrips: trips(false),
    passengerTrips: trips(true),
    setupMs: rounded(setupMs),
    routeMs: stats(routes),
    stepMs: stats(samples),
    cpuMs: rounded((used.user + used.system) / 1000),
    heapBeforeMiB: mib(memoryBefore.heapUsed),
    heapAfterMiB: mib(memoryAfter.heapUsed),
    rssMiB: mib(memoryAfter.rss),
    saveMs: save.ms,
    loadMs: load.ms,
    saveBytes: Buffer.byteLength(save.value),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [seed = 1950, steps = 600, ...tiers] = process.argv
    .slice(2)
    .map(Number);
  const loads = tiers.length ? tiers : [100, 250, 500, 1000];
  if (
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(steps) ||
    steps < 1 ||
    loads.some((n) => !Number.isSafeInteger(n) || n < 1)
  )
    throw Error(
      "Usage: node --expose-gc scripts/world-benchmark.js [seed] [steps] [vehicle counts...]",
    );
  const size = process.env.MAP_SIZE ?? "classic";
  const initial = measure(() => newGame(seed, { size }));
  const terrain = measure(() =>
    createWorld(new Scene(), seed, initial.value.sites, size),
  );
  console.log(
    JSON.stringify({
      seed,
      size,
      worldStateMs: initial.ms,
      terrainCpuMs: terrain.ms,
    }),
  );
  for (const vehicles of loads)
    console.log(JSON.stringify(run(seed, vehicles, steps, size)));
}
