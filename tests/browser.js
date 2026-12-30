import { readFileSync } from "node:fs";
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
  const click = (selector) => {
    console.log(selector);
    return page.locator(selector).dispatchEvent("click");
  };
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
