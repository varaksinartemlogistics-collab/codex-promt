import assert from "node:assert/strict";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { createIndustrialDemo } from "../scripts/industrial-demo.js";
import { step } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";

const file = resolve("dist/Transport-Empire.html");
const intercepted = process.env.OFFLINE_INTERCEPT === "1";
const url =
  (intercepted ? "http://127.0.0.1:3101/" : pathToFileURL(file).href) + "?low";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  args: ["--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      /^https?:/.test(request.url()) &&
      !(intercepted && request.url() === url && request.isNavigationRequest())
    )
      errors.push(request.url());
  });
  if (intercepted)
    await page.route(url, (route) =>
      route.fulfill({ path: file, contentType: "text/html" }),
    );
  await page.context().setOffline(true);
  await page.goto(url);

  const click = (selector) => page.locator(selector).dispatchEvent("click");
  const closed = () => page.locator("#panel").waitFor({ state: "hidden" });
  const place = (name) =>
    page
      .locator("[data-site]")
      .filter({ has: page.getByText(name, { exact: true }) });
  const steel = "Металлургический комбинат";
  const machinery = "Машиностроительный завод";
  const city = "Заречье";
  const screenshot = (name) =>
    page.screenshot({ path: "artifacts/industrial-" + name + ".png" });
  mkdirSync("artifacts", { recursive: true });

  await click("#pause");
  await click("#files");
  await page.locator("#seed").fill("1950");
  await page.locator("#scenario").selectOption("industrial");
  const selector = page.locator("#map-size");
  const size =
    process.env.MAP_SIZE && (await selector.count())
      ? process.env.MAP_SIZE
      : undefined;
  if (size) await selector.selectOption(size);
  await click("#start");
  await closed();
  await place(steel).waitFor({ state: "attached" });

  let save = process.env.INDUSTRIAL_SAVE
    ? readFileSync(process.env.INDUSTRIAL_SAVE, "utf8")
    : undefined;
  if (!save) {
    const { game } = createIndustrialDemo();
    while (game.tick < 680) step(game);
    save = encode(game);
  }
  const game = decode(save);
  assert.equal(game.scenario, "industrial");
  if (size)
    assert.equal(
      game.size,
      size,
      "Размер демонстрационного сохранения должен совпадать с MAP_SIZE",
    );
  assert.ok(game.sites.find(({ name }) => name === city)?.delivered);
  await click("#files");
  await page.locator("#upload").setInputFiles({
    name: "steel-demo.json",
    mimeType: "application/json",
    buffer: Buffer.from(save),
  });
  await closed();
  await click("#fleet");
  assert.equal(await page.locator("#panel section").count(), game.lines.length);
  assert.match(await page.locator("#panel").innerText(), /Поезд с хопперами/);
  await screenshot("fleet");

  for (const [site, expected, name] of [
    [steel, /Железная руда[\s\S]*Уголь/, "steelworks"],
    [machinery, /Оборудование/, "machine-works"],
    [city, /Оборудование/, "city"],
  ]) {
    await page.keyboard.press("Escape");
    await place(site).dispatchEvent("click");
    await click("#focus");
    assert.match(await page.locator("#panel").innerText(), expected);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await screenshot(name);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Промышленный сценарий, автономный импорт и интерфейс склада проверены",
  );
} finally {
  await browser.close();
}
