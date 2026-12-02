// Draws the PNG icons in public/icons. Run after changing the drawing:
//   node apps/web/scripts/icons.ts
// Full bleed: iOS and Android round the corners themselves. The line stays inside the safe zone
// of maskable icons (a circle of 80% of the side), so the same drawing serves every purpose.
import path from "node:path";
import { chromium } from "playwright";

const OUT = path.resolve(import.meta.dirname, "../public/icons");
const SIZES = { "apple-touch-icon": 180, "icon-192": 192, "icon-512": 512 };

const browser = await chromium.launch();
for (const [name, size] of Object.entries(SIZES)) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0;background:#131313}svg{display:block}</style>
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
      <rect width="32" height="32" fill="#131313"/>
      <path d="M7 21l6-6 4 4 8-9" fill="none" stroke="#6ee38a" stroke-width="3"
        stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  await page.close();
}
await browser.close();
