/**
 * What is known about a customer, as numbered sentences: L from AWS's lead, C from what the customer did on their page,
 * P from the partner's own price list. They are written by plain code from what was really filled in. The agent writes
 * the opportunity from these sentences, and every field it wants to write is traced back to them.
 */
import { INTEREST } from "./evidence.ts";
import { type Lead, leadFacts, person } from "./lead.ts";
import { day, dollars } from "./numbers.ts";
import { type Offer, firstYear, laterYears, offer, owner, partner, startBy } from "./offer.ts";
import type { PageText, Part } from "./page.ts";

export type Kind = "cost" | "today" | "why" | "who" | "buy" | "where" | "call" | "asked" | "approver";

export interface Answers {
  values: Record<string, number>;
  buildings: number | null;
  today: string;
  why: string;
  /** The day it has to be working, as 2027-02-26. */
  by: string;
  who: { name: string; role: string };
  buy: string;
  onAws: string;
  where: string;
  asked: { q: string; a: string; known: boolean }[];
  call: string;
  approver: { opened: string; ok: string; asked: string };
  /** When each part was first filled in, which is also the order the facts are numbered in. */
  first: Partial<Record<Kind, string>>;
}

export const nothingYet = (p: PageText): Answers => ({
  values: Object.fromEntries(p.cost.blanks.filter((b) => b.known !== null).map((b) => [b.key, b.known!])),
  buildings: p.building.known, today: "", why: "", by: "", who: { name: "", role: "" }, buy: "", onAws: "", where: "", asked: [], call: "",
  approver: { opened: "", ok: "", asked: "" }, first: {},
});

export interface Fact {
  ref: string;
  from: "AWS" | "customer" | "partner";
  kind: Kind | null;
  at: string;
  text: string;
}

const A_YEAR = { year: 1, month: 12, week: 52, day: 365 } as const;

/** What it costs them in a year, or null while a blank is open. */
export function yearly(p: PageText, a: Answers): number | null {
  let n = A_YEAR[p.cost.every];
  for (const b of p.cost.blanks) {
    const v = a.values[b.key];
    if (!v) return null;
    n *= b.kind === "minutes" ? v / 60 : v;
  }
  return n;
}

const shown = (kind: string, v: number): string => (kind === "money" ? dollars(v) : v.toLocaleString("en-US"));
export const costSentence = (p: PageText, a: Answers): string =>
  p.cost.sentence.replace(/\{(\w+)\}/g, (_, k: string) => (a.values[k] ? shown(p.cost.blanks.find((b) => b.key === k)?.kind ?? "count", a.values[k]!) : "..."));

export const buildings = (p: PageText, n: number): string => `${n} ${n === 1 ? p.building.one : p.building.many}`;
export const callAt = (id: string): string => (id ? `${day(id.slice(0, 10))} at ${id.slice(11)}` : "");

/** Their words in a sentence of ours, which ends with a full stop of its own. */
const theirs = (t: string): string => `"${t.replace(/[.\s]+$/, "")}"`;

function customerFact(k: Kind, p: PageText, a: Answers, l: Lead): string {
  const o = offer(p.offer), total = yearly(p, a);
  switch (k) {
    case "cost": return total === null ? "" : `What it costs them now, in their words: "${costSentence(p, a)}" That is ${dollars(total)} a year.${a.buildings ? ` It is about ${buildings(p, a.buildings)}.` : ""}`;
    case "today": return a.today && `How they find out today: ${theirs(a.today)}.`;
    case "why": return [a.why && `Why now: ${theirs(a.why)}.`, a.by && `It has to be working by ${day(a.by)}. For that the work starts by ${day(startBy(o, a.by))}, so ${day(startBy(o, a.by))} is the target close date, the last day to sign.`].filter(Boolean).join(" ");
    case "who": return a.who.name && `Who else has to agree: ${a.who.name}${a.who.role ? `, ${a.who.role}` : ""}.`;
    case "buy": return [a.buy && `How they want to buy it: ${theirs(a.buy)}.`, a.onAws && `Is ${l.company} on AWS already? "${a.onAws}".`].filter(Boolean).join(" ");
    case "where": return a.where && `The first building to look at is in ${a.where}, United States.`;
    case "call": return a.call && `${person(l)} picked a call with ${owner}: ${callAt(a.call)}.`;
    case "asked": return a.asked.map((x) => `Asked: "${x.q}" ${x.known ? `Our page answered: "${x.a}"` : `Not answered yet, ${owner} will.`}`).join(" ");
    case "approver": {
      if (!a.approver.opened) return "";
      const who = `${a.who.name || "their boss"}${a.who.role ? `, ${a.who.role}` : ""}`;
      return [`The case made for ${who} was opened from the link for them on ${day(a.approver.opened)}.`, a.approver.ok && `There, "I would go ahead with this" was pressed.`, a.approver.asked && `There, somebody asked: "${a.approver.asked}"`].filter(Boolean).join(" ");
    }
  }
}

export function factsOf(l: Lead, p: PageText | null, a: Answers | null): Fact[] {
  const out: Fact[] = leadFacts(l).map((text, i) => ({ ref: `L${i + 1}`, from: "AWS", kind: null, at: l.on, text }));
  if (!p || !a) return out;
  const did = (Object.entries(a.first) as [Kind, string][]).sort((x, y) => x[1].localeCompare(y[1]));
  let n = 0;
  for (const [kind, at] of did) {
    const text = customerFact(kind, p, a, l);
    if (text) out.push({ ref: `C${++n}`, from: "customer", kind, at, text });
  }
  const o: Offer = offer(p.offer), many = a.buildings ?? 1;
  const ours = [
    `${o.solution} From ${partner.name}, delivered as ${partner.aws.delivery.toLowerCase()} on ${partner.aws.services}. AWS use case: ${partner.aws.useCase}. AWS product codes: ${partner.aws.products.join(", ")}.`,
    `Usual AWS spend: ${dollars(o.awsMonthly)} a month for each ${p.building.one}${many > 1 ? `, so ${dollars(o.awsMonthly * many)} a month for ${buildings(p, many)}` : ""}.`,
    `What we ask of AWS: ${partner.aws.need}. ${owner}, ${partner.person.title}, ${partner.person.email}, owns the next step.`,
  ];
  ours.forEach((text, i) => out.push({ ref: `P${i + 1}`, from: "partner", kind: null, at: "", text }));
  return out;
}

const PART: Record<Part, Kind> = { cost: "cost", why: "why", who: "who", today: "today", buy: "buy" };
/** The questions Partner Central's agent told the partner to ask, and which fact answers each. */
export const answered = (p: PageText, facts: Fact[]): { question: string; ref: string | null }[] =>
  p.five.map((q) => ({ question: q.question, ref: facts.find((f) => f.kind === PART[q.part])?.ref ?? null }));

/** The note the agent writes the opportunity from. */
export const note = (id: string, l: Lead, facts: Fact[], today: string, wanting = ""): string =>
  `Update opportunity ${id}, ${l.company}, now, in one update. It was converted from a lead. Go ahead without asking me first in words, and don't submit it yet. Today is ${today}.

Use only the facts below. Each says where it comes from. They are for you to write from: never write a label such as [C1] into a field. Leave a field empty rather than guess, and never add a name, a number, a date or a claim that is not below.

From AWS's lead:
${lines(facts, "AWS")}

What the customer did on the page we made for them:
${lines(facts, "customer") || "Nothing yet."}

From our own price list (${partner.name}):
${lines(facts, "partner")}

The title says the customer and the job in at most eight words. The customer business problem says why they need it and why now, in full sentences: reasons, numbers, names, what they do today. The solution is ours, described in one sentence of at most 28 words. The next step is one line, MM/DD/YY: what, with whom. AWS holds one contact for each opportunity: that is ${l.contact.firstName} ${l.contact.lastName}, and whoever else has to agree is named in the customer business problem. Leave the opportunity team as it is.${facts.some((f) => f.from === "customer") ? ` The sales activity so far is "${INTEREST}", and no other.` : ""} AWS takes at most 255 characters in the title, the solution and the next step. AWS's sales team reads every field, so no headings, no placeholders and no notes on what is missing: what is missing you tell me afterwards, outside the opportunity.${wanting ? `\n\nThe last time it did not go through. You said: ${wanting}` : ""}`;
const lines = (facts: Fact[], from: Fact["from"]): string => facts.filter((f) => f.from === from).map((f) => `[${f.ref}] ${f.text}`).join("\n");

/** One line of the case the customer takes to whoever has to agree. */
export interface CaseLine { key: string; label: string; value: string; detail: string }
export interface Case {
  title: string;
  company: string;
  by: string;
  lines: CaseLine[];
  /** For the two bars: what a year costs them now, and what the first year with the partner costs. */
  bars: { now: number; first: number; later: number } | null;
  steps: { from: string; what: string }[];
  asked: { q: string; a: string; known: boolean }[];
  filled: number;
  of: number;
}

export function caseOf(l: Lead, p: PageText, a: Answers): Case {
  const o = offer(p.offer), total = yearly(p, a), many = a.buildings ?? 1;
  const steps: Case["steps"] = [];
  if (a.by) {
    let at = startBy(o, a.by);
    for (const s of o.steps) { steps.push({ from: at, what: s.what }); at = new Date(Date.parse(`${at}T12:00:00Z`) + s.weeks * 7 * 86_400_000).toISOString().slice(0, 10); }
    steps.push({ from: a.by, what: "It is watching" });
  }
  const lines: CaseLine[] = [
    { key: "cost", label: "What it costs us now", value: total === null ? "" : `${dollars(total)} a year`, detail: total === null ? "" : costSentence(p, a) },
    { key: "today", label: "How we find out today", value: a.today, detail: "" },
    { key: "price", label: `What ${partner.name} costs`, value: `${dollars(firstYear(o, many))} the first year`, detail: `${dollars(o.setup * many)} to set up and ${dollars(o.monthly * many)} a month for ${buildings(p, many)}. ${dollars(laterYears(o, many))} a year after that.` },
    { key: "why", label: "Why now", value: a.why, detail: a.by ? `Working by ${day(a.by)}, so the work starts by ${day(startBy(o, a.by))}.` : "" },
    { key: "who", label: "Who has to agree", value: [a.who.name, a.who.role].filter(Boolean).join(", "), detail: a.approver.ok ? "Would go ahead with this." : "" },
    { key: "call", label: "Next", value: a.call ? `Call with ${owner}` : "", detail: callAt(a.call) },
  ];
  const theirs = lines.filter((x) => x.key !== "price");
  return {
    title: p.caseTitle, company: l.company, by: `${person(l)}, ${l.contact.title}`, lines, steps, asked: a.asked,
    bars: total === null ? null : { now: total, first: firstYear(o, many), later: laterYears(o, many) },
    filled: theirs.filter((x) => x.value).length, of: theirs.length,
  };
}
