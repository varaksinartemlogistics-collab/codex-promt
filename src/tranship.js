// Payment for a transhipment chain. A batch is valued by the actual route of
// its legs (the feeder and, if already bought, the onward line), but not more
// than maxDetour times the straight distance from shipper to receiver. Game
// value, not from the design document: chosen by measurement (docs/payback.md).
export const maxDetour = 1.5;

const straight = (game, a, b) =>
  Math.hypot(
    game.sites[a].x - game.sites[b].x,
    game.sites[a].z - game.sites[b].z,
  );

// Route length of the chain at the first loading: the feeder itself plus the
// shortest bought onward line of the same transhipment, or the straight hub to
// receiver distance while there is no such line.
export function chainLength(game, line) {
  const { origin, dest } = line.via;
  let tail = Infinity;
  for (const other of game.lines) {
    if (
      other.via &&
      other.via.origin === origin &&
      other.via.dest === dest &&
      other.a === line.b &&
      other.b === dest
    )
      tail = Math.min(tail, other.length);
  }
  if (!Number.isFinite(tail)) tail = straight(game, line.b, dest);
  return line.length + tail;
}

// Distance the tariff is paid over: the chain, capped at maxDetour times the
// straight distance from shipper to receiver.
export function paidReach(game, line) {
  const direct = straight(game, line.via.origin, line.via.dest);
  return Math.min(maxDetour * direct, chainLength(game, line));
}
