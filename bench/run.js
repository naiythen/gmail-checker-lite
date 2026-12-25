// Runs one extension against the fake Gmail and prints measurements as JSON.
//   PW=<path to the playwright package> CHROME=<path to a Chromium that allows --load-extension> node bench/run.js <time|switch|idle|shot> <extension folder> [runs, up to 8 | minutes | output folder]
const path = require("path"), fs = require("fs"), os = require("os");
const { chromium } = require(process.env.PW || "playwright"), serve = require("./fake-gmail.js");
const [mode, folder, arg] = process.argv.slice(2), source = path.resolve(folder);
// Always a copy: Chromium deletes _metadata from an unpacked extension it loads. No analytics key either, so nothing could be counted.
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "bench-ext-"));
fs.cpSync(source, ext, { recursive: true, filter: f => path.basename(f) !== "ga-key.js" });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// In the page: resolves with the time (since navigation) when this text is laid out on screen, looking inside same-origin frames too.
const seen = text => new Promise((ok, no) => {
  const visible = doc => {
    if (!doc || !doc.body) return false;
    const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n.data.includes(text)) { const e = n.parentElement; if (e.getClientRects().length && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true; }
    return [...doc.querySelectorAll("iframe")].some(f => { try { return f.getClientRects().length && visible(f.contentDocument); } catch { return false; } });
  };
  const tick = () => visible(document) ? ok(performance.now()) : performance.now() > 20000 ? no(new Error("never shown: " + text)) : requestAnimationFrame(tick);
  tick();
});

// A real mouse click, timed from the moment the page receives it.
async function clickMail(page, subject) {
  await page.evaluate(() => addEventListener("click", () => (window.clickedAt ??= performance.now()), true));
  await page.getByText(subject).filter({ visible: true }).first().click();
}

// In the page: resolves with the time when this text is wholly inside the window and has stopped moving.
const settled = text => new Promise((ok, no) => {
  let last = null, since = 0;
  const top = () => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n.data.includes(text)) {
      const b = n.parentElement.getBoundingClientRect();
      if (b.height && b.top >= 0 && b.bottom <= innerHeight && n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return b.top;
    }
    return null;
  };
  const tick = () => {
    const now = performance.now(), y = top();
    if (y === null || y !== last) { last = y; since = now; }
    else if (now - since > 400) return ok(since); // still for 400 ms: it arrived at "since"
    now > 30000 ? no(new Error("never settled: " + text)) : requestAnimationFrame(tick);
  };
  tick();
});

// Clicks an account in the left-hand column of either extension.
async function clickAccount(page, i) {
  await page.evaluate(() => { window.clickedAt = undefined; addEventListener("click", () => (window.clickedAt ??= performance.now()), true); });
  const lite = page.locator("#accts .acct:not(.all)");
  await (await lite.count() ? lite : page.locator(".accountAvatar")).nth(i).click();
}

(async () => {
  const gmail = await serve({ delay: 200 }), profile = fs.mkdtempSync(path.join(os.tmpdir(), "bench-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME, headless: false, viewport: { width: 800, height: 580 }, deviceScaleFactor: mode === "shot" ? 2 : 1, colorScheme: process.env.DARK ? "dark" : "light", ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--headless=new", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, `--host-resolver-rules=MAP * 127.0.0.1:${gmail.port}`, "--ignore-certificate-errors"],
  });
  await ctx.addCookies(serve.ACCOUNTS.map((_, i) => ({ name: "GMAIL_AT", value: "token", domain: "mail.google.com", path: `/mail/u/${i}`, secure: true })));
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker"), url = `chrome-extension://${worker.url().split("/")[2]}/popup.html?source=toolbar`; // how the toolbar button opens it
  await sleep(10000); // first run: finds the accounts
  const [first, , third] = serve.MAIL[0], out = { extension: JSON.parse(fs.readFileSync(path.join(ext, "manifest.json"))).name };

  if (mode === "time") {
    const open = { awake: [], asleep: [] }, mail = { top: [], lower: [] }, heap = [];
    for (let i = 0; i < 2 * (+arg || 8); i++) {
      const state = i % 2 ? "asleep" : "awake", page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
      if (state === "asleep") { await cdp.send("ServiceWorker.enable"); await cdp.send("ServiceWorker.stopAllWorkers"); await sleep(300); }
      await page.goto(url, { waitUntil: "commit" });
      open[state].push(await page.evaluate(seen, first[1]));
      if (state === "awake") {
        await sleep(1500);
        const nth = 1 + (i / 2) % 8; // another mail each time: 8 runs open 8 mails. The first few are among the newest 10 overall.
        await clickMail(page, serve.MAIL[0][nth][1]);
        mail[nth <= 3 ? "top" : "lower"].push(await page.evaluate(seen, serve.MARKER) - await page.evaluate(() => window.clickedAt));
        await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("Performance.enable");
        heap.push((await cdp.send("Performance.getMetrics")).metrics.find(m => m.name === "JSHeapUsedSize").value / 1024);
      }
      await page.close(); await sleep(200);
    }
    Object.assign(out, { openAwakeMs: open.awake, openAsleepMs: open.asleep, openTopMailMs: mail.top, openLowerMailMs: mail.lower, popupHeapKB: heap });
  } else if (mode === "switch") {
    const times = [], page = await ctx.newPage();
    await page.goto(url); await page.evaluate(seen, first[1]); await sleep(3000);
    await clickAccount(page, 0); await sleep(1000);
    for (let i = 0; i < 2 * (+arg || 8); i++) { // back and forth between the first two accounts
      const to = i % 2 ? 0 : 1;
      await clickAccount(page, to);
      times.push(await page.evaluate(settled, serve.MAIL[to][0][1]) - await page.evaluate(() => window.clickedAt));
      await sleep(600);
    }
    out.switchMs = times;
  } else if (mode === "idle") {
    const minutes = +arg || 5;
    await sleep(50000); // let first-run work finish
    const from = gmail.log.length; await sleep(minutes * 60000);
    const mine = gmail.log.slice(from).filter(r => !/^(www\.google|accounts\.google|android\.clients|update\.google|clients\d|optimizationguide|content-autofill|safebrowsing)/.test(r.host)), kinds = {};
    for (const r of mine) { const k = r.host + r.url.replace(/[?].*/, ""); kinds[k] = (kinds[k] || 0) + 1; }
    Object.assign(out, { minutes, requests: mine.length, perHour: Math.round(mine.length * 60 / minutes), kinds });
  } else {
    const page = await ctx.newPage();
    await page.goto(url); await sleep(4000); await page.screenshot({ path: path.join(arg, "list.png") });
    await clickMail(page, third[1]);
    await sleep(/Plus/.test(out.extension) ? 24000 : 1500); /* its one-time tips fade out */ await page.screenshot({ path: path.join(arg, "mail.png") });
    await page.goto(url); await sleep(4000); await clickAccount(page, 1); await sleep(2500); await page.mouse.move(790, 570); await sleep(500); await page.screenshot({ path: path.join(arg, "switch.png") });
  }
  console.log(JSON.stringify(out, null, 1));
  await ctx.close(); gmail.close(); for (const d of [profile, ext]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit();
})().catch(e => { console.error(e); process.exit(1); });
