import { access } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "./node_modules/.pnpm/sharp@0.34.5/node_modules/sharp/lib/index.js";

const ROOT = process.cwd();
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const ASSETS = [
  ["post-01-intro", 1080, 1350],
  ["post-02-cheques-ar", 1080, 1350],
  ["post-03-cheques-en", 1080, 1350],
  ["post-04-dashboard", 1080, 1350],
  ["post-05-statement", 1080, 1350],
  ["post-06-tenant-portal", 1080, 1350],
  ["post-07-founder", 1080, 1350],
  ["post-08-pricing", 1080, 1350],
  ["post-09-oman", 1080, 1350],
  ["highlight-1-platform", 1080, 1920],
  ["highlight-2-pricing", 1080, 1920],
  ["highlight-3-start", 1080, 1920],
  ["highlight-4-contact", 1080, 1920],
];

async function loadPlaywright() {
  const candidates = [
    path.join(process.env.APPDATA || "", "npm", "node_modules", "@playwright", "cli", "node_modules", "playwright-core", "index.js"),
    path.join(ROOT, "node_modules", "playwright-core", "index.js"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return await import(pathToFileURL(candidate).href);
    } catch {
      // Try the next existing Playwright installation.
    }
  }
  throw new Error("Playwright Core was not found in the local installation.");
}

const requestedNames = new Set(process.argv.slice(2));
const renderQueue = requestedNames.size
  ? ASSETS.filter(([name]) => requestedNames.has(name))
  : ASSETS;
if (requestedNames.size && renderQueue.length !== requestedNames.size) {
  const known = new Set(renderQueue.map(([name]) => name));
  const unknown = [...requestedNames].filter((name) => !known.has(name));
  throw new Error(`Unknown asset name(s): ${unknown.join(", ")}`);
}

async function settleFonts(page) {
  return await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load("300 16px Jost", "LUCENT"),
      document.fonts.load("400 16px Jost", "LUCENT"),
      document.fonts.load("500 16px Jost", "LUCENT"),
      document.fonts.load("400 16px Inter", "Amount"),
      document.fonts.load("500 16px Inter", "Amount"),
      document.fonts.load('400 16px "IBM Plex Sans Arabic"', "إدارة الأملاك"),
      document.fonts.load('500 16px "IBM Plex Sans Arabic"', "إدارة الأملاك"),
      document.fonts.load('600 16px "IBM Plex Sans Arabic"', "إدارة الأملاك"),
      document.fonts.load('italic 400 16px "Instrument Serif"', "quietly"),
    ]);
    await document.fonts.ready;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return {
      status: document.fonts.status,
      jost: document.fonts.check("400 16px Jost", "LUCENT"),
      inter: document.fonts.check("400 16px Inter", "Amount"),
      arabic: document.fonts.check('500 16px "IBM Plex Sans Arabic"', "إدارة الأملاك"),
    };
  });
}

async function auditDom(page, name, width, height) {
  const audit = await page.evaluate(() => {
    const arabic = /[\u0600-\u06ff]/;
    const badArabicTracking = [...document.querySelectorAll("*")]
      .filter((element) => arabic.test(element.textContent || ""))
      .filter((element) => !["0px", "normal"].includes(getComputedStyle(element).letterSpacing))
      .map((element) => ({
        tag: element.tagName,
        className: element.className,
        tracking: getComputedStyle(element).letterSpacing,
      }))
      .slice(0, 12);
    return {
      body: [document.body.offsetWidth, document.body.offsetHeight],
      scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      badArabicTracking,
    };
  });
  if (audit.body[0] !== width || audit.body[1] !== height || audit.scroll[0] !== width || audit.scroll[1] !== height) {
    throw new Error(`${name}: DOM dimensions are body=${audit.body.join("x")} scroll=${audit.scroll.join("x")}`);
  }
  if (audit.badArabicTracking.length) {
    throw new Error(`${name}: letter-spaced Arabic detected: ${JSON.stringify(audit.badArabicTracking)}`);
  }
}

async function renderOne(browser, name, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: "light",
  });
  const page = await context.newPage();
  const htmlPath = path.join(ROOT, `${name}.html`);
  const pngPath = path.join(ROOT, `${name}.png`);
  try {
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load", timeout: 60_000 });
    const fonts = await settleFonts(page);
    if (fonts.status !== "loaded" || !fonts.jost || !fonts.inter || !fonts.arabic) {
      throw new Error(`${name}: required fonts did not load: ${JSON.stringify(fonts)}`);
    }
    await auditDom(page, name, width, height);

    const source = await page.screenshot({
      type: "png",
      // The viewport and full document are identical by contract (audited above),
      // so an exact viewport clip is also the complete page without browser-added overrun.
      clip: { x: 0, y: 0, width, height },
      animations: "disabled",
      caret: "hide",
      scale: "device",
    });
    const sourceMeta = await sharp(source).metadata();
    if (sourceMeta.width !== width * 2 || sourceMeta.height !== height * 2) {
      throw new Error(`${name}: expected 2x capture ${width * 2}x${height * 2}, got ${sourceMeta.width}x${sourceMeta.height}`);
    }
    await sharp(source)
      .resize(width, height, { fit: "fill", kernel: sharp.kernel.lanczos3 })
      .png({ compressionLevel: 9 })
      .toFile(pngPath);
    const finalMeta = await sharp(pngPath).metadata();
    if (finalMeta.width !== width || finalMeta.height !== height) {
      throw new Error(`${name}: final PNG is ${finalMeta.width}x${finalMeta.height}`);
    }
    console.log(`rendered ${name}.png  ${width}x${height}  fonts=${JSON.stringify(fonts)}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwrightModule = await loadPlaywright();
  const { chromium } = playwrightModule.default || playwrightModule;
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME,
    args: ["--hide-scrollbars", "--allow-file-access-from-files"],
  });
  try {
    for (const asset of renderQueue) await renderOne(browser, ...asset);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
