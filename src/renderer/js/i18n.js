import vi from './locales/vi.js';
import en from './locales/en.js';
import { vi as webVi, en as webEn } from '../../web/locales.js';

// The web edition overrides some wording (download instead of save) and adds
// its own strings.
const dicts = { vi: { ...vi, ...webVi }, en: { ...en, ...webEn } };
let lang = 'vi';

/** Replaces a string in every language (e.g. the brand name). */
export function overrideString(key, value) {
  for (const d of Object.values(dicts)) d[key] = value;
}

export function setLanguage(l) {
  lang = dicts[l] ? l : 'vi';
  document.documentElement.lang = lang;
}

export function getLanguage() {
  return lang;
}

export function t(key, params) {
  let s = dicts[lang][key];
  if (s === undefined) s = dicts.en[key];
  if (s === undefined) s = key;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? params[k] : ''));
  return s;
}

export function hasKey(key) {
  return dicts[lang][key] !== undefined || dicts.en[key] !== undefined;
}

/** An error raised by the editor itself, with its message in the page language. */
export function localError(key, params) {
  return Object.assign(new Error(t(key, params)), { localized: true });
}

// What browsers throw when a buffer or a canvas of the size asked for cannot be had.
const OUT_OF_MEMORY = /out of memory|allocation failed|invalid (typed )?array length|array buffer allocation|allocation size overflow/i;
// What pdf.js raises for a file it cannot work with (besides "not a PDF" and "password").
const PDF_READER_ERRORS = ['UnknownErrorException', 'FormatError', 'ResponseException', 'XRefParseException', 'MissingDataException'];

/**
 * 'known' for an error the editor has words for, 'memory' when the browser
 * ran out of memory, 'pdf' for a file the PDF reader gave up on and
 * 'technical' for anything else (a message of a library, in English).
 */
export function errorKind(err) {
  if (!err || err.localized) return 'known';
  if (err.code && dicts[lang][`error.${err.code}`]) return 'known';
  if (err.name === 'PasswordException' || err.name === 'InvalidPDFException') return 'known';
  if (OUT_OF_MEMORY.test(err.message || String(err))) return 'memory';
  return PDF_READER_ERRORS.includes(err.name) ? 'pdf' : 'technical';
}

/**
 * What to tell the user about an error. Messages of libraries are technical
 * and in English: they are shown as a detail after a sentence in the page
 * language, never alone.
 */
export function errorMessage(err) {
  if (!err) return t('error.unknown');
  const message = err.message || String(err);
  if (err.localized) return message;
  if (err.code && dicts[lang][`error.${err.code}`]) return t(`error.${err.code}`, err.params || {});
  if (err.name === 'PasswordException') return t('error.password');
  if (err.name === 'InvalidPDFException') return t('error.invalidPdf');
  const kind = errorKind(err);
  if (kind === 'memory') return t('error.outOfMemory');
  return t(kind === 'pdf' ? 'error.pdfUnreadable' : 'error.technical', { message });
}

export function formatDate(d) {
  if (!d) return '';
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });
}

export const LANGUAGES = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
];
