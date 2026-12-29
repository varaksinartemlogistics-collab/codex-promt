import test from "node:test";
import assert from "node:assert/strict";
import { report, month, periodReport } from "../src/finance.js";
test("June statement reconciles the reported session, quarter and archived May", () => {
  const may = month(0),
    june = may + 1;
  const game = {
    months: { [may]: { income: 2213078, expenses: 380302, assets: -4512963 } },
    ledger: [
      { tick: 0, label: "Стартовый капитал", amount: 5000000 },
      { tick: 3100, label: "Кирпич №2", amount: 6923210 },
      { tick: 3110, label: "Рейс №8", amount: -1189546 },
      { tick: 3120, label: "Покупка транспорта №8", amount: -1080000 },
    ],
  };
  const rows = report(game);
  const total = periodReport(rows, may - 1, 3);
  assert.deepEqual(periodReport(rows, june, 1), {
    income: 6923210,
    expenses: 1189546,
    assets: -1080000,
  });
  assert.deepEqual(periodReport(rows, june + 1, 1), {
    income: 0,
    expenses: 0,
    assets: 0,
  });
  assert.deepEqual(periodReport(rows, may - 4, 12), total);
  assert.equal(total.income - total.expenses, 7566440);
  assert.equal(5000000 + total.income - total.expenses + total.assets, 6973477);
});
