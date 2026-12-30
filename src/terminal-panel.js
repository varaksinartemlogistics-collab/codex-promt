import { upgradeTerminal } from "./sim";
import { terminalStatus, terminalUpgradeCost } from "./terminals";
import { $, money } from "./ui";

export function terminalPanel(game, index, reopen, toast) {
  const panel = $("#terminal");
  const site = game.sites[index];
  const modes = ["road", "rail"].filter((mode) =>
    game.links.some(
      (link) => link.mode === mode && (link.a === index || link.b === index),
    ),
  );
  panel.innerHTML = `<b>Терминал</b><div id="terminal-status"></div>
    ${
      modes.length && !site.terminalLevel
        ? `<button id="upgrade-terminal">Улучшить · ${money(terminalUpgradeCost)}</button>`
        : ""
    }`;
  const upgrade = $("#upgrade-terminal");
  if (upgrade)
    upgrade.onclick = () => {
      try {
        upgradeTerminal(game, index);
        reopen();
        toast("Терминал улучшен");
      } catch (error) {
        toast(error.message);
      }
    };

  let last;
  return () => {
    const status =
      modes
        .map((mode) => {
          const row = terminalStatus(game, index, mode);
          const label = mode === "road" ? "Авто" : "Поезда";
          const minutes = Math.round(row.interval * 14.4);
          return `<p>${label} · На остановке ${row.waiting}<br>Мин. интервал ${minutes} мин · ${row.delay ? "Занят" : "Свободен"}</p>`;
        })
        .join("") || "<p>Нет подъездных путей</p>";
    if (last !== status) $("#terminal-status").innerHTML = last = status;
    if (upgrade) upgrade.disabled = game.balance < terminalUpgradeCost;
  };
}
