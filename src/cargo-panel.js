import {
  cargoTypes,
  handlingTime,
  writeOffBatch,
  yardBatches,
  yardCapacity,
  yardUsed,
} from "./cargo.js";
import { date } from "./clock.js";
import { $ } from "./ui.js";

const decimal = (n) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });

function step(game, [tick, event, ref]) {
  const place = game.sites[ref]?.name;
  const text = {
    load: "погружена на транспорт №" + ref,
    store: "выгружена на перегрузку: " + place,
    split: "отделена от партии №" + ref,
    merge: "объединена с партией №" + ref,
    deliver: "доставлена: " + place,
    writeoff: "списана: " + place,
  }[event];
  return date(tick) + " · " + text;
}

function position(game, batch) {
  if (batch.line !== undefined) return "В пути, транспорт №" + batch.line;
  if (batch.hub !== undefined)
    return (
      (batch.ready > game.tick ? "Обработка: " : "Ждёт вывоза: ") +
      game.sites[batch.hub].name
    );
  return batch.history.at(-1)?.[1] === "writeoff" ? "Списана" : "Доставлена";
}

function card(game, batch) {
  const type = cargoTypes[batch.type];
  return `<article class="batch"><b>№${batch.id} · ${type.name} · ${batch.units} ед.</b>
    <p>${game.sites[batch.origin].name} → ${game.sites[batch.dest].name}<br>${position(game, batch)}</p>
    <small>${decimal(batch.units * type.mass)} т · ${decimal(batch.units * type.volume)} м³ · ${type.kind} · ${batch.value.toLocaleString("ru-RU")} ₽<br>${batch.history.map((row) => step(game, row)).join("<br>")}</small></article>`;
}

// Every value shown comes from validated numbers and fixed names.
export function journal(game) {
  const { batches = [], log = [] } = game.cargo ?? {};
  const list = (rows, empty) =>
    rows.map((batch) => card(game, batch)).join("") || `<p>${empty}</p>`;
  return `<section><b>В работе</b>${list(batches, "Сейчас партий нет")}</section>
    <section><b>Последние завершённые</b>${list(log, "Пока нет")}</section>`;
}

export function yardPanel(game, index, plan, toast) {
  const panel = $("#yard");
  if (!panel) return () => {};
  let last, confirming;
  function draw() {
    const rows = yardBatches(game, index);
    const used = yardUsed(game, index);
    panel.hidden = !used;
    const key = [
      used,
      yardCapacity(game.sites[index]),
      confirming,
      ...rows.map((b) => [b.id, b.units, b.ready > game.tick].join()),
    ].join(";");
    if (key === last) return;
    last = key;
    panel.innerHTML =
      `<b>Перегрузка</b><p>Занято ${used}/${yardCapacity(game.sites[index])} · обработка ${Math.round(handlingTime(game.sites[index]) * 14.4)} мин</p>` +
      rows
        .map(
          (b) =>
            `<p>№${b.id} · ${cargoTypes[b.type].name} ${b.units} ед. → ${game.sites[b.dest].name}<br>${b.ready > game.tick ? "Обрабатывается" : "Готова к вывозу"}</p>
            <button data-onward="${b.id}">Вывезти</button><button data-writeoff="${b.id}">${confirming === b.id ? "Списать без оплаты?" : "Списать"}</button>`,
        )
        .join("");
    for (const batch of rows) {
      panel.querySelector(`[data-onward="${batch.id}"]`).onclick = () =>
        plan(index, batch.dest, { origin: batch.origin, dest: batch.dest });
      panel.querySelector(`[data-writeoff="${batch.id}"]`).onclick = () => {
        if (confirming !== batch.id) confirming = batch.id;
        else {
          try {
            writeOffBatch(game, batch.id);
          } catch (error) {
            toast(error.message);
          }
        }
        draw();
      };
    }
  }
  return draw;
}
