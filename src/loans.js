// One bank loan at a time, in integer roubles. A month is 30 game days counted
// from the day of borrowing, so charges never depend on the calendar.
export const loanAmounts = [1_000_000, 3_000_000, 5_000_000];
export const loanTerms = [12, 24];
export const loanPeriod = 3000;
export const interestPercent = 1;

export function interestOn(principal) {
  return Math.ceil((principal * interestPercent) / 100);
}

function share(loan) {
  return Math.ceil(loan.amount / loan.term);
}

export function instalment(loan) {
  return Math.min(loan.principal, share(loan));
}

// Early repayment pays the debt and the interest accrued since the last charge,
// so borrowing for less than a month is not free.
export function payoff(game) {
  const { principal, due } = game.loan;
  const elapsed = loanPeriod - (due - game.tick);
  const interest = Math.ceil((interestOn(principal) * elapsed) / loanPeriod);
  return { principal, interest, total: principal + interest };
}

export function validLoan(game) {
  const { loan } = game;
  if (loan === undefined) return true;
  return Boolean(
    loan &&
    loanAmounts.includes(loan.amount) &&
    loanTerms.includes(loan.term) &&
    Number.isSafeInteger(loan.principal) &&
    loan.principal > 0 &&
    loan.principal <= loan.amount &&
    (loan.amount - loan.principal) % share(loan) === 0 &&
    Number.isSafeInteger(loan.due) &&
    loan.due > game.tick &&
    loan.due - game.tick <= loanPeriod,
  );
}
