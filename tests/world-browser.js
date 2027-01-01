import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  mkdirSync("artifacts", { recursive: true });
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0] + "?low");
  await page.locator("#files").click();
  await page.locator("#seed").fill("1950");
  await page.locator("#map-size").selectOption("xl");
  await page.locator("#start").click();
  const farCity = page.getByText("Новоозёрный", { exact: true });
  await farCity.waitFor({ state: "attached" });
  assert.equal(await page.locator("[data-site]").count(), 24);
  await page.mouse.move(800, 475);
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 180);
  await page.screenshot({ path: "artifacts/genesis-xl.png" });
  const mini = page.locator("#mini");
  const bounds = await mini.boundingBox();
  await mini.click({
    position: { x: bounds.width * 0.88, y: bounds.height * 0.68 },
  });
  await farCity.click();
  await page
    .locator("#info")
    .getByText(/Жителей/)
    .waitFor();
  await page.screenshot({ path: "artifacts/genesis-xl-east.png" });
  await page.reload();
  await farCity.waitFor({ state: "attached" });
  assert.equal(await page.locator("[data-site]").count(), 24);
  await page.locator("#menu").click();
  for (const profile of ["medium", "high", "low"]) {
    await page.locator("#graphics").selectOption(profile);
    await page.waitForFunction(
      (value) => localStorage.getItem("te-graphics") === value,
      profile,
    );
    assert.equal(await page.locator("#graphics").inputValue(), profile);
  }
  assert.deepEqual(errors, []);
  console.log(
    "XL selection, overview, minimap navigation, city inspection, reload and three graphics profiles passed",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
}
