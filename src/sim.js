import { market, orderValue, validOrder, validSupplies } from "./market.js";
import {
  validWarehouseLevel,
  warehouseLimit,
  warehouseUpgradeCost,
} from "./warehouses.js";
import {
  originIndex,
  terminalDelay,
  terminalUpgradeCost,
} from "./terminals.js";
import {
  assignPlatform,
  leavePlatform,
  maxPlatforms,
  platformCost,
  platforms,
  takePlatform,
  validPlatforms,
} from "./platforms.js";
import { depotCost, shunt, validDepots } from "./depots.js";
import {
  applyOrder,
  baseWagons,
  extensionCost,
  fitsLong,
  maxWagons,
  orderedWagons,
  validConsists,
  wagonCost,
  wagonLoad,
  wagonResale,
  wagons,
} from "./consist.js";
import {
  defaultGreen,
  isJunction,
  isSiding,
  sidingConflict,
  sidingCost,
  sidingProblem,
  signalGreens,
  validJunction,
  validSiding,
} from "./junctions.js";
import {
  doubleProblem,
  doubleTrackCost,
  secondTrackConflict,
  singleProblem,
  validDouble,
} from "./double-track.js";
import {
  liftConflict,
  passSidings,
  requestTrack,
  railStep,
  sidingWait,
} from "./blocks.js";
import {
  batchOnLine,
  createBatch,
  deliverBatch,
  destinationOf,
  isFeeder,
  isOnward,
  loadFromYard,
  openCargo,
  originOf,
  readyUnits,
  storeBatch,
  transferInbound,
  validCargo,
  yardCapacity,
  yardUsed,
} from "./cargo.js";
import { blocked, crossingCheck } from "./crossings.js";
import { roadSignalCheck, roadSignals, signalBlocked } from "./road-signals.js";
import { holdRoad, roadTraffic } from "./headway.js";
import {
  dwell,
  held,
  intervals,
  recordDeparture,
  sameRoute,
  validSchedule,
  titleLimit,
} from "./schedule.js";
import { construction } from "./planning.js";
import {
  junctionLimit,
  mapSize,
  regionalLinks,
  regionalSites,
} from "./maps.js";
import { paidReach } from "./tranship.js";
import { normalPriority, priorities } from "./priority.js";
import {
  alignment,
  segment,
  routeLength,
  length as distance,
} from "./alignment.js";
import { splice, validShape } from "./splice.js";
import { compact, archivedBalance, financedBalance } from "./finance.js";
import {
  instalment,
  interestOn,
  loanAmounts,
  loanPeriod,
  loanTerms,
  payoff,
  validLoan,
} from "./loans.js";
import {
  cargo,
  cargoFor,
  city,
  demand,
  freightName,
  industries,
  map,
  mapFor,
  lineVehicle,
  recipes,
  vehicleAvailable,
  vehicleFor,
} from "./content.js";
import { calendarYear } from "./clock.js";
import {
  deliverInput,
  inputLimit,
  passengerLimit,
  produce,
  recipeInputs,
  storedInput,
  validInput,
} from "./production.js";

const { capital } = map;
const factoryRate = 95; // Legacy shipments already in transit without a batch.
export const loadingLimits = [0, 25, 50, 100];
// Passenger services and vehicles added to an existing line use the line's rule.
export const defaultLoadingLimit = 100;
export { recipes };

function requireState(ok, message = "Повреждённое сохранение") {
  if (!ok) throw new Error(message);
}

function mapEntries(size, selected) {
  return [
    ...map.sites,
    ...regionalSites(size),
    ...selected.sites.slice(map.sites.length),
  ];
}

export function sitesFor(seed, size, scenario) {
  requireState(Number.isSafeInteger(seed), "Неверное зерно карты");
  const selected = mapFor(scenario);
  requireState(selected, "Неизвестный сценарий карты");
  let state = seed;
  function jitter() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state % 3) - 1;
  }
  const entries = mapEntries(size, selected);
  const cities = entries.filter(({ type }) => type === "city").length;
  const initialWaiting = Math.min(city.initialWaiting, passengerLimit(entries));
  return entries.map(({ type, x, z, name, population }, i) => ({
    type,
    x: x + jitter(),
    z: z + jitter(),
    name,
    population,
    delivered: 0,
    stock: population
      ? initialWaiting * (cities - 1)
      : industries[type].initialStock,
    input: 0,
    waiting: entries.map(({ type }, j) =>
      population && i !== j && type === "city" ? initialWaiting : 0,
    ),
  }));
}

export function newGame(seed = 1, { size, scenario } = {}) {
  const { scale } = mapSize(size);
  const sites = sitesFor(seed, size, scenario);
  const selected = mapFor(scenario);
  const indices = new Map(
    mapEntries(size, selected).map(({ id }, index) => [id, index]),
  );
  const game = {
    version: 1,
    seed,
    ...(scenario === undefined ? {} : { scenario }),
    tick: 0,
    balance: capital,
    nextId: 1,
    sites,
    links: selected.links.map(({ a, b, mode }) => ({
      a: indices.get(a),
      b: indices.get(b),
      mode,
    })),
    lines: [],
    ledger: [{ tick: 0, label: "Стартовый капитал", amount: capital }],
  };
  if (scale > 1) {
    game.size = size;
    for (const { a: from, b: to } of regionalLinks(size)) {
      const a = indices.get(from),
        b = indices.get(to);
      try {
        game.links.push(construction(game, a, b, "road").link);
      } catch {
        // Terrain jitter can close an optional regional connection.
      }
    }
  }
  return game;
}

function book(game, label, amount, line) {
  game.balance += amount;
  game.ledger.push({ tick: game.tick, label, amount });
  compact(game);
  if (line) line.profit += amount;
}

export function takeLoan(game, amount, term) {
  requireState(
    loanAmounts.includes(amount) && loanTerms.includes(term),
    "Такого кредита нет",
  );
  requireState(!game.loan, "Сначала погасите действующий кредит");
  game.loan = { amount, term, principal: amount, due: game.tick + loanPeriod };
  book(game, "Кредит", amount);
}

export function repayLoan(game) {
  requireState(game.loan, "Действующего кредита нет");
  const { principal, interest, total } = payoff(game);
  requireState(game.balance >= total, "Недостаточно средств");
  if (interest) book(game, "Проценты по кредиту", -interest);
  book(game, "Погашение кредита", -principal);
  delete game.loan;
}

// The bank charges on schedule even when this takes the balance below zero,
// the same way as trip costs. Purchases stay blocked until money returns.
function serviceLoan(game) {
  const { loan } = game;
  if (!loan || game.tick < loan.due) return;
  const part = instalment(loan);
  book(game, "Проценты по кредиту", -interestOn(loan.principal));
  book(game, "Погашение кредита", -part);
  loan.principal -= part;
  loan.due += loanPeriod;
  if (!loan.principal) delete game.loan;
}

export function upgradeTerminal(game, index) {
  const site = game.sites[index];
  requireState(site && !isJunction(site), "Терминал не найден");
  requireState(!site.terminalLevel, "Терминал уже улучшен");
  requireState(
    game.links.some(({ a, b }) => a === index || b === index),
    "Сначала проложите подъездной участок",
  );
  requireState(game.balance >= terminalUpgradeCost, "Недостаточно средств");
  site.terminalLevel = 1;
  book(game, "Модернизация терминала", -terminalUpgradeCost);
}

export function addPlatform(game, index) {
  const site = game.sites[index];
  requireState(site && !isJunction(site), "Станция не найдена");
  requireState(
    game.links.some(
      ({ a, b, mode }) => mode === "rail" && (a === index || b === index),
    ),
    "Сначала проложите железную дорогу",
  );
  requireState(platforms(site) < maxPlatforms, "Больше платформ не помещается");
  requireState(game.balance >= platformCost, "Недостаточно средств");
  site.platforms = platforms(site) + 1;
  book(game, "Строительство платформы", -platformCost);
}

export function buildDepot(game, index) {
  const site = game.sites[index];
  requireState(site && !isJunction(site), "Станция не найдена");
  requireState(
    game.links.some(
      ({ a, b, mode }) => mode === "rail" && (a === index || b === index),
    ),
    "Сначала проложите железную дорогу",
  );
  requireState(!site.depot, "Депо уже построено");
  requireState(game.balance >= depotCost, "Недостаточно средств");
  site.depot = true;
  book(game, "Строительство депо", -depotCost);
}

export function extendPlatforms(game, index) {
  const site = game.sites[index];
  requireState(site && !isJunction(site), "Станция не найдена");
  requireState(
    game.links.some(
      ({ a, b, mode }) => mode === "rail" && (a === index || b === index),
    ),
    "Сначала проложите железную дорогу",
  );
  requireState(!site.longPlatforms, "Платформы уже длинные");
  requireState(game.balance >= extensionCost, "Недостаточно средств");
  site.longPlatforms = true;
  book(game, "Расширение платформ", -extensionCost);
}

// Wagons are paid for, or refunded, when ordered. A train standing at a
// terminal or in a depot changes at once, one on the line at its next terminal.
export function orderWagons(game, id, count) {
  const line = game.lines.find((item) => item.id === id && !item.selling);
  requireState(line, "Линия недоступна");
  requireState(line.mode === "rail", "Вагоны бывают только у поездов");
  requireState(
    Number.isInteger(count) && count >= baseWagons && count <= maxWagons,
    "Недопустимое число вагонов",
  );
  const added = count - orderedWagons(line);
  requireState(added, "Такой состав уже заказан");
  requireState(
    added < 0 || fitsLong(game, line),
    "Нужны длинные платформы на обеих конечных",
  );
  requireState(game.balance >= added * wagonCost, "Недостаточно средств");
  if (added > 0) book(game, "Покупка вагонов №" + id, -added * wagonCost);
  else book(game, "Продажа вагонов №" + id, wagonResale(-added));
  if (count === wagons(line)) delete line.wagonsNext;
  else line.wagonsNext = count;
  if (line.wait) applyOrder(line);
}

export function upgradeWarehouse(game, index) {
  const site = game.sites[index];
  requireState(
    site && site.type !== "city" && !isJunction(site),
    "Склад предприятия не найден",
  );
  const cost = warehouseUpgradeCost(site);
  requireState(cost !== null, "Склад уже расширен до предела");
  requireState(game.balance >= cost, "Недостаточно средств");
  site.warehouseLevel = (site.warehouseLevel ?? 0) + 1;
  book(game, "Расширение склада", -cost);
}

export function upgradeSiding(game, index) {
  const problem = sidingProblem(game, index);
  requireState(!problem, problem);
  requireState(game.balance >= sidingCost, "Недостаточно средств");
  game.sites[index].siding = true;
  book(game, "Строительство разъезда", -sidingCost);
}

// A second track on a railway link. Trains keep running: opposite trains of a
// fully double section simply stop obstructing each other.
export function buildSecondTrack(game, link) {
  const problem = doubleProblem(game, link);
  requireState(!problem, problem);
  link.double = true;
  book(game, "Строительство второго пути", -doubleTrackCost);
  return link;
}

// Lift the second track. Lines and trains stay; the section stops holding off
// an opposing train at once, so it may not be lifted under two trains that
// would then meet (src/blocks.js, liftConflict). No refund: like a demolished
// link, what was built is not paid back.
export function removeSecondTrack(game, link) {
  const problem = singleProblem(game, link);
  requireState(!problem, problem);
  const meet = liftConflict(game, link);
  requireState(
    !meet,
    "Поезда линий " +
      meet?.map(({ id }) => "№" + id).join(" и ") +
      " сейчас сходятся на участке",
  );
  delete link.double;
  return link;
}

// Replace one link with a node and two links along the same course.
// Vehicles keep running: a moving train held the whole link to itself, so
// whichever half it is on now is still its own, and every train can still
// finish. Road vehicles keep their distance along the unchanged course.
function insertNode(game, link, share, siding) {
  const { problem, site, links } = splice(game, link, share, siding);
  requireState(!problem, problem);
  const cost = siding ? sidingCost : 0;
  requireState(game.balance >= cost, "Недостаточно средств");
  const users = linesUsingLink(game, link);
  const node = game.sites.push(site) - 1;
  // An own green set for the far end of a road link now belongs to the node.
  if (link.mode === "road")
    for (const [from, to] of [
      [link.a, link.b],
      [link.b, link.a],
    ]) {
      const end = game.sites[from];
      if (end?.greens?.[to] === undefined) continue;
      end.greens[node] = end.greens[to];
      delete end.greens[to];
    }
  // The halves take the old link's place, which keeps the side of the loop at
  // a neighbouring siding.
  game.links.splice(game.links.indexOf(link), 1, ...links);
  for (const line of users) {
    const i = line.path.findIndex((from, j) => {
      const to = line.path[j + 1];
      return (
        (from === link.a && to === link.b) || (from === link.b && to === link.a)
      );
    });
    line.path = line.path.toSpliced(i + 1, 0, node);
    const total = routeLength(game, line.path, line.mode);
    line.distance =
      line.distance === line.length ? total : Math.min(line.distance, total);
    line.length = total;
  }
  if (cost) book(game, "Строительство разъезда", -cost);
  return links[0];
}

// Manual timing of a signalled road node: the same green for each approach, or
// one approach's own green (`approach` is the site id at the other end of its
// road link). A value equal to the node-wide green is not stored.
export function setSignalGreen(game, index, ticks, approach) {
  const site = game.sites[index];
  requireState(
    isJunction(site) && site.mode === "road",
    "Дорожный узел не найден",
  );
  requireState(signalGreens.includes(ticks), "Такой длительности нет");
  requireState(
    roadSignals(game).some((signal) => signal.site === index),
    "На узле нет светофора",
  );
  if (approach === undefined) {
    if (ticks === defaultGreen) delete site.green;
    else site.green = ticks;
    return;
  }
  requireState(
    Number.isInteger(approach) &&
      game.links.some(
        (link) =>
          link.mode === "road" &&
          ((link.a === index && link.b === approach) ||
            (link.b === index && link.a === approach)),
      ),
    "Нет такого подхода",
  );
  const base = site.green ?? defaultGreen;
  if (ticks === base) {
    if (!site.greens) return;
    delete site.greens[approach];
    if (!Object.keys(site.greens).length) delete site.greens;
  } else (site.greens ??= {})[approach] = ticks;
}

export const insertSiding = (game, link, share) =>
  insertNode(game, link, share, true);
// A node in the middle of a track, free like any node: a branch can start here.
export const insertJunction = (game, link, share) =>
  insertNode(game, link, share, false);

function span(game, a, b) {
  const start = game.sites[a],
    end = game.sites[b];
  return Math.hypot(start.x - end.x, start.z - end.z);
}

function endpoints(game, a, b, mode) {
  requireState(
    mode === "road" || mode === "rail",
    "Неизвестный вид транспорта",
  );
  requireState(
    Number.isInteger(a) &&
      Number.isInteger(b) &&
      a !== b &&
      game.sites[a] &&
      game.sites[b],
    "Выберите две разные точки",
  );
  requireState(
    [game.sites[a], game.sites[b]].every(
      (s) => !isJunction(s) || s.mode === mode,
    ),
    "Узел предназначен для другого вида транспорта",
  );
}

export function plan(game, a, b, mode, bend) {
  endpoints(game, a, b, mode);
  requireState(!connected(game, a, b, mode), "Этот участок уже построен");
  const conflict = sidingConflict(game, a, b);
  requireState(!conflict, conflict);
  return construction(game, a, b, mode, bend);
}
export function quote(game, a, b, mode, bend) {
  return plan(game, a, b, mode, bend).cost;
}

export function price(mode, passenger, vehicleId) {
  const vehicle = lineVehicle({ mode, passenger, vehicle: vehicleId });
  requireState(vehicle, "Неизвестный вид транспорта");
  return vehicle.price;
}

function connected(game, a, b, mode) {
  return game.links.some(
    (link) =>
      link.mode === mode &&
      ((link.a === a && link.b === b) || (link.a === b && link.b === a)),
  );
}

export function build(game, a, b, mode, bend) {
  const { link, cost } = plan(game, a, b, mode, bend);
  requireState(game.balance >= cost, "Недостаточно средств на строительство");
  game.links.push(link);
  book(
    game,
    mode === "road" ? "Строительство дороги" : "Строительство путей",
    -cost,
  );
  return link;
}

export function linesUsingLink(game, link) {
  return game.lines.filter(
    (line) =>
      line.mode === link.mode &&
      line.path.some((a, i) => {
        const b = line.path[i + 1];
        return (a === link.a && b === link.b) || (a === link.b && b === link.a);
      }),
  );
}

function editableLinkIndex(game, link) {
  const index = game.links.indexOf(link);
  requireState(index !== -1, "Участок больше не существует");
  const users = linesUsingLink(game, link);
  requireState(
    users.length === 0,
    "Участок используется линиями " +
      users.map(({ id }) => "№" + id).join(", "),
  );
  return index;
}

export function previewRebuild(game, link, bend) {
  const index = editableLinkIndex(game, link);
  const links = game.links.filter((_, i) => i !== index);
  const remaining = { ...game, links };
  const proposal = plan(remaining, link.a, link.b, link.mode, bend);
  if (link.double) {
    const conflict = secondTrackConflict(remaining, proposal.link);
    requireState(!conflict, conflict);
    proposal.link.double = true;
  }
  return proposal;
}

export function rebuild(game, link, bend) {
  const { link: replacement, cost } = previewRebuild(game, link, bend);
  // A shaped half has no bend of its own, so any bend replaces its course.
  requireState(
    link.shape || replacement.bend !== (link.bend ?? 0),
    "Измените изгиб участка",
  );
  requireState(game.balance >= cost, "Недостаточно средств на перестройку");
  game.links[game.links.indexOf(link)] = replacement;
  book(game, "Перестройка участка", -cost);
  return replacement;
}

export function demolish(game, link) {
  const index = editableLinkIndex(game, link);
  game.links.splice(index, 1);
  // An own green of an approach that no longer exists goes with the link.
  if (link.mode === "road")
    for (const [from, to] of [
      [link.a, link.b],
      [link.b, link.a],
    ]) {
      const end = game.sites[from];
      if (!end?.greens || end.greens[to] === undefined) continue;
      delete end.greens[to];
      if (!Object.keys(end.greens).length) delete end.greens;
    }
}

// Cache weights for both directions: summing samples in reverse can round differently.
const routeGraphs = new WeakMap();
function routeGraph(game, mode) {
  let graphs = routeGraphs.get(game);
  if (!graphs) routeGraphs.set(game, (graphs = {}));
  const cached = graphs[mode];
  if (
    cached?.sites === game.sites &&
    cached.neighbours.length === game.sites.length &&
    cached.links.length === game.links.length &&
    cached.links.every((link, i) => link === game.links[i])
  )
    return cached.neighbours;
  const neighbours = game.sites.map(() => []);
  for (const link of game.links) {
    if (link.mode !== mode) continue;
    const points = alignment(game, link);
    neighbours[link.a].push({ to: link.b, weight: distance(points) });
    neighbours[link.b].push({ to: link.a, weight: distance(points.reverse()) });
  }
  graphs[mode] = { sites: game.sites, links: [...game.links], neighbours };
  return neighbours;
}

// Vehicles keep their assigned path. Equal costs keep the site-index tie break.
export function route(game, a, b, mode) {
  endpoints(game, a, b, mode);
  const neighbours = routeGraph(game, mode);
  const pending = new Set(game.sites.keys());
  const distances = game.sites.map(() => Infinity),
    previous = [];
  distances[a] = 0;
  while (pending.size) {
    let next;
    for (const i of pending)
      if (next === undefined || distances[i] < distances[next]) next = i;
    if (!Number.isFinite(distances[next])) break;
    if (next === b) {
      const path = [b];
      while (path[0] !== a) path.unshift(previous[path[0]]);
      return path;
    }
    pending.delete(next);
    for (const { to: i, weight } of neighbours[next]) {
      if (!pending.has(i)) continue;
      const d = distances[next] + weight;
      if (d < distances[i]) {
        distances[i] = d;
        previous[i] = next;
      }
    }
  }
  throw new Error(
    mode === "road"
      ? "Сначала соедините станции дорогой"
      : "Сначала проложите пути",
  );
}

export function accepts(from, to) {
  return (
    (from === "city" && to === "city") ||
    (to === "city" && Object.hasOwn(demand, cargoFor(from))) ||
    Object.hasOwn(recipes[to]?.inputs ?? {}, cargoFor(from))
  );
}

// One transhipment: the first leg ends at the hub, the second starts there.
function transferEnds(game, a, b, via) {
  const { origin, dest } = via ?? {};
  requireState(
    [origin, dest].every(
      (i) => Number.isInteger(i) && game.sites[i] && !isJunction(game.sites[i]),
    ) && origin !== dest,
    "Неверный маршрут перегрузки",
  );
  requireState(
    (a === origin) !== (b === dest) && a !== dest && b !== origin,
    "Неверный маршрут перегрузки",
  );
  requireState(
    !isJunction(game.sites[a === origin ? b : a]),
    "Перегрузка возможна только на станции",
  );
}

function service(game, a, b, mode, path, via) {
  endpoints(game, a, b, mode);
  if (via !== undefined) transferEnds(game, a, b, via);
  const from = game.sites[via?.origin ?? a].type,
    to = game.sites[via?.dest ?? b].type;
  const passenger = from === "city" && to === "city";
  requireState(
    accepts(from, to) && !(via && passenger),
    "Нужны два города, сырьё и его завод или завод и город",
  );
  const freight = cargoFor(from);
  const vehicle = vehicleFor(mode, passenger, freight);
  const capacity = vehicle.load * (mode === "rail" ? baseWagons : 1);
  const length = routeLength(game, path, mode);
  const spec = {
    a,
    b,
    mode,
    passenger,
    path,
    length,
    capacity,
    cargo: freightName(from),
  };
  if (cargo[freight]?.vehicleClass) spec.vehicle = vehicle.id;
  if (via) spec.via = { origin: via.origin, dest: via.dest };
  return spec;
}

export function previewService(game, a, b, mode, via) {
  return service(game, a, b, mode, route(game, a, b, mode), via);
}
export function buy(game, a, b, mode, via) {
  const spec = previewService(game, a, b, mode, via);
  const mate = game.lines.find((item) => sameRoute(item, spec));
  const line = purchase(game, spec);
  if (mate) {
    if (mate.loadingLimit) line.loadingLimit = mate.loadingLimit;
  } else if (!line.passenger && defaultLoadingLimit)
    line.loadingLimit = defaultLoadingLimit;
  return line;
}

export function addVehicle(game, id) {
  const source = game.lines.find((line) => line.id === id && !line.selling);
  requireState(source, "Линия недоступна");
  const { a, b, mode, path, loadingLimit, via } = source;
  const line = purchase(game, service(game, a, b, mode, [...path], via));
  if (loadingLimit) line.loadingLimit = loadingLimit;
  return line;
}

// Priority belongs to the route, like the interval and the title. Normal is
// stored as no field at all, so old saves and their lines stay unchanged.
export function setPriority(game, id, priority) {
  const line = game.lines.find((item) => item.id === id && !item.selling);
  requireState(line, "Линия недоступна");
  requireState(line.mode === "rail", "Приоритет есть только у поездов");
  requireState(priorities.includes(priority), "Недопустимый приоритет");
  for (const item of game.lines) {
    if (!sameRoute(item, line)) continue;
    if (priority === normalPriority) delete item.priority;
    else item.priority = priority;
  }
}

export function setLoadingLimit(game, id, ticks) {
  const line = game.lines.find((item) => item.id === id && !item.selling);
  requireState(line, "Линия недоступна");
  requireState(loadingLimits.includes(ticks), "Недопустимый срок ожидания");
  if (ticks) line.loadingLimit = ticks;
  else {
    delete line.loadingLimit;
    delete line.loadingSince;
  }
}

// The interval belongs to the route, so every vehicle on it gets the same one.
export function setSchedule(game, id, interval) {
  const line = game.lines.find((item) => item.id === id);
  requireState(line, "Линия недоступна");
  requireState(intervals.includes(interval), "Недопустимый интервал");
  for (const item of game.lines) {
    if (!sameRoute(item, line)) continue;
    if (interval) item.interval = interval;
    else delete item.interval;
  }
}

// A player's own name for the route; an empty one removes it.
export function setTitle(game, id, text) {
  const line = game.lines.find((item) => item.id === id);
  requireState(line, "Линия недоступна");
  const title = String(text).slice(0, titleLimit).trim();
  for (const item of game.lines) {
    if (!sameRoute(item, line)) continue;
    if (title) item.title = title;
    else delete item.title;
  }
}

// Like the interval, a platform assignment belongs to the route. 0 lets its
// trains use any platform again. A train already standing stays where it is.
export function setPlatform(game, id, index, number) {
  const line = game.lines.find((item) => item.id === id);
  requireState(line?.mode === "rail", "Линия недоступна");
  requireState(index === line.a || index === line.b, "Линия сюда не ходит");
  requireState(
    Number.isInteger(number) &&
      number >= 0 &&
      number <= platforms(game.sites[index]),
    "Такой платформы нет",
  );
  for (const item of game.lines)
    if (sameRoute(item, line)) assignPlatform(item, index, number);
}

function purchase(game, spec) {
  const vehicle = lineVehicle(spec);
  requireState(
    vehicleAvailable(vehicle, calendarYear(game.tick)),
    "Транспорт этой эпохи ещё недоступен",
  );
  const cost = vehicle.price;
  requireState(game.balance >= cost, "Недостаточно средств на покупку");
  const line = {
    ...spec,
    id: game.nextId++,
    distance: 0,
    returning: false,
    wait: dwell,
    load: 0,
    profit: 0,
    trips: 0,
    selling: false,
  };
  const { interval, title, berths, priority } =
    game.lines.find((item) => sameRoute(item, line)) ?? {};
  if (berths) line.berths = { ...berths };
  if (interval) line.interval = interval;
  if (title) line.title = title;
  if (priority) line.priority = priority;
  if (line.mode === "rail") line.arrivedAt = game.tick;
  if (line.via) openCargo(game);
  game.lines.push(line);
  book(game, "Покупка транспорта №" + line.id, -cost);
  return line;
}

export function sell(game, id) {
  const line = game.lines.find((item) => item.id === id);
  requireState(line, "Транспорт не найден");
  // Finish the paid trip before removal. Cargo never disappears on sale.
  if (line.load) {
    line.selling = true;
    return;
  }
  game.lines.splice(game.lines.indexOf(line), 1);
  book(game, "Продажа транспорта №" + id, resale(line));
}

export const resale = (line) =>
  price(line.mode, line.passenger, line.vehicle) * 0.6 +
  wagonResale(orderedWagons(line) - baseWagons);

function reserved(game, dest, type, lines = game.lines) {
  return lines.reduce(
    (sum, line) =>
      sum +
      (!line.via &&
      line.b === dest &&
      !line.returning &&
      (type === undefined || cargoFor(game.sites[line.a].type) === type)
        ? line.load
        : 0),
    transferInbound(game, dest, type),
  );
}

export function warehouseStatus(game, index) {
  const site = game.sites[index];
  const materials = recipeInputs(site);
  const receiving = materials.length > 0;
  return {
    capacity: warehouseLimit(site),
    stock: site.stock,
    receiving,
    input: site.input,
    inbound: receiving ? reserved(game, index) : 0,
    upgradeCost: warehouseUpgradeCost(site),
    materials: materials.map(([type, amount]) => ({
      type,
      stock: storedInput(site, type),
      inbound: reserved(game, index, type),
      capacity: inputLimit(site, amount),
    })),
  };
}

export { sharedTrack } from "./blocks.js";

// A trip back without cargo costs less: there is nothing to haul. Game value,
// not from the design document: chosen by measurement (docs/payback.md).
export const emptyReturnFactor = 0.4;

export function legCost(line) {
  const extra = wagons(line) - baseWagons;
  const empty = line.returning && !line.load;
  return Math.ceil(
    line.length *
      lineVehicle(line).runningCost *
      (1 + extra / 5) *
      (empty ? emptyReturnFactor : 1),
  );
}

// One round trip of a freight line: loaded out, empty back.
export function roundTripCost(line) {
  return legCost(line) + legCost({ ...line, returning: true, load: 0 });
}

function depart(game, line, road, rail, direct) {
  const origin = game.sites[originIndex(line)];
  const dest = line.returning ? line.a : line.b;
  const carries = line.passenger || !line.returning;
  const shipper = game.sites[originOf(line)];
  const receiver = game.sites[destinationOf(line)];
  const type = cargoFor(shipper.type);
  let load = 0,
    order;
  if (line.passenger) {
    load = Math.min(line.capacity, origin.waiting[dest]);
  } else if (carries && isOnward(line)) {
    // Demand and storage were reserved when the cargo left its shipper.
    const { origin: from, dest: to } = line.via;
    load = Math.min(line.capacity, readyUnits(game, line.a, from, to));
  } else if (carries) {
    const target = destinationOf(line);
    const inbound = direct.get(target) ?? [];
    if (receiver.type === "city")
      order = market(game, target, type, inbound).open;
    const space =
      order ??
      inputLimit(receiver, recipes[receiver.type].inputs[type]) -
        storedInput(receiver, type) -
        reserved(game, target, type, inbound);
    load = Math.min(line.capacity, origin.stock, space);
    if (isFeeder(line))
      load = Math.min(
        load,
        yardCapacity(game.sites[line.b]) - yardUsed(game, line.b),
      );
  }
  if (carries && line.loadingLimit && load < line.capacity) {
    line.loadingSince ??= game.tick;
    if (game.tick - line.loadingSince < line.loadingLimit) {
      delete line.queuedAt;
      line.wait = 1;
      return;
    }
  }
  if (carries && !load) {
    delete line.queuedAt;
    line.wait = dwell;
    // Step aside, so that a train with nothing to load cannot block the station.
    if (line.mode === "rail") {
      delete line.platform;
      line.arrivedAt = game.tick;
    }
    return;
  }
  if (held(game, line)) {
    delete line.queuedAt;
    line.wait = 1;
    return;
  }
  if (terminalDelay(game, origin, line.mode)) {
    line.wait = 1;
    return;
  }
  if (
    line.mode === "road" &&
    holdRoad(game, line, line.distance, true, road.lines, road.signal)
  ) {
    line.wait = 1;
    return;
  }
  if (line.mode === "rail" && !requestTrack(game, line, rail)) {
    line.wait = 1;
    return;
  }
  delete line.loadingSince;
  leavePlatform(line);
  if (line.depot === "due") delete line.depot;
  if (order !== undefined && !line.via) line.order = order;
  line.load = load;
  if (line.passenger) origin.waiting[dest] -= load;
  if (!isOnward(line) || line.returning) origin.stock -= load;
  if (!line.passenger && load) {
    if (isOnward(line)) loadFromYard(game, line, load);
    else {
      // The price is fixed here: by the straight distance to the receiver, or
      // for a transhipment by the chain's route up to the cap (src/tranship.js).
      const reach = line.via
        ? paidReach(game, line)
        : span(game, originOf(line), destinationOf(line));
      const value =
        order === undefined
          ? Math.floor(reach * load * cargo[type].factoryRate)
          : orderValue(type, order, load, reach);
      createBatch(game, line, load, value);
    }
  }
  (origin.lastDispatch ??= {})[line.mode] = game.tick;
  recordDeparture(game, line);
  book(game, "Рейс №" + line.id, -legCost(line), line);
}

export function tripRevenue(game, line) {
  if (line.via) return batchOnLine(game, line)?.value ?? 0;
  const distance = span(game, line.a, line.b);
  if (line.order !== undefined)
    return orderValue(
      cargoFor(game.sites[line.a].type),
      line.order,
      line.load,
      distance,
    );
  // Honor the original tariff for deliveries already in transit in old saves.
  const batch = batchOnLine(game, line);
  if (batch && game.sites[line.b].type !== "city") return batch.value;
  const rate = line.passenger
    ? city.passengerRate
    : game.sites[line.b].type === "city"
      ? 145
      : factoryRate;
  return Math.floor(distance * line.load * rate);
}

function arrive(game, line) {
  if (line.load) {
    const batch = line.passenger ? undefined : batchOnLine(game, line);
    if (isFeeder(line)) {
      storeBatch(game, batch, line.b);
    } else {
      const site = game.sites[line.returning ? line.a : line.b];
      const revenue = tripRevenue(game, line);
      if (!line.passenger) {
        site.delivered += line.load;
        if (site.type === "city") site.population += line.load * 2;
        else
          deliverInput(
            site,
            cargoFor(game.sites[originOf(line)].type),
            line.load,
          );
      }
      // Legacy shipments were consumed immediately. New orders replenish stock.
      if (line.order !== undefined || (line.via && site.type === "city")) {
        const type = cargoFor(game.sites[originOf(line)].type);
        const stock = (site.supplies ??= {});
        stock[type] = (stock[type] ?? 0) + line.load;
      }
      if (batch) deliverBatch(game, batch);
      book(game, line.cargo + " №" + line.id, revenue, line);
    }
    delete line.order;
    line.load = 0;
    line.trips++;
  }
  if (line.selling) return sell(game, line.id);
  line.returning = !line.returning;
  line.wait = dwell;
  if (line.mode === "rail") line.arrivedAt = game.tick;
  applyOrder(line);
}

export function roadDelay(game, line, next = nextDistance(line), road) {
  if (line.mode !== "road") return "";
  if (line.wait)
    return holdRoad(game, line, line.distance, true) ? "Ждёт выезда" : "";
  if (road ? road.crossing(line, next) : blocked(game, line, next))
    return "Переезд закрыт";
  if (road ? road.signal(line, next) : signalBlocked(game, line, next))
    return "Красный светофор";
  return holdRoad(game, line, next, false, road?.lines, road?.signal)
    ? "Ждёт проезда"
    : "";
}

function nextDistance(line) {
  const pace = lineVehicle(line).speed;
  return line.returning
    ? Math.max(0, line.distance - pace)
    : Math.min(line.length, line.distance + pace);
}
export function step(game) {
  game.tick++;
  serviceLoan(game);
  produce(game);
  const road = game.lines.some((line) => line.mode === "road")
    ? {
        lines: roadTraffic(game),
        signal: roadSignalCheck(game),
        crossing: crossingCheck(game),
      }
    : undefined;
  const direct = new Map(),
    platformsBySite = new Map();
  const trains = [];
  function add(index, site, line) {
    const list = index.get(site);
    if (list) list.push(line);
    else index.set(site, [line]);
  }
  for (const line of game.lines) {
    if (!line.via && !line.passenger) add(direct, line.b, line);
    if (line.mode !== "rail") continue;
    trains.push(line);
    add(platformsBySite, line.a, line);
    add(platformsBySite, line.b, line);
  }
  const rail = trains.length ? railStep(game, trains) : undefined;
  for (const line of [...game.lines]) {
    if (line.wait) {
      if (shunt(game, line)) continue;
      if (
        takePlatform(game, line, platformsBySite.get(originIndex(line))) &&
        --line.wait === 0
      )
        depart(game, line, road, rail, direct);
      if (line.mode === "road" && !line.wait) road.lines.update(line);
      continue;
    }
    const next = nextDistance(line);
    if (roadDelay(game, line, next, road)) continue;
    if (line.mode === "rail" && !passSidings(game, line, next, rail)) continue;
    line.distance = next;
    if (line.distance === (line.returning ? 0 : line.length))
      arrive(game, line);
    if (line.mode === "road") road.lines.update(line);
  }
}

function count(value, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max;
}

export function validate(game) {
  requireState(
    game?.version === 1 &&
      count(game.tick) &&
      count(game.nextId) &&
      game.nextId > 0,
  );
  const expected = sitesFor(game.seed, game.size, game.scenario);
  const waitingLimit = passengerLimit(expected);
  for (const field of ["sites", "links", "lines", "ledger"])
    requireState(Array.isArray(game[field]));
  requireState(
    game.sites.length >= expected.length &&
      game.sites.length <= expected.length + junctionLimit(game.size),
  );
  for (let i = expected.length; i < game.sites.length; i++) {
    const site = game.sites[i];
    requireState(
      isJunction(site) &&
        validJunction(
          game.sites.slice(0, i),
          site,
          i - expected.length + 1,
          game.size,
        ),
    );
  }
  game.sites.forEach((s, i) => {
    if (i >= expected.length) return;
    const base = expected[i];
    requireState(s.terminalLevel === undefined || s.terminalLevel === 1);
    requireState(
      s.platforms === undefined ||
        (Number.isInteger(s.platforms) &&
          s.platforms > 1 &&
          s.platforms <= maxPlatforms),
    );
    if (s.lastDispatch !== undefined)
      requireState(
        s.lastDispatch &&
          !Array.isArray(s.lastDispatch) &&
          typeof s.lastDispatch === "object" &&
          Object.entries(s.lastDispatch).every(
            ([mode, tick]) =>
              (mode === "road" || mode === "rail") && count(tick, game.tick),
          ),
      );
    for (const key of ["name", "x", "z", "type"])
      requireState(s?.[key] === base[key]);
    requireState(validWarehouseLevel(s));
    requireState(
      count(s.stock, warehouseLimit(s)) &&
        count(s.input, warehouseLimit(s)) &&
        validInput(s) &&
        count(s.delivered),
    );
    requireState(
      Array.isArray(s.waiting) && s.waiting.length === expected.length,
    );
    requireState(
      s.waiting.every((n, j) => count(n, base.waiting[j] ? waitingLimit : 0)),
    );
    if (s.type === "city") {
      requireState(
        s.stock === s.waiting.reduce((a, b) => a + b, 0) && !s.input,
      );
      requireState(s.population === base.population + 2 * s.delivered);
    } else {
      requireState(!s.population && s.input <= s.delivered);
      if (!Object.keys(recipes[s.type].inputs).length)
        requireState(!s.delivered);
    }
  });
  const seen = new Set();
  for (const link of game.links) {
    const { a, b, mode, bend, shape } = link;
    alignment(game, { a, b, bend });
    endpoints(game, a, b, mode);
    if (shape !== undefined) requireState(validShape(game, link));
    requireState(validDouble(link));
    const key = [mode, Math.min(a, b), Math.max(a, b)].join("/");
    requireState(!seen.has(key));
    seen.add(key);
  }
  // Own greens name the neighbour at the other end of a road link: it must
  // still lead there.
  game.sites.forEach((site, i) => {
    if (!site.greens) return;
    for (const key of Object.keys(site.greens))
      requireState(
        game.links.some(
          (link) =>
            link.mode === "road" &&
            ((link.a === i && link.b === +key) ||
              (link.b === i && link.a === +key)),
        ),
      );
  });
  const ids = new Set();
  for (const l of game.lines) {
    requireState(count(l.id, game.nextId - 1) && l.id && !ids.has(l.id));
    ids.add(l.id);
    requireState(
      Array.isArray(l.path) && l.path[0] === l.a && l.path.at(-1) === l.b,
    );
    requireState(
      new Set(l.path).size === l.path.length &&
        l.path
          .slice(1)
          .every((to, j) => connected(game, l.path[j], to, l.mode)),
    );
    const spec = service(game, l.a, l.b, l.mode, l.path, l.via);
    if (l.mode === "rail") spec.capacity = wagons(l) * wagonLoad(spec);
    for (const key of ["length", "capacity", "passenger", "cargo", "vehicle"])
      requireState(spec[key] === l[key]);
    requireState(
      Number.isFinite(l.distance) && l.distance >= 0 && l.distance <= l.length,
    );
    requireState(
      typeof l.returning === "boolean" && typeof l.selling === "boolean",
    );
    requireState(
      count(l.wait, dwell) &&
        count(l.load, l.capacity) &&
        count(l.trips) &&
        Number.isSafeInteger(l.profit),
    );
    if (l.loadingLimit !== undefined)
      requireState(
        loadingLimits.includes(l.loadingLimit) && l.loadingLimit > 0,
      );
    if (l.priority !== undefined)
      requireState(l.mode === "rail" && (l.priority === 1 || l.priority === 3));
    if (l.loadingSince !== undefined)
      requireState(
        l.loadingLimit &&
          l.wait &&
          (l.passenger || !l.returning) &&
          count(l.loadingSince, game.tick),
      );
    if (l.queuedAt !== undefined)
      requireState(
        l.mode === "rail" &&
          count(l.queuedAt, game.tick) &&
          (l.wait === 1 || sidingWait(game, l) !== undefined),
      );
    if (l.wait)
      requireState(!l.load && l.distance === (l.returning ? l.length : 0));
    if (!l.passenger && l.returning) requireState(!l.load);
    requireState(validOrder(game, l) && !(l.via && l.order !== undefined));
    requireState(validSchedule(game, l));
    if (l.selling) requireState(l.load > 0);
  }
  requireState(validPlatforms(game), "Повреждены платформы");
  requireState(validDepots(game), "Повреждено депо");
  requireState(validConsists(game), "Повреждены составы");
  requireState(validCargo(game, accepts), "Повреждены партии грузов");
  game.sites.forEach((s, i) => {
    if (isSiding(s)) requireState(validSiding(game, i));
  });
  game.sites.forEach((s, i) => {
    requireState(validSupplies(game, i));
    for (const [type, amount] of recipeInputs(s))
      requireState(
        storedInput(s, type) + reserved(game, i, type) <= inputLimit(s, amount),
      );
  });
  let sum = archivedBalance(game),
    last = 0;
  requireState(game.ledger[0]?.amount === capital);
  for (const entry of game.ledger) {
    requireState(
      count(entry.tick, game.tick) &&
        entry.tick >= last &&
        Number.isSafeInteger(entry.amount),
    );
    requireState(
      typeof entry.label === "string" &&
        /^[а-яёА-ЯЁ №0-9-]+$/u.test(entry.label),
    );
    sum += entry.amount;
    last = entry.tick;
  }
  requireState(Number.isSafeInteger(sum) && sum === game.balance);
  // The debt must equal what the journal shows as borrowed and not yet repaid.
  requireState(
    validLoan(game) && financedBalance(game) === (game.loan?.principal ?? 0),
  );
  return game;
}
