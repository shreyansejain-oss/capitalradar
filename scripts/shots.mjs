import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = process.env.SHOT_DIR || "/tmp/shots";
mkdirSync(OUT, { recursive: true });

const targets = process.argv.slice(2).length
  ? process.argv.slice(2).map((s) => {
      const [path, name, full] = s.split("::");
      return { path, name: name || path.replace(/\W+/g, "-") || "home", full: full !== "false" };
    })
  : [{ path: "/", name: "radar", full: true }];

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

for (const t of targets) {
  const res = await page.goto(`http://localhost:3000${t.path}`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(1400);
  const file = `${OUT}/${t.name}.png`;
  await page.screenshot({ path: file, fullPage: t.full });
  console.log(`${res?.status()} ${t.path} -> ${file}`);
}

await browser.close();
