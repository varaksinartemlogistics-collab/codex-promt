// Priority of a route's trains at stations and junctions. 1 is low, 3 is high;
// a line without the field is normal (2). Game value, not from the design
// document: one simple three-step scale (docs/train-priority.md).
export const priorities = [1, 2, 3];
export const normalPriority = 2;
export const priorityLabels = { 1: "Низкий", 2: "Обычный", 3: "Высокий" };
export const rank = (line) => line.priority ?? normalPriority;

// Ticks a waiting train yields before it is treated as the oldest: a low
// priority line cannot starve under a stream of high priority trains.
export let patience = 600;
export const setPatience = (ticks) => (patience = ticks);

// Does `first` go before `second`? A higher rank goes first; a train that has
// waited patience ticks is treated as the oldest; then the older request, then
// the lower id.
export function goesFirst(game, first, second, sinceFirst, sinceSecond) {
  const rankOf = (line, since) =>
    game.tick - since >= patience ? Infinity : rank(line);
  const a = rankOf(first, sinceFirst),
    b = rankOf(second, sinceSecond);
  if (a !== b) return a > b;
  return (
    sinceFirst < sinceSecond ||
    (sinceFirst === sinceSecond && first.id < second.id)
  );
}
