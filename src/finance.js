const start = Date.UTC(1950, 4, 1);
export function month(tick) {
  const d = new Date(start + Math.floor(tick / 100) * 86400000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}
export function monthName(index) {
  return new Date(
    Date.UTC(Math.floor(index / 12), index % 12, 1),
  ).toLocaleDateString("ru-RU", {
    year: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
const financing = (label) =>
  label === "Кредит" || label === "Погашение кредита";
const interestLabel = "Проценты по кредиту";
// Outstanding debt according to the journal, archived months included.
export function financedBalance(game) {
  const archived = Object.values(game.months ?? {}).reduce(
    (sum, row) => sum + (row.financing ?? 0),
    0,
  );
  return game.ledger.reduce(
    (sum, e) => sum + (financing(e.label) ? e.amount : 0),
    archived,
  );
}
// Keep individual recent postings, including the opening balance. Older
// postings are summed by month and category, preserving exact integer totals.
function add(totals, { tick, label, amount }) {
  const index = month(tick);
  const row = (totals[index] ??= { income: 0, expenses: 0, assets: 0 });
  if (label.startsWith("Рейс")) row.expenses -= amount;
  else if (financing(label)) row.financing = (row.financing ?? 0) + amount;
  else if (label === interestLabel) row.interest = (row.interest ?? 0) - amount;
  else if (
    /^(Продажа|Покупка|Строительство|Перестройка|Модернизация|Расширение)/.test(
      label,
    )
  )
    row.assets += amount;
  else row.income += amount;
}
export function compact(game) {
  if (game.ledger.length < 2048) return;
  const totals = (game.months ??= {});
  for (const e of game.ledger.splice(1, 1024)) add(totals, e);
}
export function report(game) {
  const totals = structuredClone(game.months || {});
  for (const entry of game.ledger.slice(1)) add(totals, entry);
  return Object.entries(totals)
    .reverse()
    .map(([index, row]) => ({ month: +index, ...row }));
}
export function archivedBalance(game) {
  if (game.months === undefined) return 0;
  if (
    !game.months ||
    typeof game.months !== "object" ||
    Array.isArray(game.months)
  )
    throw Error("Повреждён архив");
  let sum = 0;
  for (const [key, row] of Object.entries(game.months)) {
    if (
      !/^\d+$/.test(key) ||
      String(+key) !== key ||
      +key < month(0) ||
      +key > month(game.tick) ||
      ![row.income, row.expenses, row.assets].every(Number.isSafeInteger) ||
      row.income < 0 ||
      row.expenses < 0 ||
      !Number.isSafeInteger(row.financing ?? 0) ||
      !Number.isSafeInteger(row.interest ?? 0) ||
      (row.interest ?? 0) < 0
    )
      throw Error("Повреждён финансовый отчёт");
    sum += row.income - row.expenses + row.assets;
    sum += (row.financing ?? 0) - (row.interest ?? 0);
  }
  return sum;
}

export function periodReport(rows, from, months) {
  const summary = { income: 0, expenses: 0, assets: 0 };
  for (const row of rows) {
    if (row.month < from || row.month >= from + months) continue;
    summary.income += row.income;
    summary.expenses += row.expenses;
    summary.assets += row.assets;
    for (const key of ["financing", "interest"])
      if (row[key]) summary[key] = (summary[key] ?? 0) + row[key];
  }
  return summary;
}
