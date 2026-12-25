/**
 * Numbers and dates in plain text. Two checks rest on this file: a customer's page may not show a number that neither
 * AWS's lead nor the partner gave, and every number and date the agent wants to write is traced back to who said it.
 */
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH = MONTHS.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join("|");

export interface Found {
  /** As it stands in the text. */
  text: string;
  /** A number, or a day as 2027-02-26 (--02-26 when the year was not said). */
  value: string;
}

const two = (n: number): string => String(n).padStart(2, "0");
const DAYS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/\b(\d{4})-(\d\d)-(\d\d)\b/g, (m) => `${m[1]}-${m[2]}-${m[3]}`],
  [/\b(\d{1,2})\/(\d{1,2})\/(?:20)?(\d\d)\b/g, (m) => `20${m[3]}-${two(Number(m[1]))}-${two(Number(m[2]))}`],
  [new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b`, "gi"), (m) => {
    const month = MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[1]!.slice(0, 3).toLowerCase())) + 1;
    return `${m[3] ?? "-"}-${two(month)}-${two(Number(m[2]))}`;
  }],
];

/** The days named in a text, and the text without them, so a day is not counted as three numbers. */
export function daysIn(text: string): { days: Found[]; rest: string } {
  const days: Found[] = [];
  let rest = text;
  for (const [shape, value] of DAYS) {
    for (const m of rest.matchAll(shape)) days.push({ text: m[0], value: value(m) });
    rest = rest.replace(shape, (m) => " ".repeat(m.length));
  }
  return { days, rest };
}

/** "2027-03-01" and "March 1" are the same day when one of the two left the year out. */
export const sameDay = (a: string, b: string): boolean => a === b || ((a.startsWith("-") || b.startsWith("-")) && a.slice(-5) === b.slice(-5));

function spelled(words: string[]): number | null {
  let total = 0, part = 0, any = false;
  for (const w of words) {
    const one = ONES.indexOf(w), ten = TENS.indexOf(w);
    if (one >= 0) part += one;
    else if (w && ten >= 2) part += ten * 10;
    else if (w === "hundred") part = (part || 1) * 100;
    else if (w === "thousand") { total += (part || 1) * 1000; part = 0; }
    else if (w === "million") { total += (part || 1) * 1_000_000; part = 0; }
    else if (w !== "and") return null;
    any = true;
  }
  return any ? total + part : null;
}
const WORD = `(?:${[...ONES, ...TENS.filter(Boolean), "hundred", "thousand", "million"].join("|")})`;
const SPELLED = new RegExp(`\\b${WORD}(?:[ -](?:and )?${WORD})*\\b`, "gi");

/** Every amount in a text. "One" alone is a word more often than a count, so it does not take part. */
export function numbersIn(text: string): Found[] {
  const { rest } = daysIn(text);
  const out: Found[] = [];
  const digits = rest.replace(/\$?\d+(?:,\d{3})*(?:\.\d+)?(?:[kKmM]\b)?/g, (m) => {
    const unit = /k$/i.test(m) ? 1000 : /m$/i.test(m) ? 1_000_000 : 1;
    out.push({ text: m, value: String(Number(m.replace(/[$,kKmM]/g, "")) * unit) });
    return " ".repeat(m.length);
  });
  for (const m of digits.matchAll(SPELLED)) {
    const n = spelled(m[0].toLowerCase().split(/[ -]+/));
    if (n !== null && m[0].toLowerCase() !== "one") out.push({ text: m[0], value: String(n) });
  }
  return out;
}

export const dollars = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;

export function day(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d\d)-(\d\d)/);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : iso;
}

export const addDays = (iso: string, days: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
