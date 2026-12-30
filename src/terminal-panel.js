import { addPlatform, upgradeTerminal } from "./sim";
import {
  maxPlatforms,
  platformCost,
  platforms,
  platformStatus,
} from "./platforms";
import { terminalStatus, terminalUpgradeCost } from "./terminals";
import { $, money } from "./ui";

export function terminalPanel(game, index, reopen, toast, rebuild) {
  const panel = $("#terminal");
  const site = game.sites[index];
  const modes = ["road", "rail"].filter((mode) =>
    game.links.some(
      (link) => link.mode === mode && (link.a === index || link.b === index),
    ),
  );
  const rail = modes.includes("rail");
  panel.innerHTML = `<b>Терминал</b><div id="terminal-status"></div>
    ${rail ? `<p id="platform-status"></p>` : ""}
    ${
      rail && platforms(site) < maxPlatforms
        ? `<button id="add-platform">Добавить платформу · ${money(platformCost)}</button>`
        : ""
    }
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

  const add = $("#add-platform");
  if (add)
    add.onclick = () => {
      try {
        addPlatform(game, index);
        rebuild();
        reopen();
        toast("Платформа построена");
      } catch (error) {
        toast(error.message);
      }
    };

  let last, lastPlatforms;
  return () => {
    if (rail) {
      const now = platformStatus(game, index);
      const text = `Платформы: ${now.total} из ${maxPlatforms} · занято ${now.busy}, ждут платформу ${now.waiting}`;
      if (lastPlatforms !== text)
        $("#platform-status").textContent = lastPlatforms = text;
    }
    if (add) add.disabled = game.balance < platformCost;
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
