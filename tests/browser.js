import { readFileSync, writeFileSync } from "node:fs";
import {
  addVehicle,
  build,
  buildSecondTrack,
  buy,
  demolish,
  insertJunction,
  newGame,
  setLoadingLimit,
  setPriority,
  step,
} from "../src/sim.js";
import { addJunction } from "../src/junctions.js";
import { blockWait } from "../src/blocks.js";
import { leavesPartial } from "../src/load-wait.js";
import { encode } from "../src/storage.js";
import { chromium } from "playwright";
import { preview } from "vite";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  await page.goto(
    server.resolvedUrls.local[0] + (process.env.HIGH ? "" : "?low"),
  );
  await page.locator("#pause").dispatchEvent("click");
  await page.screenshot({ path: "artifacts/game.png" });
  await page.locator('[data-site="2"]').click();
  await page
    .locator("#info")
    .getByText(/Кирпич/)
    .waitFor();
  assert.match(await page.locator("#warehouse-status").textContent(), /0\/120/);
  await page.locator("#upgrade-warehouse").click();
  assert.match(await page.locator("#warehouse-status").textContent(), /0\/200/);
  await page.screenshot({ path: "artifacts/warehouse.png" });
  await page.locator("#close").click();
  await page.locator("#mini").click();
  await page.locator("#home").click();
  await page.locator('[data-site="0"]').click();
  assert.match(await page.locator("#terminal-status").textContent(), /317 мин/);
  await page.locator("#upgrade-terminal").click();
  assert.match(await page.locator("#terminal-status").textContent(), /144 мин/);
  await page.screenshot({ path: "artifacts/terminal.png" });
  await page.locator('[data-product="mill"]').click();
  assert.match(
    await page.locator("#cargo").textContent(),
    /Мука.*Спрос 48.*за 8 ед\..*итог за круг \+/,
  );
  await page.screenshot({ path: "artifacts/offer.png" });
  await page.locator("#cancel").click();
  await page.locator("#rail").click();
  await page.locator('[data-site="1"]').click();
  await page.locator('[data-site="2"]').click();
  await page.locator("#preview").waitFor();
  const straight = await page.locator("#confirm").textContent();
  await page.locator("#bend").fill("24");
  assert.notEqual(await page.locator("#confirm").textContent(), straight);
  await page.locator("#cancel").click();
  await page.locator("#preview").waitFor({ state: "hidden" });
  const click = async (selector) => {
    console.log(selector);
    if (selector === "#files" || selector === "#pause")
      await page.waitForFunction(
        (id) => typeof document.querySelector(id)?.onclick === "function",
        selector,
      );
    return page.locator(selector).dispatchEvent("click");
  };
  const uploadSave = (file) =>
    page.locator("#upload").setInputFiles({
      name: file.split("/").at(-1),
      mimeType: "application/json",
      buffer: readFileSync(file),
    });

  await click("#rail");
  await click('[data-site="3"]');
  await click('[data-site="0"]');
  const bypass = await page.locator("#bend").inputValue();
  assert.notEqual(bypass, "0");
  await page.locator("#bend").fill("0");
  assert.equal(await page.locator("#confirm").isDisabled(), true);
  await page.screenshot({ path: "artifacts/conflict.png" });
  await click("#autoBend");
  assert.equal(await page.locator("#bend").inputValue(), bypass);
  assert.equal(await page.locator("#confirm").isEnabled(), true);
  await click("#cancel");
  await click("#new");
  await click("#byRoad");
  await click('[data-site="0"]');
  await click('[data-site="5"]');
  assert.equal(await page.locator("#confirm").isDisabled(), true);
  await click("#swap");
  assert.match(await page.locator("#cargo").textContent(), /Мука/);
  assert.equal(await page.locator("#confirm").isEnabled(), true);
  await click("#byRail");
  assert.equal(await page.locator("#confirm").isDisabled(), true);
  await click("#cancel");
  for (let i = 0; i < 3; i++) {
    await click("#goal");
    if (i === 0) await page.locator("#bend").fill("13");
    if (i < 2) await click("#confirm");
    await click("#confirm");
    await page
      .locator("#goal")
      .getByText(i + 1 + "/3", { exact: false })
      .waitFor();
  }
  await click("#fleet");
  assert.equal(await page.locator("section").count(), 3);
  await click("#close");
  await click("#infra");
  await page
    .locator("#segment-actions")
    .getByText(/используется линиями/)
    .waitFor();
  assert.equal(await page.locator("#demolish").count(), 0);
  await page.locator("#segment").selectOption("1");
  await page.locator("#rebuild-bend").fill("13");
  assert.equal(await page.locator("#rebuild").isEnabled(), true);
  await click("#rebuild");
  await page.getByText("Участок перестроен", { exact: true }).waitFor();
  await click("#demolish");
  await click("#cancel-demolish");
  assert.equal(await page.locator("#segment option").count(), 7);
  await click("#demolish");
  await click("#confirm-demolish");
  assert.equal(await page.locator("#segment option").count(), 6);
  await page.getByText("Участок снесён", { exact: true }).waitFor();
  await click("#close");
  await click("#files");
  await click("#save1");
  await page.locator("#load1").waitFor();
  await click("#close");
  await click('[data-speed="8"]');
  await page.waitForFunction(
    () => document.querySelector("#goal").textContent.includes("запущена"),
    null,
    { timeout: 90000 },
  );
  await click("#pause");
  await page.screenshot({ path: "artifacts/network.png" });
  // Platforms: build one at the first station with a railway.
  for (let i = 0; ; i++) {
    assert.ok(i < 9, "no railway station");
    await click(`[data-site="${i}"]`);
    if (await page.locator("#add-platform").count()) break;
  }
  await click("#add-platform");
  await page.getByText("Платформа построена", { exact: true }).waitFor();
  assert.match(await page.locator("#platform-status").textContent(), /2 из 4/);
  await click("#focus");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "artifacts/platforms.png" });
  await click("#close");
  await click('[data-site="0"]');
  await page
    .locator("#market")
    .getByText(/Запас [1-9]/)
    .first()
    .waitFor();
  const demand = await page.locator("#market").textContent();
  await page.screenshot({ path: "artifacts/market.png" });
  await click("#files");
  await click("#save2");
  await page.locator("#load2").waitFor();
  await click("#load2");
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator("#pause.active").waitFor();
  await click('[data-site="0"]');
  assert.equal(await page.locator("#market").textContent(), demand);
  await click("#close");
  await page.locator("#goal").hover();
  assert.match(
    await page
      .locator("#goal")
      .evaluate((el) => getComputedStyle(el).backgroundImage),
    /gradient/,
  );
  await click("#stats");
  assert.equal(
    await page.locator("#totals .subtotal b").textContent(),
    await page.locator("#balance").textContent(),
  );
  await click('[data-period="3"]');
  assert.match(await page.locator("#period").textContent(), /квартал/);
  await click('[data-period="12"]');
  assert.match(await page.locator("#period").textContent(), /1950/);
  await click("#close");
  await click("#files");
  await click("#load1");
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator("#pause.active").waitFor();
  await page.locator("#fleet").click();
  assert.equal(await page.locator("section").count(), 3);
  await click('[data-site="2"]');
  assert.match(await page.locator("#warehouse-status").textContent(), /\/200/);
  await click("#close");
  await click("#rail");
  await click('[data-site="6"]');
  await click('[data-site="3"]');
  await page.locator("#bend").fill("-12");
  assert.match(
    await page.locator("#distance").textContent(),
    /Под вырубку — [1-9]/,
  );
  await click("#confirm");
  await click("#confirm");
  await click("#new");
  await click("#byRail");
  await click('[data-site="3"]');
  await click('[data-site="6"]');
  await click("#confirm");
  await click("#fleet");
  assert.equal(await page.locator("section").count(), 5);
  await click('[data-speed="1"]');
  await page
    .locator("#panel")
    .getByText(/Путь занят/)
    .first()
    .waitFor({ state: "attached" });
  await click("#pause");
  await page.screenshot({ path: "artifacts/rail.png" });
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#road");
  await click('[data-site="1"]');
  await click("#place-node");
  await page.mouse.click(354, 409);
  await page.locator('[data-site="9"]').waitFor();
  await click("#confirm");
  await click('[data-site="2"]');
  await click("#confirm");
  await click("#new");
  await click('[data-site="1"]');
  await click('[data-site="2"]');
  await click("#confirm");
  await click("#fleet");
  assert.match(
    await page.locator("#panel section").first().textContent(),
    /Узел 1/,
  );
  await page.screenshot({ path: "artifacts/junction.png" });
  await page.locator('[data-loading="1"]').selectOption("50");
  await click('[data-duplicate="1"]');
  assert.equal(await page.locator('[data-loading="2"]').inputValue(), "50");
  await page.screenshot({ path: "artifacts/loading.png" });
  await click("#files");
  await click("#save1");
  await page.locator("#load1").waitFor();
  await click("#load1");
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator('[data-site="9"]').waitFor();
  await click("#fleet");
  assert.match(
    await page.locator("#panel section").first().textContent(),
    /Узел 1/,
  );
  assert.equal(await page.locator('[data-loading="2"]').inputValue(), "50");
  await click("#funds");
  await click('[data-loan="1000000"]');
  assert.match(await page.locator("#loan").textContent(), /Долг 1.000.000/);
  await page
    .locator("#totals")
    .getByText("Заёмные средства")
    .waitFor({ state: "attached" });
  await page.screenshot({ path: "artifacts/loan.png" });
  await click("#repay");
  await page.locator('[data-loan="5000000"]').waitFor();
  // Transhipment: quarry to the town by road, then on to the brick works.
  await click("#close");
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  for (const [from, to] of [
    [1, 0],
    [0, 2],
  ]) {
    await click("#road");
    await click(`[data-site="${from}"]`);
    await click(`[data-site="${to}"]`);
    // The town to works road already exists on a new map.
    if (await page.locator("#confirm").isEnabled()) await click("#confirm");
  }
  await click("#new");
  await click('[data-site="1"]');
  await click('[data-site="0"]');
  await page
    .locator("#via")
    .selectOption({ label: "Перегрузка → Кирпичный завод" });
  assert.match(
    await page.locator("#cargo").textContent(),
    /оплата после вывоза/,
  );
  await click("#confirm");
  // The second leg is offered at once.
  assert.match(
    await page.locator("#via option:checked").textContent(),
    /Вывезти: Камень/,
  );
  await page.screenshot({ path: "artifacts/transfer.png" });
  // Let the cargo pile up first, then send it on from the hub's own panel.
  await click("#cancel");
  await click('[data-speed="8"]');
  await click('[data-site="0"]');
  await page
    .locator("#yard")
    .getByText(/Готова к вывозу/)
    .first()
    .waitFor({ timeout: 90000 });
  await click("#pause");
  await page.screenshot({ path: "artifacts/yard.png" });
  await page
    .locator("#yard button[data-onward]")
    .first()
    .dispatchEvent("click");
  await click("#confirm");
  await click("#fleet");
  assert.equal(await page.locator("#panel section").count(), 2);
  await click('[data-speed="8"]');
  await page
    .locator("#panel")
    .getByText(/Вывоз с перегрузки/)
    .waitFor();
  await page
    .locator("#panel section")
    .nth(1)
    .getByText(/Партия №/)
    .waitFor();
  await page.screenshot({ path: "artifacts/transfer-fleet.png" });
  await click("#batches");
  await page
    .locator("#journal")
    .getByText(/доставлена: Кирпичный завод/)
    .first()
    .waitFor({ timeout: 90000 });
  await click("#pause");
  await page.screenshot({ path: "artifacts/batches.png" });
  // Passing siding: a node on a new railway, then two opposing trains.
  await click("#close");
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#rail");
  await click('[data-site="0"]');
  await click("#place-node");
  await page.mouse.click(815, 433);
  await page.locator('[data-site="9"]').waitFor();
  await click("#confirm");
  await click('[data-site="6"]');
  await click("#confirm");
  await click("#cancel");
  await click('[data-site="9"]');
  await click("#siding");
  assert.match(await page.locator("#panel").textContent(), /Разъезд · Узел 1/);
  assert.equal(await page.locator("#extend-node").count(), 0);
  await click("#close");
  for (const [from, to] of [
    [0, 6],
    [6, 0],
  ]) {
    await click("#new");
    await click("#byRail");
    await click(`[data-site="${from}"]`);
    await click(`[data-site="${to}"]`);
    await click("#confirm");
  }
  await click("#fleet");
  await click('[data-speed="1"]');
  await page
    .locator("#panel")
    .getByText(/Ждёт на разъезде · Узел 1/)
    .first()
    .waitFor({ state: "attached", timeout: 90000 });
  await click("#pause");
  await click("#close");
  for (let i = 0; i < 4; i++) await click("#plus");
  await page.screenshot({ path: "artifacts/siding.png" });
  // A siding cut into a track that already carries a train.
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#rail");
  await click('[data-site="0"]');
  await click('[data-site="6"]');
  await click("#confirm");
  await click("#confirm");
  await click('[data-speed="2"]');
  await page.waitForTimeout(1500);
  await click("#pause");
  await click("#infra");
  await page.locator("#segment").selectOption("5");
  await page
    .locator("#splice-box")
    .getByText(/Поезда можно не снимать/)
    .waitFor();
  await page.screenshot({ path: "artifacts/splice-choose.png" });
  await click("#splice");
  await page.getByText("Разъезд построен", { exact: true }).waitFor();
  assert.equal(await page.locator("#segment option").count(), 7);
  await click("#fleet");
  assert.match(await page.locator("#panel section").textContent(), /Узел 1/);
  await click("#close");
  await page.screenshot({ path: "artifacts/splice.png" });
  // A node cut into the middle of a road, and a branch from it.
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#infra");
  await page.locator("#segment").selectOption("1");
  await page
    .locator("#splice-box")
    .getByText(/Машины можно не снимать/)
    .waitFor();
  assert.equal(await page.locator("#splice").count(), 0);
  await click("#splice-node");
  await page
    .getByText("Узел построен: от него можно вести новый участок", {
      exact: true,
    })
    .waitFor();
  assert.equal(await page.locator("#segment option").count(), 6);
  await click("#close");
  await click("#road");
  await click('[data-site="9"]');
  await click('[data-site="3"]');
  await click("#confirm");
  await click("#infra");
  assert.equal(await page.locator("#segment option").count(), 7);
  await click("#close");
  await page.screenshot({ path: "artifacts/splice-road.png" });
  // A timetable for two trucks on one route.
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#new");
  await click("#byRoad");
  await click('[data-site="0"]');
  await click('[data-site="3"]');
  await click("#confirm");
  await click("#fleet");
  await click("[data-duplicate]");
  await click("#schedules");
  assert.equal(await page.locator("#timetable article").count(), 1);
  await page.locator("[data-interval]").selectOption("200");
  await page.locator("[data-title]").fill("<b>Камень</b>");
  await page.locator("[data-title]").press("Tab");
  await click("#close");
  await click("#fleet");
  await click("#schedules");
  assert.equal(
    await page.locator("[data-title]").inputValue(),
    "<b>Камень</b>",
  );
  await page
    .locator("#timetable")
    .getByText(/Машин: 2 · оборот по расчёту/)
    .waitFor();
  await click('[data-speed="8"]');
  await page
    .locator("#timetable")
    .getByText(/Последний интервал отправления: 2 сут/)
    .waitFor({ timeout: 90000 });
  await click("#pause");
  await page.screenshot({ path: "artifacts/schedule.png" });
  await click("#close");
  await click("#fleet");
  await click('[data-speed="2"]');
  await page
    .locator("#panel")
    .getByText(/Ждёт по расписанию/)
    .first()
    .waitFor({ state: "attached", timeout: 90000 });
  await click("#pause");
  await click("#close");
  // A depot: send a train in, then bring it out again.
  await click("#files");
  await page.locator("#seed").fill("1950");
  await click("#start");
  await page.getByText("Карта №1950 открыта", { exact: true }).waitFor();
  await click("#rail");
  await click('[data-site="0"]');
  await click('[data-site="3"]');
  await click("#confirm");
  await click("#confirm");
  await click("#close");
  await click('[data-site="0"]');
  await click("#build-depot");
  await page.getByText("Депо: занято 0 из 4").waitFor();
  await click("#fleet");
  await click("[data-depot]");
  await page
    .locator("#panel")
    .getByText(/В депо ·|идёт в депо/)
    .waitFor();
  await click('[data-speed="8"]');
  await page
    .locator("#panel")
    .getByText(/В депо ·/)
    .waitFor({ timeout: 90000 });
  await click("#pause");
  await page.screenshot({ path: "artifacts/depot-fleet.png" });
  await click("#close");
  await click('[data-site="0"]');
  await page.getByText("Депо: занято 1 из 4").waitFor();
  await click("#focus");
  await click("#close");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "artifacts/depot.png" });
  await click("#fleet");
  await page.getByRole("button", { name: "Вывести из депо" }).waitFor();
  await click("[data-depot]");
  await page.getByRole("button", { name: "В депо", exact: true }).waitFor();
  await click("#close");
  // Long platforms at both ends, then a five-wagon train.
  await click("#fleet");
  assert.equal(
    await page.locator('[data-wagons] option[value="5"]').isDisabled(),
    true,
  );
  await click("#close");
  for (const site of [0, 3]) {
    await click(`[data-site="${site}"]`);
    await click("#extend-platforms");
    await page.getByText(/Длинные платформы: 1 из 4/).waitFor();
    await click("#close");
  }
  await click("#fleet");
  await page.locator("[data-wagons]").selectOption("5");
  await page
    .locator("#panel")
    .getByText(/\/60 ·/)
    .waitFor();
  await page.screenshot({ path: "artifacts/consist-fleet.png" });
  await click("[data-watch]");
  await click('[data-speed="2"]');
  await page.waitForTimeout(2500);
  await click("#pause");
  await page.screenshot({ path: "artifacts/long-train.png" });
  // Assign the route a platform of its own.
  await click('[data-site="0"]');
  await click("#add-platform");
  await click("#close");
  await click("#fleet");
  await click("#schedules");
  await page.locator("[data-berth]").selectOption("2");
  assert.equal(await page.locator("[data-berth]").inputValue(), "2");
  await page.screenshot({ path: "artifacts/berth.png" });
  await click("#close");
  await click("#fleet");
  await click('[data-speed="8"]');
  await page
    .locator("#panel")
    .getByText(/платформа 2 ·/)
    .waitFor({ state: "attached", timeout: 90000 });
  await click("#pause");
  await click("#close");
  // Load wait by default and the hint: the quarry route waits from the start,
  // the brick route was switched to "as ready" and leaves with a partial load.
  const partial = newGame(1950);
  for (const [a, b] of [
    [1, 2],
    [2, 0],
  ])
    if (!partial.links.some((l) => l.mode === "road" && l.a === a && l.b === b))
      build(partial, a, b, "road");
  const quarryTruck = buy(partial, 1, 2, "road");
  const brickTruck = buy(partial, 2, 0, "road");
  assert.equal(quarryTruck.loadingLimit, 100);
  assert.equal(brickTruck.loadingLimit, 100);
  setLoadingLimit(partial, brickTruck.id, 0);
  partial.sites[2].stock = 3;
  for (let i = 0; i < 3000 && !leavesPartial(brickTruck); i++) step(partial);
  assert.ok(leavesPartial(brickTruck));
  writeFileSync("artifacts/load-wait.json", encode(partial));
  await page.reload();
  await click("#pause");
  await click("#files");
  await uploadSave("artifacts/load-wait.json");
  await page.getByText("Карта №1950 открыта", { exact: true }).last().waitFor();
  await click("#fleet");
  assert.equal(
    await page.locator(`[data-loading="${quarryTruck.id}"]`).inputValue(),
    "100",
  );
  assert.equal(
    await page.locator(`[data-loading="${brickTruck.id}"]`).inputValue(),
    "0",
  );
  await click("#schedules");
  const hint = page.locator("#timetable .hint button");
  await hint.waitFor();
  assert.equal(await hint.count(), 1, "only the route that leaves incomplete");
  const own = page.locator("#hint" + brickTruck.id);
  assert.match(await own.textContent(), /неполным.*Включить ожидание до 24 ч/);
  assert.equal(await page.locator("#hint" + quarryTruck.id).textContent(), "");
  await page.screenshot({ path: "artifacts/load-wait.png" });
  await hint.click();
  await page.locator("#timetable .hint button").waitFor({ state: "detached" });
  assert.equal(await own.textContent(), "");
  await click("#close");
  await click("#fleet");
  assert.equal(
    await page.locator(`[data-loading="${brickTruck.id}"]`).inputValue(),
    "100",
  );
  // Train priority: a rail route keeps its priority in the fleet panel.
  const order = newGame(1950);
  build(order, 0, 3, "rail");
  const fast = buy(order, 0, 3, "rail");
  setPriority(order, fast.id, 3);
  writeFileSync("artifacts/priority.json", encode(order));
  await page.reload();
  await click("#pause");
  await click("#files");
  await uploadSave("artifacts/priority.json");
  await page.getByText("Карта №1950 открыта", { exact: true }).last().waitFor();
  await click("#fleet");
  const priority = page.locator(`[data-priority="${fast.id}"]`);
  assert.equal(await priority.inputValue(), "3");
  await priority.selectOption("1");
  assert.equal(await priority.inputValue(), "1");
  await page.screenshot({ path: "artifacts/priority.png" });
  await click("#close");
  // Autoblock: trains follow each other on a double track, the follower waits
  // for a block section. The saved state is caught at that moment.
  const auto = newGame(1950);
  auto.balance = 100_000_000;
  auto.ledger[0].amount = 5_000_000;
  auto.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  const near = addJunction(auto, "rail", { x: -25, z: 10 });
  const far = addJunction(auto, "rail", { x: -30, z: -25 });
  for (const link of [
    build(auto, 0, near, "rail", 0),
    build(auto, near, far, "rail", 0),
    build(auto, far, 6, "rail", 0),
  ])
    buildSecondTrack(auto, link);
  for (let i = 0; i < 2; i++) {
    const first = buy(auto, 0, 6, "rail");
    addVehicle(auto, first.id);
    buy(auto, 6, 0, "rail");
  }
  let blocked = false;
  for (let t = 0; t < 20_000 && !blocked; t++) {
    step(auto);
    for (const i of [0, 6]) {
      const site = auto.sites[i];
      site.waiting.fill(0);
      site.waiting[6 - i] = 60;
      site.stock = 60;
    }
    blocked = auto.lines.some((line) => blockWait(auto, line));
  }
  assert.ok(blocked, "a train waits for a block section");
  writeFileSync("artifacts/autoblock.json", encode(auto));
  await page.reload();
  await click("#pause");
  await click("#files");
  await uploadSave("artifacts/autoblock.json");
  await page.getByText("Карта №1950 открыта", { exact: true }).last().waitFor();
  await click("#fleet");
  await page
    .locator("#panel")
    .getByText(/Ждёт блок-участок/)
    .first()
    .waitFor({ state: "attached" });
  await page.screenshot({ path: "artifacts/autoblock.png" });
  await click("#close");
  // Lifting the second track: the link stays, the extra track goes away.
  const lift = newGame(1950);
  lift.balance = 100_000_000;
  lift.ledger[0].amount = 5_000_000;
  lift.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  demolish(lift, lift.links[1]);
  buildSecondTrack(lift, build(lift, 0, 6, "rail", 0));
  writeFileSync("artifacts/single-track.json", encode(lift));
  await page.reload();
  await click("#pause");
  await click("#files");
  await uploadSave("artifacts/single-track.json");
  await page.getByText("Карта №1950 открыта", { exact: true }).last().waitFor();
  await click("#infra");
  await page.locator("#segment").selectOption({ index: lift.links.length - 1 });
  assert.match(
    await page.locator("#double-status").textContent(),
    /двухпутный/,
  );
  await click("#single-track");
  assert.equal(await page.locator("#single-confirmation").isVisible(), true);
  await page.screenshot({ path: "artifacts/single-track.png" });
  await click("#cancel-single");
  assert.equal(await page.locator("#single-confirmation").isVisible(), false);
  await click("#single-track");
  await click("#confirm-single");
  await page.getByText("Второй путь снят", { exact: true }).waitFor();
  assert.equal(await page.locator("#single-track").count(), 0);
  assert.match(
    await page.locator("#double-status").textContent(),
    /Поезда можно не снимать/,
  );
  await click("#close");
  // Road lamps after loading: a node with two branches, saved at three ticks.
  const crossing = newGame(1950);
  insertJunction(crossing, crossing.links[1], 0.5);
  build(crossing, 9, 3, "road");
  build(crossing, 9, 2, "road");
  // Colours of lit lamps in a screenshot, counted in the page itself.
  const lamps = (shot) =>
    page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const { data: px } = context.getImageData(
        0,
        0,
        image.width,
        image.height,
      );
      let green = 0,
        red = 0;
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
        if (g > 190 && b > 130 && r < 140) green++;
        if (r > 200 && g < 90 && b < 80) red++;
      }
      return { green, red };
    }, shot.toString("base64"));
  const seen = {};
  // Tick 30: the first approach is green; 65: all red between phases.
  for (const [name, tick] of [
    ["green", 30],
    ["clearance", 65],
  ]) {
    crossing.tick = tick;
    writeFileSync(`artifacts/lamps-${name}.json`, encode(crossing));
    await page.reload();
    await click("#pause");
    await click("#files");
    await uploadSave(`artifacts/lamps-${name}.json`);
    await page
      .getByText("Карта №1950 открыта", { exact: true })
      .last()
      .waitFor();
    for (let i = 0; i < 5; i++) await click("#plus");
    await page.addStyleTag({ content: ".pin{visibility:hidden}" });
    await page.waitForTimeout(1500);
    const shot = await page.screenshot({
      path: `artifacts/lamps-${name}.png`,
      clip: { x: 700, y: 120, width: 500, height: 210 },
    });
    seen[name] = await lamps(shot);
  }
  assert.ok(seen.green.green > 4, JSON.stringify(seen));
  assert.equal(seen.clearance.green, 0, JSON.stringify(seen));
  assert.ok(seen.clearance.red > seen.green.red, JSON.stringify(seen));
  // Manual timing on the node.
  await page.reload();
  await click("#pause");
  await click("#files");
  await uploadSave("artifacts/lamps-green.json");
  await page.getByText("Карта №1950 открыта", { exact: true }).last().waitFor();
  await click('[data-site="9"]');
  assert.match(
    await page.locator("#signal-note").textContent(),
    /Подходов: 4, полный цикл 288 шагов/,
  );
  await page.locator("#signal-green").selectOption("120");
  await page.getByText("Светофор перенастроен", { exact: true }).waitFor();
  assert.match(
    await page.locator("#signal-note").textContent(),
    /полный цикл 528 шагов/,
  );
  await page.screenshot({ path: "artifacts/signal-timing.png" });
  // One approach with its own green: the other three keep 120.
  assert.equal(await page.locator("[data-approach] option:checked").count(), 4);
  await page.locator("[data-approach]").first().selectOption("30");
  await page.waitForFunction(() =>
    document
      .querySelector("#signal-note")
      .textContent.includes("полный цикл 438 шагов"),
  );
  assert.equal(
    await page.locator("[data-approach]").first().inputValue(),
    "30",
  );
  await page.screenshot({ path: "artifacts/signal-approach.png" });
  await click("#close");
  // Performance monitor: hidden by default, F3 and the button toggle it, the
  // numbers are real, the setting survives a reload outside the save.
  const perf = page.locator("#perf");
  const cell = (id) => page.locator(`[data-perf="${id}"]`);
  const number = async (id) => {
    const value = await cell(id).getAttribute("data-value");
    assert.ok(value !== null && Number.isFinite(+value), `${id}: ${value}`);
    return +value;
  };
  assert.ok(await perf.isHidden());
  await page.keyboard.press("F3");
  await perf.waitFor();
  await page.locator('[data-perf="fps"][data-value]').waitFor();
  await page.waitForTimeout(600);
  assert.match(await cell("fps").textContent(), /^\d+(,\d)? FPS$/);
  assert.match(await cell("low").textContent(), /^\d+(,\d)? FPS$/);
  assert.match(
    await cell("frame").textContent(),
    /^\d+(,\d+)? мс · макс \d+(,\d+)? мс$/,
  );
  assert.ok((await number("fps")) > 0);
  assert.ok((await number("low")) > 0);
  assert.ok((await number("low")) <= (await number("fps")) + 1e-6);
  assert.ok((await number("frame")) > 0);
  assert.ok((await number("calls")) > 0);
  assert.ok((await number("triangles")) > 0);
  assert.ok((await number("objects")) > 10);
  const heap = await cell("memory").textContent();
  assert.match(heap, /^(\d+(,\d)? МБ|нет данных)$/);
  // Simulation time appears once steps run.
  await click('[data-speed="4"]');
  await page.locator('[data-perf="step"][data-value]').waitFor();
  assert.ok((await number("step")) >= 0);
  assert.match(await cell("step").textContent(), /^\d+(,\d+)? мс$/);
  assert.ok((await number("sim")) >= 0);
  // The panel is redrawn at most four times a second: count DOM updates.
  const updates = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const observer = new MutationObserver(() => n++);
        observer.observe(document.querySelector("#perf"), {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
        setTimeout(() => resolve(n), 2000);
      }),
  );
  assert.ok(updates <= 9, `monitor DOM updates in 2 s: ${updates}`);
  await page.screenshot({ path: "artifacts/perf.png" });
  await click("#pause");
  await page.reload();
  await perf.waitFor();
  await page.locator('[data-perf="fps"][data-value]').waitFor();
  await page.locator("#perf-close").click();
  assert.ok(await perf.isHidden());
  await page.reload();
  await page.locator("#perf-toggle").waitFor();
  assert.ok(await perf.isHidden());
  await page.locator("#perf-toggle").click();
  await perf.waitFor();
  await page.keyboard.press("F3");
  assert.ok(await perf.isHidden());
  // Graphics quality: the menu switches the profile, the choice is remembered
  // in the browser and wins over the ?low address on the next start.
  assert.equal(
    await page.evaluate(() => localStorage.getItem("te-graphics")),
    null,
  );
  await click("#menu");
  const graphics = page.locator("#graphics");
  await graphics.waitFor();
  assert.equal(await graphics.inputValue(), process.env.HIGH ? "high" : "low");
  assert.match(
    await page.locator("#graphics-note").textContent(),
    /Разрешение/,
  );
  await graphics.selectOption("high");
  await page.getByText("Качество графики: Высокая", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("te-graphics")),
    "high",
  );
  assert.match(await page.locator("#graphics-note").textContent(), /1,5×/);
  await page.screenshot({ path: "artifacts/graphics.png" });
  await click("#close");
  await page.reload();
  await click("#menu");
  assert.equal(await page.locator("#graphics").inputValue(), "high");
  await page.locator("#graphics").selectOption("low");
  await page.getByText("Качество графики: Низкая", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("te-graphics")),
    "low",
  );
  assert.match(await page.locator("#graphics-note").textContent(), /без теней/);
  await click("#close");
  await page.close();
  const file = await browser.newPage();
  file.on("pageerror", (err) => errors.push(err.message));
  file.on("request", (req) => {
    if (/^https?:/.test(req.url())) errors.push(req.url());
  });
  await file.context().setOffline(true);
  await file.setContent(readFileSync("dist/Transport-Empire.html", "utf8"));
  await file.locator("#pause").dispatchEvent("click");
  await file.locator("#goal").click();
  await file.locator("#confirm").click();
  await file.locator("#confirm").click();
  await file.locator("#fleet").click();
  assert.equal(await file.locator("section").count(), 1);
  await file.close();
  assert.deepEqual(errors, []);
  console.log("Chromium OK");
} finally {
  await browser?.close();
  server.httpServer.close();
}
