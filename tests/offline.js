import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
const b = await chromium.launch({
  executablePath:
    process.env.CHROMIUM ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.context().setOffline(true);
  await page.goto(
    pathToFileURL(resolve("dist/Transport-Empire.html")).href + "?low",
  );
  const click = (s) => page.locator(s).dispatchEvent("click");
  await click("#pause");
  await click("#goal");
  await click("#confirm");
  await click("#confirm");
  await click("#files");
  await click("#save1");
  await page.locator("#load1").waitFor();
  await click("#load1");
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator("#pause.active").waitFor();
  await click("#fleet");
  assert.equal(await page.locator("section").count(), 1);
  await click("#files");
  await page.locator("#seed").fill("871");
  await click("#start");
  await page.getByText("Карта №871 открыта", { exact: true }).waitFor();
  await click("#files");
  await page.locator('[id="loadauto.bak"]').waitFor();
  const slots = await page.locator("#slots").innerText();
  assert.match(slots, /Авто · копия.*№1950/);
  // The browser context is temporary. Damage its primary only, keeping the backup intact.
  await page.evaluate(async () => {
    const req = indexedDB.open("transport-empire-genesis", 1);
    await new Promise((ok, fail) => {
      req.onerror = fail;
      req.onsuccess = ok;
    });
    const tx = req.result.transaction("games", "readwrite");
    tx.objectStore("games").put({ slot: "auto", data: "invalid" });
    await new Promise((ok, fail) => {
      tx.oncomplete = ok;
      tx.onabort = fail;
    });
    req.result.close();
  });
  await page.reload();
  await page.locator("#pause.active").waitFor();
  await click("#fleet");
  assert.equal(await page.locator("section").count(), 1);
  assert.deepEqual(errors, []);
  console.log("file:// offline save, reload, backup and fallback OK");
} finally {
  await b.close();
}
