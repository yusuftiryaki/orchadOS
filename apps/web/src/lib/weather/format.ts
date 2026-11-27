// Turkish number, date and suffix forms of the weather box (docs/metodoloji.md
// 9.1 "Yuvarlama"): temperatures whole degrees, one decimal between −3 and
// +3 °C; chill hours to 10; precipitation to 1 mm; ratios to multiples of 5.
// Negative numbers take the minus sign (U+2212), thousands a dot, decimals a
// comma: "−1,5 °C", "1.420 saat".

const MINUS = "−";

export const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

// Ablative suffix of each month name ("1 Ekim'den", "1 Kasım'dan").
const ABLATIVE = [
  "tan",
  "tan",
  "tan",
  "dan",
  "tan",
  "dan",
  "dan",
  "tan",
  "den",
  "den",
  "dan",
  "tan",
];

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// A number with `decimals` fixed decimals in Turkish form.
export function trNumber(value: number, decimals = 0): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const zero = Number(fixed) === 0;
  const sign = value < 0 && !zero ? MINUS : "";
  return `${sign}${group(whole)}${fraction ? `,${fraction}` : ""}`;
}

export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

// Temperature without the unit: "−7", "−1,5", "0,4", "40".
export function formatTemp(value: number): string {
  const tenths = Math.round(value * 10) / 10;
  return Math.abs(tenths) < 3 ? trNumber(tenths, 1) : trNumber(Math.round(value));
}

// A threshold of the params as written: 7.2 → "7,2", 2 → "2", −15 → "−15".
export function formatThreshold(value: number): string {
  return Number.isInteger(value) ? trNumber(value) : trNumber(value, 1);
}

export function formatMm(value: number): string {
  return trNumber(Math.round(value));
}

export function formatChillHours(value: number): string {
  return trNumber(roundTo(value, 10));
}

// Ratio to the normal, rounded to a multiple of 5 (a number, for the band).
export function roundRatio(pct: number): number {
  return roundTo(pct, 5);
}

// "6 Nisan" (the box never shows a year).
export function dayMonth(day: string): string {
  const month = Number(day.slice(5, 7));
  return `${Number(day.slice(8, 10))} ${MONTHS[month - 1]}`;
}

// "1 Ekim 2025".
export function longDate(day: string): string {
  return `${dayMonth(day)} ${Number(day.slice(0, 4))}`;
}

// "1 Ekim'den".
export function dayMonthAblative(day: string): string {
  const month = Number(day.slice(5, 7));
  return `${dayMonth(day)}'${ABLATIVE[month - 1]}`;
}

export function monthName(month: number): string {
  return MONTHS[month - 1];
}

// The last word of a whole number read aloud in Turkish ("40" → "kırk",
// "1420" → "yirmi"): the word the suffix follows.
function lastWord(n: number): string {
  const ones = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
  const tens = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
  const abs = Math.abs(Math.trunc(n));
  if (abs === 0) return "sıfır";
  if (abs % 10 !== 0) return ones[abs % 10];
  if (abs % 100 !== 0) return tens[(abs % 100) / 10];
  if (abs % 1000 !== 0) return "yüz";
  if (abs % 1_000_000 !== 0) return "bin";
  if (abs % 1_000_000_000 !== 0) return "milyon";
  return "milyar";
}

// Third person possessive suffix after a number: "%75'i", "%20'si", "%130'u".
export function possessive(n: number): string {
  const word = lastWord(n);
  const vowels = word.match(/[aıoueiöü]/g)!;
  const last = vowels[vowels.length - 1];
  const v = "aı".includes(last) ? "ı" : "ei".includes(last) ? "i" : "ou".includes(last) ? "u" : "ü";
  return /[aıoueiöü]$/.test(word) ? `s${v}` : v;
}

// Possessive + genitive after a number: "40'ının", "2'sinin", "10'unun".
export function possessiveGenitive(n: number): string {
  const p = possessive(n);
  const v = p[p.length - 1];
  return `${p}n${v}n`;
}
