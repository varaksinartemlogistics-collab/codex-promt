import { setSchedule, setTitle } from "./sim.js";
import { intervals, timetable, titleLimit } from "./schedule.js";
import { $ } from "./ui.js";

const names = {
  0: "По готовности",
  even: "Равномерно",
  25: "Не чаще раза в 6 ч",
  50: "Не чаще раза в 12 ч",
  100: "Не чаще раза в сутки",
  200: "Не чаще раза в 2 суток",
};

const decimal = (n) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
// 100 ticks are one day.
const span = (ticks) =>
  ticks < 200 ? Math.round(ticks * 0.24) + " ч" : decimal(ticks / 100) + " сут";

function summary(row) {
  const { line, count, cycle, actualCycle, target, headway, needed } = row;
  let advice = "";
  if (needed > count)
    advice = `<br>Чтобы выдерживать интервал, нужно машин: ${needed}`;
  else if (needed < count)
    advice = `<br>Для этого интервала хватит машин: ${needed}, остальные ждут`;
  return (
    `Машин: ${count} · оборот по расчёту ${span(cycle)}` +
    (actualCycle ? `, по факту ${span(actualCycle)}` : "") +
    (line.interval === "even" ? `<br>Выдерживается ${span(target)}` : "") +
    (headway === undefined
      ? ""
      : `<br>Последний интервал отправления: ${span(headway)}`) +
    `<br>Провозная способность до ${row.capacity} ед. в сутки в одну сторону` +
    advice
  );
}

// Markup holds only validated numbers and fixed names. A player's line title
// is set through the DOM, never as markup.
export function schedulePanel(root, game, toast) {
  let shown;
  const name = (i) => game.sites[i].name;
  const render = () => {
    const rows = timetable(game);
    const key = rows
      .map(({ fleet, line }) => [
        line.interval,
        line.title,
        ...fleet.map((l) => l.id),
      ])
      .join(";");
    if (key !== shown) {
      shown = key;
      root.innerHTML =
        rows
          .map(({ line }) => {
            const options = intervals
              .map(
                (value) =>
                  `<option value="${value}" ${value === (line.interval ?? 0) ? "selected" : ""}>${names[value]}</option>`,
              )
              .join("");
            return `<article class="batch"><b>${name(line.a)} → ${name(line.b)} · ${line.cargo} · ${line.mode === "road" ? "Авто" : "Поезд"}</b>
              <label>Название <input data-title="${line.id}" maxlength="${titleLimit}" placeholder="Без названия" aria-label="Название линии ${name(line.a)} → ${name(line.b)}"></label>
              <label>Отправление <select aria-label="Интервал линии ${name(line.a)} → ${name(line.b)}" data-interval="${line.id}">${options}</select></label>
              <p id="route${line.id}"></p></article>`;
          })
          .join("") || "<p>Линий пока нет.</p>";
      for (const input of root.querySelectorAll("[data-title]")) {
        const id = Number(input.dataset.title);
        input.value = rows.find(({ line }) => line.id === id).line.title ?? "";
        input.onchange = () => {
          try {
            setTitle(game, id, input.value);
          } catch (error) {
            toast(error.message);
          }
        };
      }
      for (const select of root.querySelectorAll("[data-interval]"))
        select.onchange = () => {
          const { value } = select;
          try {
            setSchedule(
              game,
              Number(select.dataset.interval),
              value === "even" ? value : Number(value),
            );
            render();
          } catch (error) {
            toast(error.message);
          }
        };
    }
    for (const row of rows) {
      const node = $("#route" + row.line.id);
      const html = summary(row);
      if (node.dataset.shown !== html) {
        node.dataset.shown = html;
        node.innerHTML = html;
      }
    }
  };
  return render;
}
