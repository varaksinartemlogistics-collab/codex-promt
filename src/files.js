import { scenarios } from "./content.js";
import { list, load, save, encode, decode } from "./storage";
import { $ } from "./ui";
import { date } from "./clock";
import { newGame } from "./sim";
import { mapSizes } from "./maps.js";
export function library({ g, openPanel, replace, toast }) {
  const primary = ["auto", "1", "2", "3"];
  return async function files() {
    const sizes = Object.entries(mapSizes)
      .map(
        ([id, { label }]) =>
          `<option value="${id}"${id === (g.size ?? "classic") ? " selected" : ""}>${label}</option>`,
      )
      .join("");
    const scenarioOptions = [{ id: "", name: "Долина" }, ...scenarios]
      .map(
        ({ id, name }) =>
          `<option value="${id}"${id === (g.scenario ?? "") ? " selected" : ""}>${name}</option>`,
      )
      .join("");
    openPanel(
      "Мои игры",
      `<div id="slots"></div><section>
 <button id="export">Экспорт файла</button><button id="import">Импорт</button><input id="upload" type="file" accept=".json" hidden>
 </section><section><p>Новая игра · номер карты</p><input type="number" step="1" id="seed" value="${Math.floor(Math.random() * 1e6)}"><label>Размер карты <select id="map-size">${sizes}</select></label><label>Сценарий <select id="scenario">${scenarioOptions}</select></label><button id="start" class="primary">Начать</button></section>
 <p>Перед сменой карты текущая игра сохраняется в автослот. Для долгого хранения используйте отдельный слот или экспорт.</p>`,
    );
    const slots = $("#slots");
    const safe = (fn) => async () => {
      try {
        await fn();
      } catch (err) {
        toast(err.message);
      }
    };
    async function switchTo(game) {
      await save("auto", g);
      await save("auto", game);
      replace(game);
      toast("Карта №" + g.seed + " открыта");
    }
    $("#start").onclick = safe(() =>
      switchTo(
        newGame($("#seed").valueAsNumber, {
          size: $("#map-size").value,
          scenario: $("#scenario").value || undefined,
        }),
      ),
    );
    $("#export").onclick = safe(() => {
      const a = document.createElement("a");
      a.download = "empire-" + g.seed + "-" + g.tick + ".json";
      a.href = URL.createObjectURL(
        new Blob([encode(g)], { type: "application/json" }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });
    $("#import").onclick = () => $("#upload").click();
    $("#upload").onchange = safe(async () => {
      const f = $("#upload").files[0];
      if (f) await switchTo(decode(await f.text()));
    });
    try {
      const saved = await list();
      for (const slot of [
        ...primary,
        ...saved.map((s) => s.slot).filter((s) => s.includes(".bak")),
      ]) {
        const data = saved.find((s) => s.slot === slot);
        const row = document.createElement("section");
        row.innerHTML = `<b>${slot.replace("auto", "Авто").replace(".bak", " · копия")} · ${data ? date(data.tick) + " · №" + data.seed : "пусто"}</b><br/>`;
        if (primary.slice(1).includes(slot)) {
          const write = document.createElement("button");
          write.textContent = "Сохранить";
          write.id = "save" + slot;
          write.onclick = safe(async () => {
            await save(slot, g);
            toast("Сохранено в слот " + slot);
            if (slots.isConnected) files();
          });
          row.append(write);
        }
        if (data) {
          const read = document.createElement("button");
          read.textContent = "Загрузить";
          read.id = "load" + slot;
          read.onclick = safe(async () => switchTo(await load(slot)));
          row.append(read);
        }
        slots.append(row);
      }
    } catch (err) {
      toast(err.message);
    }
  };
}
