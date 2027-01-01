export function clock(step) {
  let remainder = 0;
  return (seconds, speed) => {
    remainder += seconds * speed * 10;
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
