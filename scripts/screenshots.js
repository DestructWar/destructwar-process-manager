// Captures the interface with generated sample data only.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch, sleep } from './lib/cdp.js';
import { start } from '../server/index.js';

const out = path.resolve(import.meta.dirname, '../docs/screenshots');
await mkdir(out, { recursive: true });
const [browser, app] = await Promise.all([launch(), start({ sample: true })]);
try {
  const page = await browser.newPage({ width: 1440, height: 860, scale: 1.5 });
  await page.goto(app.url);
  await page.waitFor("document.body.dataset.ready === 'true'");
  await page.evaluate(
    "[...document.querySelectorAll('.item')].find((e) => e.textContent.includes('Atlas')).dataset.shot = '1'",
  );
  await page.click('[data-shot]');
  await sleep(14000);
  await page.hover(5, 5);
  await sleep(300);
  await writeFile(path.join(out, 'overview.png'), await page.screenshot());
} finally {
  await browser.close();
  await app.close();
}
