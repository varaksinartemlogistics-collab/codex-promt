// The single-file build opened from disk, offline: slots, autosave backup,
// export and import of a JSON file. `node tests/offline.js firefox webkit`
// runs the same scenario in other engines; Chromium is the default.
import { chromium, firefox, webkit } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { decode } from "../src/storage.js";

// Managed Chromium can deny file: navigation. The optional intercepted URL
// serves only this HTML from memory while all actual networking stays offline.
const isolated = process.env.OFFLINE_INTERCEPT === "1";
const engines = { chromium, firefox, webkit };
const options = {
  chromium: {
    executablePath:
      process.env.CHROMIUM ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--enable-unsafe-swiftshader"],
  },
  firefox: { firefoxUserPrefs: { "webgl.force-enabled": true } },
  webkit: {},
};

async function scenario(name) {
  const b = await engines[name].launch(options[name]);
  const dir = mkdtempSync(join(tmpdir(), "empire-"));
  try {
    const page = await b.newPage({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const errors = [];
    await page.addInitScript(() => {
      window.inlineModels = 0;
      const load = window.fetch;
      window.fetch = (...args) => {
        const url = typeof args[0] === "string" ? args[0] : args[0].url;
        if (url.startsWith("data:model/gltf-binary;base64,"))
          window.inlineModels++;
        return load(...args);
      };
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (message) => {
      if (
        message.type() === "warning" &&
        message.text().startsWith("Модель ")
      ) {
        errors.push(message.text());
      }
    });
    const file = resolve("dist/Transport-Empire.html");
    const documentUrl = isolated
      ? "http://127.0.0.1:3080/?low"
      : pathToFileURL(file).href + "?low";
    if (isolated)
      await page.route(documentUrl, (route) =>
        route.fulfill({ contentType: "text/html", body: readFileSync(file) }),
      );
    page.on("request", (r) => {
      if (
        /^https?:/.test(r.url()) &&
        !(isolated && r.url() === documentUrl && r.isNavigationRequest())
      )
        errors.push(r.url());
    });
    await page.context().setOffline(true);
    await page.goto(documentUrl);
    await page.waitForFunction(() => window.inlineModels >= 7);
    const click = (s) => page.locator(s).dispatchEvent("click");
    const toast = (text) =>
      page.getByText(text, { exact: true }).last().waitFor();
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

    // Export the game with its line, open another map, import the file back.
    await click("#files");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("#export"),
    ]);
    assert.match(download.suggestedFilename(), /^empire-1950-\d+\.json$/);
    const exported = join(dir, download.suggestedFilename());
    await download.saveAs(exported);
    const saved = decode(readFileSync(exported, "utf8"));
    assert.equal(saved.seed, 1950);
    assert.equal(saved.lines.length, 1);
    await page.locator("#seed").fill("871");
    await click("#start");
    await toast("Карта №871 открыта");
    await click("#files");
    await page.locator("#upload").setInputFiles(exported);
    await toast("Карта №1950 открыта");
    await click("#fleet");
    assert.equal(await page.locator("section").count(), 1);
    // A damaged file is refused and the open game stays.
    const damaged = join(dir, "damaged.json");
    writeFileSync(damaged, readFileSync(exported, "utf8").slice(0, 200));
    await click("#files");
    await page.locator("#upload").setInputFiles(damaged);
    await page.waitForTimeout(500);
    await click("#fleet");
    assert.equal(await page.locator("section").count(), 1);
    await page.reload();
    await page.locator("#pause.active").waitFor();
    await click("#fleet");
    assert.equal(await page.locator("section").count(), 1);

    await click("#files");
    await page.locator("#seed").fill("871");
    await click("#start");
    await toast("Карта №871 открыта");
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
    console.log(
      name +
        ": file:// offline save, reload, export, import, backup and fallback OK",
    );
  } finally {
    await b.close();
  }
}

const names = process.argv.slice(2);
for (const name of names.length ? names : ["chromium"]) {
  assert.ok(engines[name], "unknown browser " + name);
  await scenario(name);
}
