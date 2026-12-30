import { month, monthName, report, periodReport } from "./finance.js";
import { money } from "./ui.js";

function row(label, value, emphasize = false, signed = true) {
  const tone = signed && value ? (value > 0 ? "gain" : "loss") : "";
  return `<div class="entry ${emphasize ? "subtotal" : ""}"><span>${label}</span><b class="${tone}">${signed && value > 0 ? "+" : ""}${money(value)}</b></div>`;
}

function period(index, span) {
  const y = Math.floor(index / 12),
    m = index % 12;
  if (span === 12) return y + " год";
  if (span === 3) return Math.floor(m / 3) + 1 + " квартал " + y;
  return monthName(index);
}

export function statement(root, g) {
  let span = 1,
    selected = null,
    lastEntry,
    lastMonth;
  root.innerHTML = `
    <div id="totals"></div>
    <div id="periods">
      <button data-period="1" class="active">Месяц</button>
      <button data-period="3">Квартал</button>
      <button data-period="12">Год</button>
    </div>
    <div class="timeline">
      <button id="earlier" aria-label="Предыдущий период">‹</button>
      <strong id="period"></strong>
      <button id="later" aria-label="Следующий период">›</button>
    </div>
    <div id="figures"></div>
    <details><summary>Последние операции</summary><div id="postings"></div></details>`;
  const el = (selector) => root.querySelector(selector);
  const current = () => Math.floor(month(g.tick) / span) * span;
  function refresh(force = false) {
    if (!force && lastEntry === g.ledger.at(-1) && lastMonth === month(g.tick))
      return;
    lastEntry = g.ledger.at(-1);
    lastMonth = month(g.tick);
    const rows = report(g);
    const all = rows.reduce((n, r) => n + r.income - r.expenses, 0);
    const capital = g.ledger[0].amount;
    const interest = rows.reduce((n, r) => n + (r.interest ?? 0), 0);
    const debt = rows.reduce((n, r) => n + (r.financing ?? 0), 0);
    el("#totals").innerHTML =
      row("Стартовый капитал", capital, false, false) +
      row("Прибыль от перевозок", all) +
      (interest ? row("Проценты по кредиту", -interest) : "") +
      (debt ? row("Заёмные средства", debt, false, false) : "") +
      row("Стройки и техника", g.balance - capital - all + interest - debt) +
      row("Баланс", g.balance, true, false);
    const from = selected ?? current();
    el("#earlier").disabled = from <= month(0);
    el("#later").disabled = from >= current();
    el("#period").textContent = period(from, span);
    const {
      income,
      expenses,
      assets,
      financing = 0,
      interest: paid = 0,
    } = periodReport(rows, from, span);
    el("#figures").innerHTML =
      row("Выручка", income) +
      row("Расходы на рейсы", expenses ? -expenses : 0) +
      row("Прибыль от перевозок", income - expenses, true) +
      row("Стройки и техника", assets) +
      (paid ? row("Проценты по кредиту", -paid) : "") +
      (financing ? row("Кредит: получено и погашено", financing) : "") +
      row(
        "Изменение баланса",
        income - expenses + assets + financing - paid,
        true,
      );
    el("#postings").innerHTML = g.ledger
      .slice(-15)
      .reverse()
      .map((e) => row(e.label, e.amount))
      .join("");
  }
  for (const button of root.querySelectorAll("[data-period]")) {
    button.onclick = () => {
      el("#periods .active").classList.remove("active");
      button.classList.add("active");
      span = Number(button.dataset.period);
      selected = null;
      refresh(true);
    };
  }
  el("#earlier").onclick = () => {
    selected = (selected ?? current()) - span;
    refresh(true);
  };
  el("#later").onclick = () => {
    selected = selected + span >= current() ? null : selected + span;
    refresh(true);
  };
  return refresh;
}
