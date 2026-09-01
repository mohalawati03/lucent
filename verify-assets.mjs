import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "./node_modules/.pnpm/sharp@0.34.5/node_modules/sharp/lib/index.js";

const ROOT = process.cwd();
const ASSETS = [
  ["post-01-intro", 1080, 1350, "ar", "rtl"],
  ["post-02-cheques-ar", 1080, 1350, "ar", "rtl"],
  ["post-03-cheques-en", 1080, 1350, "en", "ltr"],
  ["post-04-dashboard", 1080, 1350, "ar", "rtl"],
  ["post-05-statement", 1080, 1350, "ar", "rtl"],
  ["post-06-tenant-portal", 1080, 1350, "ar", "rtl"],
  ["post-07-founder", 1080, 1350, "ar", "rtl"],
  ["post-08-pricing", 1080, 1350, "en", "ltr"],
  ["post-09-oman", 1080, 1350, "ar", "rtl"],
  ["highlight-1-platform", 1080, 1920, "ar", "rtl"],
  ["highlight-2-pricing", 1080, 1920, "ar", "rtl"],
  ["highlight-3-start", 1080, 1920, "ar", "rtl"],
  ["highlight-4-contact", 1080, 1920, "ar", "rtl"],
];

const ALLOWED_HEX = new Set([
  "#faf8f4", "#fefdfb", "#f0ece5", "#1c2229", "#45688a", "#2c5fae",
  "#5f89ad", "#c8d9e6", "#a9c8da", "#e2ebf1", "#ccd9e2", "#0f1a2b",
  "#182740", "#16233a", "#b4453c", "#f5f1ea", "#ffffff", "#182633",
  "#70889e", "#e7e3da", "#f1f5f8", "#eef4f8", "#5e8d77", "#a07406",
  "#c8745a", "#9860a6", "#deebe4", "#efe7d6", "#f2e4e0", "#ece5ee",
  "#5f5a50", "#efeeed", "#2f6f6b", "#e2efee", "#8a5a12", "#f5ebda",
  "#a63b30", "#f7e3e0", "#99adc6", "#c3ccdc",
]);
const FONT_URL = "https://fonts.googleapis.com/css2?family=Jost:wght@300;400;500&family=Inter:wght@400;500&family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=Instrument+Serif:ital@1&display=swap";
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

for (const [name, width, height, lang, dir] of ASSETS) {
  const htmlPath = path.join(ROOT, `${name}.html`);
  const pngPath = path.join(ROOT, `${name}.png`);
  let source;
  try {
    source = await readFile(htmlPath, "utf8");
  } catch {
    failures.push(`${name}: missing HTML`);
    continue;
  }

  check(new RegExp(`<html\\s+lang=["']${lang}["']\\s+dir=["']${dir}["']`).test(source), `${name}: wrong root lang/dir`);
  check(source.includes(FONT_URL), `${name}: exact Google Fonts link missing`);
  check(new RegExp(`width:\\s*${width}px`).test(source) && new RegExp(`height:\\s*${height}px`).test(source), `${name}: exact CSS dimensions not found`);
  check(!/(?:linear|radial|conic)-gradient\s*\(/i.test(source), `${name}: gradient found`);
  check(!/(?:box|text)-shadow\s*:/i.test(source), `${name}: shadow declaration found`);
  check(!/#000000\b|#000\b|\bblack\b|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)/i.test(source), `${name}: pure black found`);
  check(!/\p{Extended_Pictographic}/u.test(source), `${name}: emoji/pictograph found`);
  check(!/<script\b/i.test(source), `${name}: script found in standalone asset`);
  check(!/<(?:img|video|iframe)\b/i.test(source), `${name}: external visual element found`);

  for (const match of source.matchAll(/#[0-9a-f]{6}\b/gi)) {
    check(ALLOWED_HEX.has(match[0].toLowerCase()), `${name}: non-palette colour ${match[0]} found`);
  }
  if (name.startsWith("post-")) {
    check(source.includes("LUCENT"), `${name}: LUCENT wordmark missing`);
    check(/font-variant-numeric:\s*tabular-nums/.test(source) && /font-feature-settings:\s*["']tnum["']\s+1/.test(source), `${name}: tabular-number safeguards missing`);
  } else {
    check(/\.safe\s*\{[^}]*width:\s*620px;[^}]*height:\s*620px;[^}]*left:\s*230px;[^}]*top:\s*650px;/s.test(source), `${name}: centred 620px highlight safe zone not found`);
    check(/stroke-width:\s*3/.test(source), `${name}: 3px icon stroke missing`);
  }

  try {
    const metadata = await sharp(pngPath).metadata();
    check(metadata.width === width && metadata.height === height, `${name}: PNG is ${metadata.width}x${metadata.height}, expected ${width}x${height}`);
    const [htmlInfo, pngInfo] = await Promise.all([stat(htmlPath), stat(pngPath)]);
    check(pngInfo.mtimeMs >= htmlInfo.mtimeMs, `${name}: PNG is older than its HTML source`);
  } catch {
    failures.push(`${name}: missing or unreadable PNG`);
  }
}

const contactPath = path.join(ROOT, "contact-sheet.html");
try {
  const contact = await readFile(contactPath, "utf8");
  check(contact.includes("#f0ece5"), "contact-sheet: required #f0ece5 ground missing");
  for (const [name] of ASSETS) check(contact.includes(`${name}.png`), `contact-sheet: ${name}.png missing`);
  check(!/(?:linear|radial|conic)-gradient\s*\(|(?:box|text)-shadow\s*:/i.test(contact), "contact-sheet: forbidden effect found");
  check(!/#000000\b|#000\b|#ffffff\b|#fff\b/i.test(contact), "contact-sheet: pure black/white found");
} catch {
  failures.push("contact-sheet.html missing");
}

const pngs = (await readdir(ROOT)).filter((file) => /^(?:post-|highlight-).+\.png$/i.test(file));
check(pngs.length === 13, `expected 13 deliverable PNGs, found ${pngs.length}`);

if (failures.length) {
  console.error(`FAILED (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("PASS: 13 HTML assets, 13 exact-size PNGs, and contact-sheet.html verified.");
}
