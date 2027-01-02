import { cargoFor } from "./content.js";
import { market, orderValue, productsFor } from "./market.js";
import { roundTripCost, route } from "./sim.js";
import { $ } from "./ui.js";

const cash = (value) => `${value.toLocaleString("ru-RU")} руб.`;

export function offer(game, line, cache) {
  const from = game.sites[line.a],
    to = game.sites[line.b];
  const type = cargoFor(from.type);
  const key = `${line.b}:${type}`;
  const { open } = cache?.get(key) ?? market(game, line.b, type);
  cache?.set(key, { open });
  if (!open) return "Нет спроса · ожидание";
  const units = Math.min(open, line.capacity);
  const distance = Math.hypot(from.x - to.x, from.z - to.z);
  const revenue = orderValue(type, open, units, distance);
  const margin = revenue - roundTripCost(line);
  return `Спрос ${open} · за ${units} ед. ${cash(revenue)} · итог за круг ${margin > 0 ? "+" : ""}${cash(margin)}`;
}

export function marketPanel(game, dest, plan) {
  const panel = $("#market");
  if (!panel) return () => {};
  panel.innerHTML = `<b>Спрос города</b><p>Выберите товар для поставки. Цена — за первую единицу на единицу расстояния.</p>`;
  const rows = Object.entries(productsFor(game.sites)).map(
    ([type, product]) => {
      const source = game.sites.findIndex((s) => cargoFor(s.type) === type);
      const button = document.createElement("button");
      button.className = "market-route";
      button.dataset.product = type;
      button.title = `Проложить маршрут: ${game.sites[source].name} → ${game.sites[dest].name}`;
      button.onclick = () => {
        for (const mode of ["road", "rail"]) {
          try {
            route(game, source, dest, mode);
          } catch {
            continue;
          }
          return plan("new", source, dest, mode);
        }
        plan("road", source, dest);
      };
      const detail = document.createElement("small");
      panel.append(button, detail);
      let last;
      return () => {
        const { stock, inbound, open, daily, rate } = market(game, dest, type);
        const text = `Запас ${stock} · в пути ${inbound} · расход ${daily}/сут.`;
        const signature = `${text}|${open}|${rate}`;
        if (signature === last) return;
        last = signature;
        detail.textContent = text;
        button.innerHTML = `<b>${product.name} →</b><span>${open ? `${open} ед. · ${cash(rate)}` : "Нет спроса"}</span>`;
      };
    },
  );
  return () => rows.forEach((update) => update());
}
