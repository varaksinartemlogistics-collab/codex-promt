const intervals = {
  road: [22, 10],
  rail: [18, 8],
};

export const terminalUpgradeCost = 300_000;

// Each rail platform sends its own train, so platforms divide the gap.
export function terminalInterval(site, mode) {
  const gap = intervals[mode][site.terminalLevel ?? 0];
  return mode === "rail" ? Math.ceil(gap / (site.platforms ?? 1)) : gap;
}

export const inDepot = (line) =>
  line.depot === "parked" || line.depot === "stabled";

export function originIndex(line) {
  return line.returning ? line.b : line.a;
}

export function terminalDelay(game, site, mode) {
  const dispatched = site.lastDispatch?.[mode];
  if (dispatched === undefined) return 0;
  return Math.max(0, dispatched + terminalInterval(site, mode) - game.tick);
}

export function terminalStatus(game, index, mode) {
  const site = game.sites[index];
  const waiting = game.lines.filter(
    (line) =>
      line.mode === mode &&
      line.wait &&
      !inDepot(line) &&
      originIndex(line) === index,
  ).length;
  return {
    waiting,
    delay: terminalDelay(game, site, mode),
    interval: terminalInterval(site, mode),
  };
}
