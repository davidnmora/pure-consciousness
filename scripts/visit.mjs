#!/usr/bin/env node
// Plays the site like a visitor and takes screenshots into shots/, for agents that need to SEE it.
//   node scripts/visit.mjs "<path>" "<step>" ...      (needs a running dev server; --url to say where)
// Steps:  wait MS | shot NAME | key NAME [MS] | click X,Y | click SELECTOR | click @ (the point in window.__p) | hover X,Y | wheel DY [TIMES]
//         drag X,Y X,Y | level N (set height at once) | at ID [LEVEL] (stand at an island) | eval JS
// Options: --mobile, --size WxH, --url BASE
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const args = process.argv.slice(2);
const opt = (name, value) => {
	const i = args.indexOf(name);
	return i < 0 ? null : args.splice(i, value ? 2 : 1).at(-1);
};
const mobile = opt('--mobile');
const [width, height] = (opt('--size', true) ?? (mobile ? '390x844' : '1300x800')).split('x').map(Number);
const base = opt('--url', true) ?? 'http://localhost:5199';
const [path, ...steps] = args;
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1, isMobile: !!mobile, hasTouch: !!mobile })).newPage();
page.setDefaultTimeout(4000);
let bad = 0;
page.on('console', (m) => m.type() === 'error' && (bad++, console.log('console:', m.text().slice(0, 1500))));
page.on('pageerror', (e) => (bad++, console.log('error:', e.stack)));
const xy = (s) => s.split(',').map(Number);
try {
	await page.goto(base + path);
	await page.waitForFunction(() => window.__ready === true, null, { timeout: 20000 });
	for (const step of steps) {
		const [verb, ...rest] = step.split(' ');
		const all = rest.join(' ');
		if (verb === 'wait') await page.waitForTimeout(Number(all));
		else if (verb === 'shot') await page.screenshot({ path: `shots/${all}.png` });
		else if (verb === 'key') {
			await page.keyboard.down(rest[0]);
			await page.waitForTimeout(Number(rest[1] ?? 50));
			await page.keyboard.up(rest[0]);
		} else if (verb === 'click' && all === '@') await page.mouse.click(...(await page.evaluate(() => window.__p)));
		else if (verb === 'click') /^[\d.]+,[\d.]+$/.test(all) ? await page.mouse.click(...xy(all)) : await page.locator(all).first().click();
		else if (verb === 'hover') await page.mouse.move(...xy(all));
		else if (verb === 'wheel') for (let i = 0; i < Number(rest[1] ?? 1); i++) await page.mouse.wheel(0, Number(rest[0])), await page.waitForTimeout(30);
		else if (verb === 'drag') {
			await page.mouse.move(...xy(rest[0]));
			await page.mouse.down();
			await page.mouse.move(...xy(rest[1]), { steps: 12 });
			await page.mouse.up();
		} else if (verb === 'level') await page.evaluate((l) => { const { drift } = window.__lake; drift.toLevel(l); drift.level = l; }, Number(all));
		else if (verb === 'at') await page.evaluate(([id, l]) => { const { goTo, drift } = window.__lake; goTo(id, Number(l ?? 0)); if (drift.journey) drift.journey.t = 0.9999; }, rest);
		else if (verb === 'eval') console.log(JSON.stringify(await page.evaluate(all)));
		else throw new Error(`unknown step: ${step}`);
	}
} finally {
	await browser.close();
}
process.exit(bad ? 1 : 0);
