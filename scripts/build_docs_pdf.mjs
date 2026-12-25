/**
 * Rebuilds static/docs/aquaharvest-how-it-works.pdf, the downloadable copy of Aqua Harvest's How it works page.
 * Run it after changing src/routes/explorers/aquaharvest/how-it-works/+page.svelte, with the dev server up:
 *
 *   npm run dev                          # in another terminal
 *   npm install --no-save playwright-core  # once; not a project dependency
 *   node scripts/build_docs_pdf.mjs
 *
 * It prints the page with its print styles (every section, one after another) using Google Chrome.
 */
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 800, height: 900 } });
await p.goto((process.env.DOCS_URL ?? 'http://localhost:5173/explorers/aquaharvest/how-it-works')); await p.waitForTimeout(1500);
await p.emulateMedia({ media: 'print' });
// Load every screenshot before printing
await p.evaluate(async () => {
	const imgs = [...document.querySelectorAll('.shot img')];
	for (const i of imgs) i.loading = 'eager';
	await Promise.all(imgs.map((i) => (i.complete && i.naturalWidth ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
});
await p.waitForTimeout(800);
await p.pdf({
	path: new URL('../static/docs/aquaharvest-how-it-works.pdf', import.meta.url).pathname,
	format: 'A4',
	printBackground: true,
	margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
	displayHeaderFooter: true,
	headerTemplate: '<div style="width:100%;font:8px Helvetica,Arial;color:#7a8aa6;padding:0 16mm;">Aqua Harvest · How it works</div>',
	footerTemplate: '<div style="width:100%;font:8px Helvetica,Arial;color:#7a8aa6;padding:0 16mm;display:flex;justify-content:space-between;"><span>WELL Labs · ai.welllabs.org</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'
});
await b.close();
