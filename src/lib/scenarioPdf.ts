/**
 * A crop scenario from the planner as an A4 PDF.
 *
 * jsPDF's built-in fonts cannot shape Kannada (or any Indic script), so every piece of text is
 * drawn by the browser on a canvas, which shapes it correctly, and placed in the PDF as an image.
 * The report arrives already translated: this file only lays it out.
 */
import { jsPDF } from 'jspdf';

export interface ScenarioReport {
	fileName: string;
	title: string;
	subtitle: string;
	/** Label / value pairs: sowing date, acreage, district */
	inputs: [string, string][];
	sharesTitle: string;
	shares: { name: string; color: string; pct: number }[];
	cropsTitle: string;
	crops: Table;
	summary: [string, string][];
	warning?: string;
	income?: { title: string; subtitle: string; table: Table; notes: string[] };
	incomeMissing?: { title: string; text: string };
	months?: { title: string; subtitle: string; table: Table };
	footer: string;
	pageLabel: (n: number, total: number) => string;
}

export interface Table {
	columns: { label: string; align?: 'left' | 'right'; width?: number }[];
	rows: Row[];
	/** Bold last row with a top rule, for totals */
	totalRow?: Row;
}

export interface Row {
	cells: string[];
	/** Colour dot before the first cell */
	color?: string;
}

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;
const W = PAGE_W - 2 * M;
const PT = 0.3528; // mm per point
const SCALE = 4; // canvas pixels per point: sharp when printed
const NAVY = '#00296b';
const GREY = '#64748b';
const RULE = '#e2e8f0';

interface Style {
	size: number;
	bold?: boolean;
	color?: string;
}

let fontFamily = 'sans-serif';
const canvas = () => document.createElement('canvas');
const measureCtx = (() => {
	let ctx: CanvasRenderingContext2D | null = null;
	return () => (ctx ??= canvas().getContext('2d')!);
})();

const cssFont = (s: Style) => `${s.bold ? 700 : 400} ${s.size * SCALE}px ${fontFamily}`;

/** Width of text in mm */
function textWidth(text: string, s: Style): number {
	const ctx = measureCtx();
	ctx.font = cssFont(s);
	return (ctx.measureText(text).width / SCALE) * PT;
}

const lineHeight = (s: Style) => s.size * 1.55 * PT;

/** Split text into lines no wider than maxW mm, on spaces */
function wrap(text: string, maxW: number, s: Style): string[] {
	const words = text.split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = '';
	for (const w of words) {
		const next = line ? `${line} ${w}` : w;
		if (line && textWidth(next, s) > maxW) {
			lines.push(line);
			line = w;
		} else line = next;
	}
	if (line) lines.push(line);
	return lines.length ? lines : [''];
}

class Writer {
	doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
	y = M;
	#images = new Map<string, { alias: string; data: string; w: number; h: number }>();

	/** One line of text, top-left at (x, y) in mm; align right puts its right edge at x */
	text(text: string, x: number, y: number, s: Style, align: 'left' | 'right' | 'center' = 'left') {
		if (!text) return;
		const key = `${cssFont(s)}|${s.color}|${text}`;
		let img = this.#images.get(key);
		if (!img) {
			const ctx = measureCtx();
			ctx.font = cssFont(s);
			const pxW = Math.ceil(ctx.measureText(text).width) + 2 * SCALE;
			const pxH = Math.ceil(s.size * 1.55 * SCALE);
			const c = canvas();
			c.width = pxW;
			c.height = pxH;
			const g = c.getContext('2d')!;
			g.font = cssFont(s);
			g.fillStyle = s.color ?? NAVY;
			g.textBaseline = 'middle';
			g.fillText(text, SCALE, pxH / 2);
			img = { alias: `t${this.#images.size}`, data: c.toDataURL('image/png'), w: (pxW / SCALE) * PT, h: (pxH / SCALE) * PT };
			this.#images.set(key, img);
		}
		const left = align === 'right' ? x - img.w + PT * 1 : align === 'center' ? x - img.w / 2 : x - PT * 1;
		this.doc.addImage(img.data, 'PNG', left, y, img.w, img.h, img.alias, 'FAST');
	}

	ensure(h: number) {
		if (this.y + h > PAGE_H - M - 8) {
			this.doc.addPage();
			this.y = M;
		}
	}

	paragraph(text: string, s: Style, after = 1.5, width = W) {
		for (const line of wrap(text, width, s)) {
			this.ensure(lineHeight(s));
			this.text(line, M, this.y, s);
			this.y += lineHeight(s);
		}
		this.y += after;
	}

	heading(text: string) {
		this.ensure(18);
		this.y += 3;
		this.text(text, M, this.y, { size: 12.5, bold: true, color: NAVY });
		this.y += lineHeight({ size: 12.5 }) + 0.5;
		this.doc.setDrawColor('#1b75e0');
		this.doc.setLineWidth(0.4);
		this.doc.line(M, this.y, M + W, this.y);
		this.y += 2.5;
	}

	table(t: Table, size = 9) {
		const body: Style = { size, color: '#1e293b' };
		const head: Style = { size: size - 0.5, bold: true, color: GREY };
		const pad = 1.6;
		const dot = 3.2;
		// Column widths: fixed ones as given, the rest share what is left
		const fixed = t.columns.reduce((s, c) => s + (c.width ?? 0), 0);
		const flex = t.columns.filter((c) => !c.width).length;
		const widths = t.columns.map((c) => c.width ?? (W - fixed) / Math.max(1, flex));
		const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((s, w) => s + w, 0));

		const layout = (cells: string[], s: Style, color?: string) =>
			cells.map((cell, i) => wrap(cell, widths[i] - 2 * pad - (i === 0 && color ? dot : 0), s));

		const drawRow = (cells: string[], s: Style, opts: { color?: string; fill?: string; rule?: boolean } = {}) => {
			const lines = layout(cells, s, opts.color);
			const h = Math.max(...lines.map((l) => l.length)) * lineHeight(s) + 2 * pad;
			return { h, draw: () => {
				if (opts.fill) {
					this.doc.setFillColor(opts.fill);
					this.doc.rect(M, this.y, W, h, 'F');
				}
				if (opts.rule) {
					this.doc.setDrawColor('#94a3b8');
					this.doc.setLineWidth(0.35);
					this.doc.line(M, this.y, M + W, this.y);
				}
				lines.forEach((cellLines, i) => {
					const align = t.columns[i].align ?? (i === 0 ? 'left' : 'right');
					let x = align === 'right' ? xs[i] + widths[i] - pad : xs[i] + pad;
					if (i === 0 && opts.color) {
						this.doc.setFillColor(opts.color);
						this.doc.circle(x + 1.1, this.y + pad + lineHeight(s) / 2, 1.1, 'F');
						x += dot;
					}
					cellLines.forEach((line, j) => this.text(line, x, this.y + pad + j * lineHeight(s), s, align));
				});
				this.doc.setDrawColor(RULE);
				this.doc.setLineWidth(0.2);
				this.doc.line(M, this.y + h, M + W, this.y + h);
				this.y += h;
			} };
		};

		const header = () => drawRow(t.columns.map((c) => c.label), head, { fill: '#f1f5f9' });
		let hdr = header();
		this.ensure(hdr.h + 8);
		hdr.draw();
		for (const r of t.rows) {
			const row = drawRow(r.cells, body, { color: r.color });
			if (this.y + row.h > PAGE_H - M - 8) {
				this.doc.addPage();
				this.y = M;
				hdr = header();
				hdr.draw();
			}
			row.draw();
		}
		if (t.totalRow) {
			const row = drawRow(t.totalRow.cells, { ...body, bold: true, color: NAVY }, { rule: true, fill: '#f8fafc' });
			this.ensure(row.h);
			row.draw();
		}
		this.y += 3;
	}

	/** Label: value pairs in two columns */
	facts(pairs: [string, string][]) {
		const colW = W / 2;
		for (let i = 0; i < pairs.length; i += 2) {
			const pair = pairs.slice(i, i + 2);
			const h = lineHeight({ size: 8 }) + lineHeight({ size: 11 }) + 2;
			this.ensure(h);
			pair.forEach(([label, value], j) => {
				const x = M + j * colW;
				this.text(label, x, this.y, { size: 8, color: GREY });
				this.text(value, x, this.y + lineHeight({ size: 8 }), { size: 11, bold: true, color: NAVY });
			});
			this.y += h;
		}
	}

	/** The allocation bar: coloured blocks sized by share, labelled when there is room */
	bar(shares: ScenarioReport['shares']) {
		const h = 11;
		this.ensure(h + 4);
		const total = shares.reduce((s, x) => s + x.pct, 0) || 1;
		let x = M;
		for (const s of shares) {
			const w = (s.pct / Math.max(100, total)) * W;
			this.doc.setFillColor(s.color);
			this.doc.rect(x, this.y, w, h, 'F');
			const label: Style = { size: 7.5, bold: true, color: '#ffffff' };
			const pct = `${s.pct.toFixed(1)}%`;
			if (textWidth(s.name, label) < w - 2) {
				this.text(s.name, x + w / 2, this.y + 0.8, label, 'center');
				this.text(pct, x + w / 2, this.y + 5.4, { size: 7, color: '#ffffff' }, 'center');
			} else if (textWidth(pct, label) < w - 1) {
				this.text(pct, x + w / 2, this.y + 3, label, 'center');
			}
			x += w;
		}
		if (total < 100) {
			this.doc.setFillColor('#e2e8f0');
			this.doc.rect(x, this.y, M + W - x, h, 'F');
		}
		this.y += h + 4;
	}
}

export async function exportScenarioPdf(r: ScenarioReport): Promise<void> {
	await document.fonts?.ready;
	fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
	const w = new Writer();

	w.text(r.title, M, w.y, { size: 18, bold: true, color: NAVY });
	w.y += lineHeight({ size: 18 });
	w.text(r.subtitle, M, w.y, { size: 9, color: GREY });
	w.y += lineHeight({ size: 9 }) + 4;
	w.facts(r.inputs);
	w.y += 1;

	w.heading(r.sharesTitle);
	w.bar(r.shares);

	w.heading(r.cropsTitle);
	w.table(r.crops);
	w.facts(r.summary);
	if (r.warning) w.paragraph(r.warning, { size: 8.5, color: '#b45309' });

	if (r.months) {
		w.heading(r.months.title);
		w.paragraph(r.months.subtitle, { size: 8, color: GREY }, 1.5);
		const crops = r.months.table.columns.length - 2;
		w.table(r.months.table, crops > 6 ? 7.5 : 8.5);
	}

	if (r.income) {
		w.heading(r.income.title);
		w.paragraph(r.income.subtitle, { size: 8, color: GREY }, 1.5);
		w.table(r.income.table);
		for (const n of r.income.notes) w.paragraph(n, { size: 7.5, color: GREY }, 0.8);
	} else if (r.incomeMissing) {
		w.heading(r.incomeMissing.title);
		w.paragraph(r.incomeMissing.text, { size: 9, color: GREY });
	}

	const pages = w.doc.getNumberOfPages();
	for (let i = 1; i <= pages; i++) {
		w.doc.setPage(i);
		w.doc.setDrawColor(RULE);
		w.doc.setLineWidth(0.2);
		w.doc.line(M, PAGE_H - M - 4, M + W, PAGE_H - M - 4);
		w.text(r.footer, M, PAGE_H - M - 2.5, { size: 7, color: GREY });
		w.text(r.pageLabel(i, pages), M + W, PAGE_H - M - 2.5, { size: 7, color: GREY }, 'right');
	}
	w.doc.save(r.fileName);
}
