import { date } from "./clock.js";
import {
  instalment,
  interestOn,
  loanAmounts,
  loanTerms,
  payoff,
} from "./loans.js";
import { repayLoan, takeLoan } from "./sim.js";
import { money } from "./ui.js";

export function loanPanel(root, game, toast) {
  let term = loanTerms[0],
    shown;
  const act = (action) => {
    try {
      action();
    } catch (error) {
      toast(error.message);
    }
    shown = null;
    refresh();
  };
  function offers() {
    const rows = loanAmounts
      .map((amount) => {
        const first =
          instalment({ amount, term, principal: amount }) + interestOn(amount);
        return `<button data-loan="${amount}">Взять ${money(amount)}<small>первый платёж ${money(first)}</small></button>`;
      })
      .join("");
    root.innerHTML = `<b>Банк</b><p>1% в месяц на остаток долга. Один кредит одновременно.</p>
      <label>Срок <select id="loan-term">${loanTerms.map((n) => `<option value="${n}" ${n === term ? "selected" : ""}>${n} мес.</option>`).join("")}</select></label>${rows}`;
    root.querySelector("#loan-term").onchange = (event) => {
      term = Number(event.target.value);
      shown = null;
      refresh();
    };
    for (const button of root.querySelectorAll("[data-loan]"))
      button.onclick = () =>
        act(() => takeLoan(game, Number(button.dataset.loan), term));
  }
  function active() {
    const { principal, due } = game.loan;
    root.innerHTML = `<b>Банк</b><p>Долг ${money(principal)}<br>Платёж ${money(instalment(game.loan) + interestOn(principal))} · ${date(due)}</p><button id="repay"></button>`;
    root.querySelector("#repay").onclick = () => act(() => repayLoan(game));
  }
  function refresh() {
    const { loan } = game;
    const key = loan ? `${loan.principal}:${loan.due}` : "offers";
    if (key !== shown) {
      shown = key;
      if (loan) active();
      else offers();
    }
    if (!loan) return;
    const button = root.querySelector("#repay");
    const { total } = payoff(game);
    const label = "Погасить досрочно · " + money(total);
    if (button.textContent !== label) button.textContent = label;
    button.disabled = game.balance < total;
  }
  refresh();
  return refresh;
}
