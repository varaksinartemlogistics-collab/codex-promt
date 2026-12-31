import { isJunction } from "./junctions.js";
import { maxDetour } from "./tranship.js";
import { handlingFee } from "./market.js";

// Mass (t) and volume (m3) of one unit. Gameplay values, the spec sets none.
export const cargoTypes = {
  quarry: { name: "Камень", mass: 1.6, volume: 1, kind: "навалочный" },
  brick: { name: "Кирпич", mass: 1.5, volume: 1, kind: "генеральный" },
  farm: { name: "Зерно", mass: 0.8, volume: 1.2, kind: "насыпной" },
  mill: { name: "Мука", mass: 0.7, volume: 1.1, kind: "генеральный" },
  forest: { name: "Древесина", mass: 0.9, volume: 1.4, kind: "длинномерный" },
  sawmill: { name: "Доски", mass: 0.6, volume: 1.1, kind: "генеральный" },
};
export const logLimit = 20;
const historyLimit = 12;
const events = ["load", "store", "split", "merge", "deliver", "writeoff"];

// A transhipment leg carries "via": the shipper and the final receiver.
export const originOf = (line) => line.via?.origin ?? line.a;
export const destinationOf = (line) => line.via?.dest ?? line.b;
export const isFeeder = (line) => !!line.via && line.b !== line.via.dest;
export const isOnward = (line) => !!line.via && line.a !== line.via.origin;

export const yardCapacity = (site) => (site.terminalLevel ? 96 : 48);
export const handlingTime = (site) => (site.terminalLevel ? 10 : 20);

const active = (game) => game.cargo?.batches ?? [];
const units = (list) => list.reduce((sum, batch) => sum + batch.units, 0);

export const batchOnLine = (game, line) =>
  active(game).find((batch) => batch.line === line.id);
export const yardBatches = (game, hub) =>
  active(game).filter((batch) => batch.hub === hub);

// Units in the yard plus units already heading there.
export function yardUsed(game, hub) {
  return game.lines.reduce(
    (sum, line) =>
      sum +
      (isFeeder(line) && line.b === hub && !line.returning ? line.load : 0),
    units(yardBatches(game, hub)),
  );
}

// Transhipment cargo still owed to a receiver, on either leg or in a yard.
export function transferInbound(game, dest, type) {
  return units(
    active(game).filter(
      (batch) =>
        batch.transfer &&
        batch.dest === dest &&
        (type === undefined || batch.type === type),
    ),
  );
}

function waiting(game, hub, origin, dest) {
  return yardBatches(game, hub)
    .filter(
      (batch) =>
        batch.origin === origin &&
        batch.dest === dest &&
        batch.ready <= game.tick,
    )
    .sort((a, b) => a.made - b.made || a.id - b.id);
}
export const readyUnits = (game, hub, origin, dest) =>
  units(waiting(game, hub, origin, dest));

function note(game, batch, event, ref) {
  batch.history.push([game.tick, event, ref]);
  // Keep the first loading and the latest moves.
  if (batch.history.length > historyLimit) batch.history.splice(1, 1);
}

export function createBatch(game, line, amount, value) {
  const cargo = (game.cargo ??= {
    nextId: 1,
    made: 0,
    delivered: 0,
    lost: 0,
    batches: [],
    log: [],
  });
  const origin = originOf(line);
  const batch = {
    id: cargo.nextId++,
    type: game.sites[origin].type,
    units: amount,
    origin,
    dest: destinationOf(line),
    transfer: !!line.via,
    value,
    made: game.tick,
    line: line.id,
    history: [[game.tick, "load", line.id]],
  };
  cargo.made += amount;
  cargo.batches.push(batch);
  return batch;
}

const remove = (game, batch) =>
  game.cargo.batches.splice(game.cargo.batches.indexOf(batch), 1);

// Oldest cargo leaves first. A large batch is split, small ones are merged, so
// a vehicle always carries one batch. Units and value are conserved exactly.
export function loadFromYard(game, line, amount) {
  const { origin, dest } = line.via;
  let left = amount,
    loaded;
  for (const batch of waiting(game, line.a, origin, dest)) {
    if (!left) break;
    let part = batch;
    if (batch.units > left) {
      part = {
        ...batch,
        id: game.cargo.nextId++,
        units: left,
        value: Math.floor((batch.value * left) / batch.units),
        history: [...batch.history],
      };
      batch.units -= part.units;
      batch.value -= part.value;
      note(game, part, "split", batch.id);
      game.cargo.batches.push(part);
    }
    left -= part.units;
    if (!loaded) loaded = part;
    else {
      loaded.units += part.units;
      loaded.value += part.value;
      loaded.made = Math.min(loaded.made, part.made);
      note(game, loaded, "merge", part.id);
      remove(game, part);
    }
  }
  delete loaded.hub;
  delete loaded.ready;
  loaded.line = line.id;
  note(game, loaded, "load", line.id);
  return loaded;
}

export function storeBatch(game, batch, hub) {
  delete batch.line;
  batch.hub = hub;
  batch.ready = game.tick + handlingTime(game.sites[hub]);
  note(game, batch, "store", hub);
}

function close(game, batch, event, ref, total) {
  remove(game, batch);
  delete batch.line;
  delete batch.hub;
  delete batch.ready;
  note(game, batch, event, ref);
  game.cargo[total] += batch.units;
  game.cargo.log.unshift(batch);
  game.cargo.log.length = Math.min(game.cargo.log.length, logLimit);
}
export const deliverBatch = (game, batch) =>
  close(game, batch, "deliver", batch.dest, "delivered");

// Only the player can scrap stored cargo, and the loss stays on record.
export function writeOffBatch(game, id) {
  const batch = active(game).find((item) => item.id === id);
  if (!batch || batch.hub === undefined)
    throw new Error("Партии нет на складе перегрузки");
  close(game, batch, "writeoff", batch.hub, "lost");
}

const reach = (game, a, b) =>
  Math.hypot(
    game.sites[a].x - game.sites[b].x,
    game.sites[a].z - game.sites[b].z,
  );

export function validCargo(game, accepts) {
  const cargo = game.cargo;
  if (cargo === undefined) return game.lines.every((line) => !line.via);
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  const station = (i) =>
    count(i) && !!game.sites[i] && !isJunction(game.sites[i]);
  if (
    !cargo ||
    ![cargo.nextId, cargo.made, cargo.delivered, cargo.lost].every(count) ||
    !Array.isArray(cargo.batches) ||
    !Array.isArray(cargo.log) ||
    cargo.log.length > logLimit
  )
    return false;
  const ids = new Set();
  function record(batch) {
    if (
      !batch ||
      !count(batch.id) ||
      !batch.id ||
      batch.id >= cargo.nextId ||
      ids.has(batch.id) ||
      !station(batch.origin) ||
      !station(batch.dest) ||
      !Object.hasOwn(cargoTypes, batch.type) ||
      batch.type !== game.sites[batch.origin].type ||
      !accepts(batch.type, game.sites[batch.dest].type) ||
      !count(batch.units) ||
      !batch.units ||
      !count(batch.value) ||
      // No tariff pays more than 145 per unit of straight distance (145 *
      // maxDetour for a transhipment paid by its chain) plus the handling fee.
      batch.value >
        batch.units *
          (reach(game, batch.origin, batch.dest) *
            (batch.transfer ? 145 * maxDetour : 145) +
            handlingFee +
            1) ||
      !count(batch.made) ||
      batch.made > game.tick ||
      typeof batch.transfer !== "boolean" ||
      !Array.isArray(batch.history) ||
      batch.history.length > historyLimit ||
      !batch.history.every(
        (row) =>
          Array.isArray(row) &&
          row.length === 3 &&
          count(row[0]) &&
          events.includes(row[1]) &&
          count(row[2]),
      )
    )
      return false;
    ids.add(batch.id);
    return true;
  }
  const carried = new Set();
  for (const batch of cargo.batches) {
    if (!record(batch)) return false;
    if (batch.line !== undefined) {
      const line = game.lines.find((item) => item.id === batch.line);
      if (
        batch.hub !== undefined ||
        !line ||
        carried.has(line.id) ||
        line.passenger ||
        line.returning ||
        line.load !== batch.units ||
        originOf(line) !== batch.origin ||
        destinationOf(line) !== batch.dest ||
        !!line.via !== batch.transfer
      )
        return false;
      carried.add(line.id);
    } else if (
      !batch.transfer ||
      !station(batch.hub) ||
      batch.hub === batch.origin ||
      batch.hub === batch.dest ||
      !count(batch.ready)
    )
      return false;
  }
  // Every loaded transhipment vehicle must hold a batch. Direct shipments
  // loaded before batches existed may still arrive without one.
  if (game.lines.some((l) => l.via && l.load && !carried.has(l.id)))
    return false;
  if (!cargo.log.every(record)) return false;
  return (
    cargo.made === cargo.delivered + cargo.lost + units(cargo.batches) &&
    game.sites.every(
      (site, i) => isJunction(site) || yardUsed(game, i) <= yardCapacity(site),
    )
  );
}
