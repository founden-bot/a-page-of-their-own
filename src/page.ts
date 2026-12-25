/**
 * The page for one customer: what a model may write on it, and what plain code checks before the customer sees it.
 *
 * The model gets three things: AWS's lead, the sales play Partner Central's agent wrote for that lead, and the
 * partner's own facts. It writes words only. It has no place to put a price, a sum or a date, and every number in its
 * words has to stand in the lead or in the partner's facts, or the page is sent back.
 */
import { type Lead, leadFacts, person } from "./lead.ts";
import { numbersIn } from "./numbers.ts";
import { offers, owner, partner, said } from "./offer.ts";

export interface Blank {
  key: string;
  kind: "count" | "money" | "minutes" | "hours";
  /** Filled in already when their own words gave it. */
  known: number | null;
  label: string;
}
export interface Moment { when: string; what: string }
export type Part = "cost" | "why" | "who" | "today" | "buy";

export interface PageText {
  headline: string;
  opening: string;
  cost: { sentence: string; blanks: Blank[]; every: "year" | "month" | "week" | "day"; what: string };
  building: { one: string; many: string; known: number | null };
  today: { question: string; choices: string[] };
  again: { event: string; today: Moment[]; withUs: Moment[] };
  why: { question: string; choices: string[] };
  who: { question: string; roles: string[] };
  asks: string[];
  caseTitle: string;
  offer: string;
  picture: string;
  five: { question: string; part: Part }[];
  subject: string;
  note: string;
}

export const SYSTEM = `You write a web page for one single person: a customer who told AWS about a problem, and whom AWS passed on to a partner. The partner is ${partner.name}. Nobody else will ever see the page. It must not read like marketing. It reads like a capable colleague who listened, wrote their sentence down, and laid out what they need to get this solved.

What the page is for. The customer has to convince somebody inside their own company. So the page helps them build that case: what the problem costs them now, what the next time would look like, when it has to be solved and why then, who has to agree. They fill in blanks and tap choices, and the page works out the sums and a one-page case they can hand to their boss. At the same time, those are the questions the partner has to get answered. Partner Central's sales play lists them. Turn each into something the customer gains from doing.

Rules for every word:
- Write to the customer as "you", with "we" for ${partner.name}. Where the customer fills in a sentence about themselves, it is written in their voice ("This year it cost us...").
- Short, plain, concrete words from their trade. No slogans, no praise, no urgency, no exclamation marks, no dashes as punctuation.
- Never a number that is not in AWS's lead or the partner's facts, also not a clock time, a percentage or "24/7". You may not know what something costs them: that is a blank.
- Never claim anything about the partner beyond the partner's facts, and nothing about the customer beyond the lead. If you don't know it, it is a question or a choice.

What each part is:
- headline: their own words, copied exactly from what they told AWS: the one sentence, or the part of it, that says it best. At most 95 characters. Don't change a letter.
- opening: at most two sentences to them by first name: that ${partner.name} got their question from AWS and made this page for it, and what they will have at the end of it.
- cost.sentence: one sentence in their voice with 1 to 3 blanks written as {key}. The yearly cost is the blanks multiplied together, so choose blanks for which that is true, such as {loads} and {each}, and set "every" to the period the sentence is about. If the problem costs time and not goods: how many places, {minutes} each time, {rate} an hour. "known" is a number only when the lead says it, otherwise null. label says in two or three words what goes in. "what" names what the money is lost on, as in "spoiled shrimp".
- building: the kind of place it is about, one and many, in small letters. known only if the lead says how many.
- today: how they find out today when it goes wrong. 3 or 4 choices of at most seven words each, as a colleague would say it.
- again: the same night, or the same day, twice. event is what goes wrong, in at most six words. today: 3 moments the way it goes now, by what they told AWS. withUs: 3 moments with the partner's product, only things from the partner's facts. "when" is a word or two such as "Late evening" or "Within a minute", "what" at most twelve words.
- why: why they would want it solved by a certain day. 3 or 4 choices that are likely in their trade, at most nine words each, in their voice. Never state one as a fact.
- who: who else has to agree. 3 likely roles.
- asks: 3 questions this person would really ask next, which the partner's facts answer.
- caseTitle: the title of the one-page case they hand to their boss, in their voice, at most 60 characters.
- offer and picture: pick from the lists.
- five: the questions to ask from the sales play, each copied exactly as it stands there, with the part of the page that gets it answered. Leave out a question no part answers.
- subject and note: the email the link goes out with, from ${owner}. The subject is about their problem, at most 60 characters. The note is two or three sentences, without a greeting, without a signature and without the link.`;

const text = (description: string) => ({ type: "string", description });
const list = (items: unknown) => ({ type: "array", items });
const thing = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const known = { anyOf: [{ type: "number" }, { type: "null" }] };

export const SCHEMA = thing({
  headline: text("Their own words, letter for letter."),
  opening: text("At most two sentences."),
  cost: thing({
    sentence: text("With each blank as {key}."),
    blanks: list(thing({ key: text("One lower-case word."), kind: { type: "string", enum: ["count", "money", "minutes", "hours"] }, known, label: text("Two or three words.") })),
    every: { type: "string", enum: ["year", "month", "week", "day"] },
    what: text("What the money is lost on."),
  }),
  building: thing({ one: text("Such as: warehouse"), many: text("Such as: warehouses"), known }),
  today: thing({ question: text("A question."), choices: list({ type: "string" }) }),
  again: thing({ event: text("What goes wrong."), today: list(thing({ when: text(""), what: text("") })), withUs: list(thing({ when: text(""), what: text("") })) }),
  why: thing({ question: text("A question."), choices: list({ type: "string" }) }),
  who: thing({ question: text("A question."), roles: list({ type: "string" }) }),
  asks: list({ type: "string" }),
  caseTitle: text("In their voice."),
  offer: { type: "string", enum: offers.map((o) => o.id) },
  picture: { type: "string", enum: [...partner.pictures.map((p) => p.file), "none"] },
  five: list(thing({ question: text("Copied from the play."), part: { type: "string", enum: ["cost", "why", "who", "today", "buy"] } })),
  subject: text(""),
  note: text(""),
});

export const request = (lead: Lead, play: string): string => `AWS's lead:
${leadFacts(lead).join("\n")}

What ${partner.name} says about itself:
${said()}

Offers to pick from:
${offers.map((o) => `${o.id}: for ${o.fits}`).join("\n")}

Pictures to pick from (none if none fits):
${partner.pictures.map((p) => `${p.file}: ${p.shows}`).join("\n")}

The sales play Partner Central's agent wrote for this lead:
${play}`;

const letters = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Every string the customer reads, with where it stands. The play's questions are for the partner's desk only. */
function* read(v: unknown, at = ""): Generator<[string, string]> {
  if (typeof v === "string") yield [at, v];
  else if (Array.isArray(v)) for (const [i, x] of v.entries()) yield* read(x, `${at}[${i}]`);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (at || k !== "five") yield* read(x, at ? `${at}.${k}` : k);
}

/** What is wrong with a page, in words the model can act on. Empty means the customer may see it. */
export function problems(p: PageText, lead: Lead, play: string): string[] {
  const out: string[] = [];
  if (!letters(p.headline) || !letters(lead.words).includes(letters(p.headline))) out.push(`headline must be copied letter for letter from what ${person(lead)} told AWS: "${lead.words}"`);
  const allowed = new Set([...numbersIn(leadFacts(lead).join(" ")), ...numbersIn(said())].map((n) => n.value));
  for (const [at, t] of read(p)) {
    if (/^(picture|offer|cost\.blanks\[\d+\]\.k)/.test(at)) continue;
    for (const n of numbersIn(t)) if (!allowed.has(n.value)) out.push(`${at} says "${n.text}", which neither the lead nor the partner's facts say. Write it without that number.`);
    if (/[\u2013\u2014]/.test(t)) out.push(`${at} has a dash as punctuation. Write it without.`);
  }
  const keys = p.cost.blanks.map((b) => b.key), used = [...p.cost.sentence.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  if (!keys.length || keys.length > 3 || [...keys].sort().join() !== [...used].sort().join()) out.push("cost.sentence must hold each of its 1 to 3 blanks exactly once, as {key}.");
  const lent = new Set(numbersIn(lead.words).map((n) => n.value));
  for (const b of [...p.cost.blanks, { key: "building", known: p.building.known }]) if (b.known !== null && !lent.has(String(b.known))) out.push(`The lead does not say ${b.known} for "${b.key}": known must be null.`);
  for (const [name, n, least, most] of [["today.choices", p.today.choices.length, 3, 4], ["why.choices", p.why.choices.length, 3, 4], ["who.roles", p.who.roles.length, 3, 3], ["again.today", p.again.today.length, 3, 3], ["again.withUs", p.again.withUs.length, 3, 3], ["asks", p.asks.length, 3, 3]] as const) {
    if (n < least || n > most) out.push(`${name} needs ${least === most ? least : `${least} to ${most}`}, not ${n}.`);
  }
  const whole = letters(play);
  for (const q of p.five) if (!whole.includes(letters(q.question))) out.push(`five: "${q.question}" does not stand in the sales play like that. Copy it exactly.`);
  return out;
}

/** The answer to a question the customer typed: from the partner's facts, or a promise that a person will answer. */
export const ANSWER_SYSTEM = `A customer reads the page ${partner.name} made for them and asks a question. Answer in one to three short, plain sentences, as "we". Use only the partner's facts below. If they don't answer the question, set known to false and leave the answer empty: a person will answer it. Never guess, never promise, never give a number that is not in the facts.

${said()}`;
export const ANSWER_SCHEMA = thing({ known: { type: "boolean" }, answer: { type: "string" } });
export const passedOn = `We don't want to guess at that. ${owner} will answer it for you.`;

export function checkedAnswer(question: string, raw: { known?: unknown; answer?: unknown }): { known: boolean; answer: string } {
  const answer = String(raw.answer ?? "").trim(), allowed = new Set([...numbersIn(said()), ...numbersIn(question)].map((n) => n.value));
  const known = raw.known === true && answer !== "" && numbersIn(answer).every((n) => allowed.has(n.value));
  return { known, answer: known ? answer : passedOn };
}
