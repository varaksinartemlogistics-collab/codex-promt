import {
  addPlatform,
  buildDepot,
  extendPlatforms,
  upgradeTerminal,
} from "./sim";
import { extensionCost } from "./consist";
import { depotCost, depotSpaces, depotUsed } from "./depots";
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
    ${site.depot ? `<p id="depot-status"></p>` : ""}
    ${
      rail && !site.depot
        ? `<button id="build-depot">Построить депо · ${money(depotCost)}</button>`
        : ""
    }
    ${
      rail && platforms(site) < maxPlatforms
        ? `<button id="add-platform">Добавить платформу · ${money(platformCost)}</button>`
        : ""
    }
    ${
      rail && !site.longPlatforms
        ? `<button id="extend-platforms">Удлинить платформы · ${money(extensionCost)}</button>`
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

  const extend = $("#extend-platforms");
  if (extend)
    extend.onclick = () => {
      try {
        extendPlatforms(game, index);
        rebuild();
        reopen();
        toast("Платформы удлинены: сюда входят составы до 5 вагонов");
      } catch (error) {
        toast(error.message);
      }
    };

  const depot = $("#build-depot");
  if (depot)
    depot.onclick = () => {
      try {
        buildDepot(game, index);
        rebuild();
        reopen();
        toast("Депо построено");
      } catch (error) {
        toast(error.message);
      }
    };

  let last, lastPlatforms, lastDepot;
  return () => {
    if (rail) {
      const now = platformStatus(game, index);
      const text = `${site.longPlatforms ? "Длинные платформы" : "Платформы"}: ${now.total} из ${maxPlatforms} · занято ${now.busy}, ждут платформу ${now.waiting}`;
      if (lastPlatforms !== text)
        $("#platform-status").textContent = lastPlatforms = text;
    }
    if (add) add.disabled = game.balance < platformCost;
    if (depot) depot.disabled = game.balance < depotCost;
    if (extend) extend.disabled = game.balance < extensionCost;
    if (site.depot) {
      const text = `Депо: занято ${depotUsed(game, index)} из ${depotSpaces}`;
      if (lastDepot !== text) $("#depot-status").textContent = lastDepot = text;
    }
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
