// Languages: English (default) and German.
// The code contains the English text as the key: t('Library'). lang-de.js maps it to German; if an entry is missing,
// the English text is shown (so the interface is never empty). Placeholders: t('{n} songs', { n: 3 }).
import { DE } from './lang-de.js';

let lang = 'en';

export const getLang = () => lang;
export const locale = () => (lang === 'de' ? 'de-DE' : 'en-US');

export function setLang(l) {
  lang = l === 'de' ? 'de' : 'en';
  document.documentElement.lang = lang;
}

const has = (k) => Object.prototype.hasOwnProperty.call(DE, k);
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)) : s);

export function t(key, vars) {
  return fill(lang === 'de' && has(key) ? DE[key] : key, vars);
}

// number + word in the right form: plural(3, '{n} song', '{n} songs') → "3 songs"
export function plural(n, one, many) {
  return t(n === 1 ? one : many, { n: Number(n).toLocaleString(locale()) });
}

// Texts from the server with names or numbers in them (mix and style names, error messages): [pattern, German]
const word = (s) => (has(s) ? DE[s] : s);
const PATTERNS = [
  [/^German (.+) Mix$/, (m, a) => `Deutsch-${word(a)}-Mix`],
  [/^(.+) Mix$/, (m, a) => `${word(a)}-Mix`],
  [/^German (.+)$/, (m, a) => `Deutsch-${word(a)}`],
  [/^(.+) and more$/, (m, a) => `${a} und mehr`],
  [/^File type (.+) is not supported\.$/, (m, a) => `Dateityp ${a} wird nicht unterstützt.`],
  [/^Can't connect to Spotify(.*)\. Check your internet, firewall or antivirus\.$/, (m, a) => `Keine Verbindung zu Spotify${a}. Internet, Firewall oder Virenschutz prüfen.`],
  [/^Spotify responded with status (\d+)\.(.*)$/, (m, a) => `Spotify antwortete mit Status ${a}.`],
  [/^YouTube responded with status (\d+)$/, (m, a) => `YouTube antwortete mit Status ${a}`],
  [/^Deezer responded with status (.+)$/, (m, a) => `Deezer antwortete mit Status ${a}`],
];

// Messages and names from the server: exact translation or a pattern
export function tMsg(msg) {
  msg = String(msg == null ? '' : msg);
  if (lang !== 'de') return msg;
  if (has(msg)) return DE[msg];
  for (const [re, fn] of PATTERNS) if (re.test(msg)) return msg.replace(re, fn);
  return msg;
}

// fixed texts in index.html: data-i18n (content), data-i18n-ph (placeholder), data-i18n-label (aria-label), data-i18n-title
export function translateStatic(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) { el.dataset.i18nSrc ||= el.textContent; el.textContent = t(el.dataset.i18nSrc); }
  for (const [attr, data] of [['placeholder', 'i18nPh'], ['aria-label', 'i18nLabel'], ['title', 'i18nTitle']]) {
    for (const el of root.querySelectorAll(`[data-${data.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}]`)) el.setAttribute(attr, t(el.dataset[data]));
  }
}
