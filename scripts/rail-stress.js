// Stress run for crowded railways: random networks with sidings, extra
// platforms, platform assignments, depots, long trains, timetables and loading
// limits that change while the trains run. Reports every passenger train that
// made no trip in the final window, and the longest wait for track.
//
//   node scripts/rail-stress.js [from] [to] [ticks] [window]
//
// Exit code 1 when some network has a stalled train. Not part of npm test:
// 200 networks take a few minutes in Node.
import { addJunction } from "../src/junctions.js";
import { recall, release } from "../src/depots.js";
import {
  addPlatform,
  build,
  buildDepot,
  buy,
  extendPlatforms,
  newGame,
  orderWagons,
  setLoadingLimit,
  setPlatform,
  setPriority,
  setSchedule,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";

const towns = [0, 3, 6];

function generator(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
}

// Most random placements are refused by the usual rules.
const attempt = (action) => {
  try {
    action();
  } catch {
    // ignored on purpose
  }
};

export function network(trial, trains = 24) {
  const random = generator(trial * 7919 + 13);
  const g = newGame(1950);
  g.balance = 1_000_000_000;
  g.ledger.push({
    tick: 0,
    label: "Тестовый взнос",
    amount: g.balance - g.ledger[0].amount,
  });
  const nodes = [];
  for (let i = 0; i < 60 && nodes.length < 10; i++)
    attempt(() =>
      nodes.push(
        addJunction(g, "rail", { x: random(110) - 55, z: random(70) - 35 }),
      ),
    );
  const points = [0, 3, 6, 1, 2, 4, 5, 7, 8, ...nodes];
  for (let i = 0; i < 120; i++) {
    const a = points[random(points.length)];
    const b = random(3)
      ? nodes[random(nodes.length)]
      : points[random(points.length)];
    if (a === b) continue;
    const dx = g.sites[a].x - g.sites[b].x,
      dz = g.sites[a].z - g.sites[b].z;
    if (Math.hypot(dx, dz) <= 30) attempt(() => build(g, a, b, "rail", 0));
  }
  for (const node of nodes) attempt(() => upgradeSiding(g, node));
  for (const t of towns)
    for (let k = random(4); k--;) attempt(() => addPlatform(g, t));
  for (let i = 0, count = 0; i < 40 && count < trains; i++) {
    const a = towns[random(3)],
      b = towns[random(3)];
    if (a === b) continue;
    attempt(() => {
      const line = buy(g, a, b, "rail");
      count++;
      if (random(2)) attempt(() => setPlatform(g, line.id, a, 1 + random(4)));
      for (let t = random(20); t--;) step(g);
    });
  }
  return g;
}

// Keep the towns full, so that a train standing still can only be blocked.
function crowd(g) {
  for (const i of towns) {
    const site = g.sites[i];
    for (const j of towns) if (i !== j) site.waiting[j] = 60;
    site.stock = 120;
  }
}

export function trial(
  number,
  ticks = 30000,
  window = 12000,
  priorities = true,
) {
  const g = network(number);
  if (!g.lines.length) return;
  const random = generator(number * 31 + 7);
  for (const t of towns) {
    if (random(2)) attempt(() => buildDepot(g, t));
    if (random(2)) attempt(() => extendPlatforms(g, t));
  }
  for (const line of g.lines)
    if (!random(3)) attempt(() => orderWagons(g, line.id, 3 + random(3)));
  const change = () => {
    const line = g.lines[random(g.lines.length)];
    const ends = [line.a, line.b];
    const choice = random(priorities ? 7 : 6);
    if (choice === 0)
      attempt(() => setPlatform(g, line.id, ends[random(2)], random(5)));
    if (choice === 1)
      attempt(() =>
        setSchedule(g, line.id, [0, "even", 25, 50, 100, 200][random(6)]),
      );
    if (choice === 2)
      attempt(() => setLoadingLimit(g, line.id, [0, 25, 50, 100][random(4)]));
    if (choice === 3)
      attempt(() => (random(2) ? recall(g, line.id) : release(g, line.id)));
    if (choice === 6)
      attempt(() => setPriority(g, line.id, [1, 2, 3][random(3)]));
  };
  for (let t = 0; t < ticks; t++) {
    crowd(g);
    if (t < ticks - window && t % 400 === 0) change();
    if (t === ticks - window)
      for (const line of g.lines)
        if (line.depot === "parked" || line.depot === "recall")
          attempt(() => release(g, line.id));
    step(g);
  }
  validate(g);
  const before = new Map(g.lines.map((line) => [line.id, line.trips]));
  const queued = new Map();
  let longest = 0;
  for (let t = 0; t < window; t++) {
    crowd(g);
    step(g);
    for (const line of g.lines) {
      const n = line.queuedAt == null ? 0 : (queued.get(line) ?? 0) + 1;
      queued.set(line, n);
      longest = Math.max(longest, n);
    }
  }
  validate(g);
  const stalled = g.lines
    .filter((line) => line.passenger && line.trips === before.get(line.id))
    .map((line) => line.id);
  const trips = g.lines.reduce((n, line) => n + line.trips, 0);
  return { stalled, longest, trips };
}

import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from = 0, to = 50, ticks = 30000, window = 12000] = process.argv
    .slice(2)
    .map(Number);
  const bad = [];
  let longest = 0,
    trips = 0,
    count = 0;
  for (let n = from; n < to; n++) {
    const result = trial(n, ticks, window);
    if (!result) continue;
    count++;
    trips += result.trips;
    longest = Math.max(longest, result.longest);
    if (result.stalled.length) bad.push({ trial: n, trains: result.stalled });
  }
  console.log(
    JSON.stringify({ from, to, networks: count, trips, longest, stalled: bad }),
  );
  process.exitCode = bad.length ? 1 : 0;
}
