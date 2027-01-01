export function clock(step, maxSteps = Infinity) {
  let remainder = 0;
  return (seconds, speed) => {
    // Bound catch-up after a stall. Preserve the fractional part of a step
    // so the normal rate stays independent of render timing.
    const accumulated = remainder + seconds * speed * 10;
    remainder = Math.min(Math.floor(accumulated), maxSteps) + (accumulated % 1);
    while (remainder >= 1 - 1e-9) {
      step();
      remainder--;
    }
  };
}
const calendarDate = (tick) =>
  new Date(Date.UTC(1950, 4, 1 + Math.floor(tick / 100)));
export const calendarYear = (tick) => calendarDate(tick).getUTCFullYear();
export function date(tick) {
  return calendarDate(tick)
    .toLocaleDateString("ru-RU", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    .replace(" г.", "");
}
