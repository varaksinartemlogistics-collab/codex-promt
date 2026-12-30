import test from "node:test";
import assert from "node:assert/strict";
import { newGame, repayLoan, step, takeLoan, validate } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { report } from "../src/finance.js";
import { interestOn, loanPeriod, payoff } from "../src/loans.js";

const capital = 5_000_000;
const run = (game, ticks) => {
  for (let i = 0; i < ticks; i++) step(game);
};
const operating = (game) =>
  report(game).reduce((n, r) => n + r.income - r.expenses, 0);

test("borrowed money is not income and only one loan can be active", () => {
  const game = newGame(1950);
  takeLoan(game, 3_000_000, 12);
  assert.equal(game.balance, capital + 3_000_000);
  assert.equal(operating(game), 0);
  assert.throws(() => takeLoan(game, 1_000_000, 12), /действующий/);
  assert.throws(() => takeLoan(newGame(), 2_000_000, 12), /нет/);
  assert.throws(() => takeLoan(newGame(), 1_000_000, 6), /нет/);
  validate(game);
});

test("monthly charges repay the loan exactly over its term", () => {
  for (const [amount, term] of [
    [1_000_000, 12],
    [5_000_000, 24],
  ]) {
    const game = newGame(1950);
    takeLoan(game, amount, term);
    run(game, loanPeriod - 1);
    assert.equal(game.balance, capital + amount);
    run(game, 1);
    const share = Math.ceil(amount / term);
    assert.equal(game.loan.principal, amount - share);
    assert.equal(game.balance, capital + amount - share - interestOn(amount));
    run(game, loanPeriod * (term - 1));
    assert.equal(game.loan, undefined);
    let interest = 0;
    for (let i = 0; i < term; i++) interest += interestOn(amount - i * share);
    assert.equal(game.balance, capital - interest);
    assert.equal(operating(game), 0);
    validate(game);
  }
});

test("early repayment pays accrued interest only", () => {
  const game = newGame(1950);
  takeLoan(game, 1_000_000, 12);
  run(game, loanPeriod / 2);
  assert.deepEqual(payoff(game), {
    principal: 1_000_000,
    interest: 5_000,
    total: 1_005_000,
  });
  repayLoan(game);
  assert.equal(game.balance, capital - 5_000);
  assert.throws(() => repayLoan(game), /нет/);
  validate(game);
});

test("early repayment is refused without the money", () => {
  const game = newGame(1950);
  takeLoan(game, 1_000_000, 12);
  run(game, 100);
  game.balance = 0;
  assert.throws(() => repayLoan(game), /Недостаточно/);
  assert.equal(game.loan.principal, 1_000_000);
});

test("a loan survives save and load and continues identically", () => {
  const game = newGame(1950);
  takeLoan(game, 3_000_000, 24);
  run(game, loanPeriod + 17);
  const copy = decode(encode(game));
  run(game, loanPeriod * 3);
  run(copy, loanPeriod * 3);
  assert.deepEqual(copy, game);
});

test("a debt that disagrees with the journal is rejected", () => {
  for (const damage of [
    (g) => delete g.loan,
    (g) => (g.loan.principal -= 1),
    (g) => (g.loan.due = g.tick),
    (g) => (g.loan.term = 36),
  ]) {
    const game = newGame(1950);
    takeLoan(game, 1_000_000, 12);
    damage(game);
    assert.throws(() => validate(game));
  }
});

test("archived months keep the debt and balance reconciled", () => {
  const game = newGame(1950);
  for (let i = 0; i < 1100; i++) {
    takeLoan(game, 1_000_000, 12);
    step(game);
    repayLoan(game);
  }
  takeLoan(game, 5_000_000, 24);
  assert.ok(game.months);
  assert.ok(game.ledger.length < 2048);
  const copy = decode(encode(game));
  assert.equal(copy.loan.principal, 5_000_000);
  assert.equal(operating(copy), 0);
});
