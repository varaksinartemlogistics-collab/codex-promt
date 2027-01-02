import { cargo } from "./content.js";
import { upgradeWarehouse, warehouseStatus } from "./sim";
import { $, money } from "./ui";

export function warehousePanel(game, index, changed, toast) {
  const panel = $("#warehouse");
  if (!panel) return () => {};
  const initial = warehouseStatus(game, index);
  const cost = initial.upgradeCost;
  panel.innerHTML = `<b>Склады</b><div id="warehouse-status"></div>
    ${cost === null ? "" : `<button id="upgrade-warehouse">Расширить на 80 ед. · ${money(cost)}</button>`}`;
  const button = $("#upgrade-warehouse");
  if (button)
    button.onclick = () => {
      try {
        upgradeWarehouse(game, index);
        changed();
        toast("Склад расширен");
      } catch (error) {
        toast(error.message);
      }
    };

  let last;
  return () => {
    const { capacity, stock, receiving, input, inbound, materials } =
      warehouseStatus(game, index);
    const output = `<p>Готовая продукция · ${stock}/${capacity}</p>`;
    const incoming = receiving
      ? `<p>Сырьё · ${input}/${capacity}<br>Зарезервировано под грузы в пути · ${inbound}<br>Свободно под сырьё · ${capacity - input - inbound}</p>`
      : "";
    const detail =
      materials.length > 1
        ? materials
            .map(
              ({ type, stock, inbound, capacity }) =>
                `<p>${cargo[type].name} · ${stock}/${capacity} ед. · в пути ${inbound}</p>`,
            )
            .join("")
        : "";
    const status = output + incoming + detail;
    if (last !== status) $("#warehouse-status").innerHTML = last = status;
    if (button) button.disabled = game.balance < cost;
  };
}
