/**
 * Page text in English and Kannada. Kannada comes from the table in i18n-kn.ts, shipped with the
 * page; a string missing there is sent to Google Cloud Translation through /fwa-api/translate
 * when the server has a key, and otherwise stays in English. Numbers always use the digits 0-9.
 *
 * Write text in English through t(): t('Total water need'), or with values,
 * t('{n} months', { n: 5 }). In English t() just fills in the values. In another language it
 * returns the translation when known; otherwise it shows the English, asks the server for the
 * missing strings in one batch, and the page updates when they arrive. Translations are kept in
 * localStorage, so a language loads instantly the second time.
 */
import { browser } from '$app/environment';
import { SvelteMap } from 'svelte/reactivity';
import { kn, knPlaces } from './i18n-kn';

export interface Language {
	code: string;
	name: string;
}

const ENGLISH: Language = { code: 'en', name: 'English' };
const LANGUAGES: Language[] = [ENGLISH, { code: 'kn', name: 'ಕನ್ನಡ' }];
/** Translations that ship with the page */
const BUNDLED: Record<string, Record<string, string>> = { kn };
const PLACES: Record<string, Record<string, string>> = { kn: knPlaces };
const LANG_KEY = 'i18n.lang';
const CACHE_KEY = (lang: string) => `i18n.v1.${lang}`;
/** Values stay as they are: Google is told not to translate inside this tag */
const HOLD = (name: string) => `<span translate="no">{${name}}</span>`;
const HOLD_RE = /<span translate="no">\s*\{(\w+)\}\s*<\/span>/g;

type Vars = Record<string, string | number>;

function fill(text: string, vars?: Vars): string {
	if (!vars) return text;
	return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Google answers in HTML: turn entities back into characters */
function decode(html: string): string {
	return html
		.replace(HOLD_RE, '{$1}')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&');
}

function encode(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/\{(\w+)\}/g, (_, k) => HOLD(k));
}

class I18n {
	lang = $state('en');
	languages = LANGUAGES;
	/** The language picker shows; the built-in Kannada needs no server */
	enabled = true;
	/** The server can translate strings missing from the built-in table */
	#remote = false;
	/** Strings still on their way */
	pending = $state(0);
	error = $state<string | null>(null);

	#tables = new SvelteMap<string, Map<string, string>>();
	#queue = new Set<string>();
	#asked = new Set<string>();
	#timer: ReturnType<typeof setTimeout> | null = null;
	#started = false;

	/** The locale for dates, e.g. kn-IN; -u-nu-latn keeps the digits 0-9 */
	get locale() {
		return `${this.lang}-IN-u-nu-latn`;
	}

	async init() {
		if (!browser || this.#started) return;
		this.#started = true;
		const saved = localStorage.getItem(LANG_KEY);
		if (saved && this.languages.some((l) => l.code === saved)) this.setLang(saved);
		try {
			const res = await fetch('/fwa-api/translate/languages');
			const body = await res.json();
			this.#remote = !!body.enabled;
		} catch {
			this.#remote = false;
		}
	}

	setLang(code: string) {
		if (!this.languages.some((l) => l.code === code)) code = 'en';
		this.lang = code;
		this.error = null;
		// Picking a language again retries anything that failed before
		this.#asked.clear();
		if (browser) {
			localStorage.setItem(LANG_KEY, code);
			document.documentElement.lang = code;
		}
		if (code !== 'en' && !this.#tables.has(code)) {
			let stored: Record<string, string> = {};
			try {
				stored = JSON.parse(localStorage.getItem(CACHE_KEY(code)) ?? '{}');
			} catch {
				// A damaged cache is fetched again
			}
			this.#tables.set(code, new Map(Object.entries(stored)));
		}
	}

	/** English text in, the current language out; {name} placeholders are filled from vars */
	t = (text: string, vars?: Vars): string => {
		const lang = this.lang;
		if (lang === 'en' || !text) return fill(text, vars);
		const own = BUNDLED[lang]?.[text];
		if (own !== undefined) return fill(own, vars);
		const hit = this.#tables.get(lang)?.get(text);
		if (hit !== undefined) return fill(hit, vars);
		this.#ask(text);
		return fill(text, vars);
	};

	#ask(text: string) {
		const id = `${this.lang}\u0000${text}`;
		if (this.#asked.has(id)) return;
		this.#asked.add(id);
		if (import.meta.env.DEV && BUNDLED[this.lang]) console.warn(`[i18n] no ${this.lang} text for:`, text);
		// Without a server key the string stays in English
		if (!this.#remote) return;
		this.#queue.add(text);
		this.#timer ??= setTimeout(() => void this.#flush(), 40);
	}

	async #flush() {
		this.#timer = null;
		const lang = this.lang;
		const texts = [...this.#queue];
		this.#queue.clear();
		if (!texts.length || lang === 'en') return;
		this.pending += texts.length;
		try {
			for (let i = 0; i < texts.length; i += 300) {
				const part = texts.slice(i, i + 300);
				const res = await fetch('/fwa-api/translate', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ target: lang, texts: part.map(encode) })
				});
				const body = await res.json().catch(() => null);
				if (!res.ok) throw new Error(body?.detail ?? `HTTP ${res.status}`);
				const table = new Map(this.#tables.get(lang) ?? []);
				for (const src of part) {
					const got = body.translations?.[encode(src)];
					if (typeof got === 'string') table.set(src, decode(got));
				}
				// A new Map so every t() that read this language runs again
				this.#tables.set(lang, table);
				try {
					localStorage.setItem(CACHE_KEY(lang), JSON.stringify(Object.fromEntries(table)));
				} catch {
					// Storage full: translations still work for this visit
				}
			}
		} catch (e) {
			this.error = `Could not translate: ${e instanceof Error ? e.message : String(e)}`;
		} finally {
			this.pending = Math.max(0, this.pending - texts.length);
		}
	}
}

export const i18n = new I18n();
export const t = i18n.t;

/** A district or state name in the current language when the page knows it, else as given (never sent out) */
export function placeName(name: string): string {
	return (i18n.lang !== 'en' && PLACES[i18n.lang]?.[name]) || name;
}

/** "March 2026" in the current language */
export function monthLabel(monthIndex: number, year: number): string {
	return new Date(year, monthIndex, 1).toLocaleDateString(i18n.locale, { month: 'long', year: 'numeric' });
}

/** "17 December 2026" in the current language, from yyyy-mm-dd */
export function dateLabel(iso: string): string {
	const [y, m, d] = iso.split('-').map(Number);
	if (!y || !m || !d) return iso;
	return new Date(y, m - 1, d).toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long', year: 'numeric' });
}
