/**
 * Who said it? Every field the agent wants to write, traced back to the numbered facts.
 *
 * It works on the request itself, never on the agent's summary of it. Whatever the agent fills in has to be carried by
 * a fact: its days, its amounts, its names, and the words of its sentences. What no fact carries is marked "nobody said
 * this" and shown first, because an invented detail in a co-sell opportunity is read by AWS's sales team as the
 * customer's own.
 */
import type { Fact } from "./facts.ts";
import { day, daysIn, dollars, numbersIn, sameDay } from "./numbers.ts";
import type { Approval, Json } from "./partner.ts";

export interface Row {
  field: string;
  value: string;
  /** What stands there now. */
  from: string;
  /** The facts that carry it. */
  refs: string[];
  /** The pieces nobody said, as they stand in the value. */
  unsaid: string[];
  /** Something to look at although the words are carried. */
  note: string;
}

export type Request =
  | { kind: "write"; rows: Row[] }
  | { kind: "send"; coSell: boolean; full: boolean }
  | { kind: "refuse"; why: string };

const WRITES = new Set(["update_opportunity_enhanced", "update_opportunity"]);
const SENDS = new Set(["start_engagement_from_opportunity_task", "submit_opportunity"]);

const at = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((x, k) => (x as Json | undefined)?.[k], o);
const o = (v: unknown): Json => (v ?? {}) as Json;
const s = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const joined = (...parts: unknown[]): string => parts.map(s).filter(Boolean).join(", ");
const list = (v: unknown): string => (Array.isArray(v) ? v.map(s).join(", ") : s(v));

const COUNTRY: Record<string, string> = { US: "United States", CA: "Canada", GB: "United Kingdom" };
const STATE: Record<string, string> = Object.fromEntries("AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming".split(",").map((x) => [x.slice(0, 2), x.slice(3)]));
/** "Virginia" and "va" are both VA. */
export const stateCode = (name: string): string => Object.entries(STATE).find(([, n]) => n.toLowerCase() === name.trim().toLowerCase())?.[0] ?? name.trim().toUpperCase();

type Money = { Amount?: string; CurrencyCode?: string; Frequency?: string };
type Someone = { FirstName?: string; LastName?: string; BusinessTitle?: string; Email?: string; Phone?: string };
const one = (p: Someone): string => joined([p.FirstName, p.LastName].filter(Boolean).join(" "), p.BusinessTitle === "OpportunityOwner" ? "" : p.BusinessTitle, p.Email, p.Phone);

/** Fields with a name a salesperson knows, and how each is shown. Whatever is not here is shown under its own name. */
const FIELDS: { path: string; field: string; show: (v: unknown) => string }[] = [
  { path: "Project.Title", field: "Title", show: s },
  { path: "Project.CustomerBusinessProblem", field: "Why the customer needs it", show: s },
  { path: "Customer.Contacts", field: "People at the customer", show: (v) => (Array.isArray(v) ? (v as Someone[]).map(one).join("; ") : "") },
  { path: "LifeCycle.TargetCloseDate", field: "Close date", show: (v) => day(s(v)) },
  { path: "Project.ExpectedCustomerSpend", field: "AWS spend", show: (v) => { const m = (Array.isArray(v) ? v[0] : v) as Money | undefined; return m?.Amount ? `${dollars(Number(m.Amount))}${m.Frequency === "Monthly" ? " a month" : ""}` : ""; } },
  { path: "LifeCycle.NextSteps", field: "Next step", show: s },
  { path: "Customer.Account.Address", field: "Where", show: (v) => { const a = o(v); return joined(a["StreetAddress"], a["City"], a["StateOrRegion"], a["PostalCode"], COUNTRY[s(a["CountryCode"])] ?? a["CountryCode"]); } },
  { path: "Project.OtherSolutionDescription", field: "Our solution", show: s },
  { path: "RelatedEntityIdentifiers.AwsProducts", field: "AWS services", show: list },
  { path: "Project.CustomerUseCase", field: "Use case", show: s },
  { path: "Project.DeliveryModels", field: "How it is delivered", show: list },
  { path: "PrimaryNeedsFromAws", field: "Help we ask of AWS", show: list },
  { path: "OpportunityTeam", field: "Our owner", show: (v) => (Array.isArray(v) ? (v as Someone[]).map(one).join("; ") : "") },
  { path: "Project.CompetitorName", field: "What they use or consider instead", show: (v) => s(v).replace(/^\*/, "") },
  { path: "Project.OtherCompetitorNames", field: "Other options they have", show: s },
  { path: "LifeCycle.Stage", field: "Stage", show: s },
  { path: "Marketing.Source", field: "How they came to us", show: s },
  { path: "Marketing.CampaignName", field: "Where they came from", show: s },
];
/** What AWS takes in a field, in characters. One more and it saves nothing at all. */
const MOST: Record<string, number> = { Title: 255, "Our solution": 255, "Next step": 255, "Why the customer needs it": 2000 };
/** Words from AWS's own lists, not a claim about the customer. */
const AWS_TERMS = new Set(["Marketing Activity", "None"]);
/** The one entry of AWS's list of sales activities that a customer makes true by using their page. */
export const INTEREST = "Customer has shown interest in solution";
const SILENT = new Set(["Identifier", "Catalog", "ClientToken", "LastModifiedDate"]);

/** What nobody listed above speaks for, down to its leaves, so nothing goes in unseen. */
function* others(v: Json, record: unknown, prefix = ""): Generator<[string, string, string]> {
  for (const [k, x] of Object.entries(v)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (SILENT.has(path) || FIELDS.some((f) => f.path === path)) continue;
    if (x && typeof x === "object" && !Array.isArray(x)) { yield* others(x as Json, record, path); continue; }
    const was = at(record, path), show = (y: unknown): string => (y === undefined || y === null ? "" : typeof y === "object" ? (Array.isArray(y) && y.every((z) => typeof z !== "object") ? list(y) : JSON.stringify(y)) : s(y));
    if (show(x) !== show(was)) yield [k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()), show(x), show(was)];
  }
}

// ---- Matching ----

const plain = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const squeezed = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Words that carry no claim of their own. */
const SMALL = new Set("usd a an and any are as at be been before by can could do does each every for from had has have how if in into is it its more must need needs needed new next no not now of on one or other our out over so such than that the their them then there these they this to today until up us was we were what when where which who why will with without within would you your about after again all also only per via customer customers question asked asks open whether system existing current currently expected additional approver champion incumbent budget authority decision maker makers contracting monthly spend signed must site partner".split(" "));
const stem = (w: string): string => (w.length > 5 ? w.slice(0, 5) : w.replace(/s$/, ""));
const words = (t: string): string[] => plain(t).split(" ").filter((w) => w && !SMALL.has(w) && !/^\d+$/.test(w)).map(stem);

interface Known { fact: Fact; days: string[]; numbers: Set<string>; words: Set<string>; plain: string; squeezed: string }
const know = (fact: Fact): Known => ({ fact, days: daysIn(fact.text).days.map((d) => d.value), numbers: new Set(numbersIn(fact.text).map((n) => n.value)), words: new Set(words(fact.text)), plain: ` ${plain(fact.text)} `, squeezed: squeezed(fact.text) });

/** The names in a sentence: runs of capitalised words, the first word of a sentence left out unless a capital follows it. */
function names(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<=[^.!?:;"]\s|["(])(?:[A-Z][\p{L}'&-]+)(?: [A-Z][\p{L}'&-]+)*|(?<=^|[.!?:;]\s)[A-Z][\p{L}'&-]+(?: [A-Z][\p{L}'&-]+)+/gu)) out.push(m[0]);
  return out;
}

/** A code such as AWSIoTCore or AmazonSimpleNotificationServiceSNS, or a value from AWS's own lists. */
function carriesValue(k: Known, value: string): boolean {
  const v = squeezed(value);
  if (v && k.squeezed.includes(v)) return true;
  const short = value.match(/^(Amazon|AWS).*?([A-Z]{2,}\d?)$/);
  return short !== null && k.squeezed.includes(squeezed(short[1]! + short[2]!));
}

const LISTED = new Set(["AWS services", "Use case", "How it is delivered", "Help we ask of AWS", "Sales Activities"]);

function trace(field: string, value: string, known: Known[]): Pick<Row, "refs" | "unsaid" | "note"> {
  const refs = new Set<string>(), unsaid: string[] = [];
  const claim = (piece: string, carried: Known[]): void => { if (carried.length) refs.add(carried[0]!.fact.ref); else unsaid.push(piece); };
  /** The fact that carries the sentence itself comes first, so a number is credited to the sentence it was said in. */
  const near = (text: string): Known[] => { const w = words(text); return [...known].sort((a, b) => w.filter((x) => b.words.has(x)).length - w.filter((x) => a.words.has(x)).length); };

  if (LISTED.has(field)) {
    for (const v of value.split(", ")) claim(v, known.filter((k) => carriesValue(k, v)));
    return { refs: [...refs], unsaid, note: "" };
  }
  for (const sentence of value.match(/[^.!?;]+(?:[.!?;]+(?=\s|$)|[.!?;](?=\S)[^.!?;]*)*/g)?.map((x) => x.trim()).filter(Boolean) ?? []) {
    const order = near(sentence), before = unsaid.length;
    const { days } = daysIn(sentence);
    for (const d of days) claim(d.text, order.filter((k) => k.days.some((x) => sameDay(x, d.value))));
    const emails = sentence.match(/[\w.+-]+@[\w.-]+\w/g) ?? [];
    for (const e of emails) claim(e, order.filter((k) => k.fact.text.includes(e)));
    const rest = emails.reduce((t, e) => t.replace(e, ""), sentence);
    for (const n of numbersIn(rest)) claim(n.text, order.filter((k) => k.numbers.has(n.value)));
    for (const n of names(daysIn(rest).rest)) {
      const full = ` ${plain(n)} `;
      const whole = order.filter((k) => k.plain.includes(full) || k.squeezed.includes(squeezed(n)) || k.plain.includes(` ${stateCode(n).toLowerCase()} `));
      if (whole.length) claim(n, whole);
      else for (const w of n.split(" ")) if (!SMALL.has(w.toLowerCase())) claim(w, order.filter((k) => k.plain.includes(` ${plain(w)} `) || k.words.has(stem(plain(w)))));
    }
    // A sentence without a name or a number can still be made up: most of its words have to come from somewhere.
    const said = words(rest), carried = said.filter((w) => known.some((k) => k.words.has(w)));
    if (unsaid.length === before && said.length >= 3 && carried.length / said.length < 0.4) unsaid.push(sentence);
    else if (order[0] && said.some((w) => order[0]!.words.has(w))) refs.add(order[0].fact.ref);
  }
  return { refs: [...refs], unsaid, note: "" };
}

const sorted = (refs: string[], facts: Fact[]): string[] => facts.map((f) => f.ref).filter((r) => refs.includes(r));

export function weigh(approval: Approval, record: Json, facts: Fact[]): Request {
  const { tool, payload } = approval, id = s(record["Id"]);
  if (s(payload["Identifier"]) !== id) return { kind: "refuse", why: "The agent asked to change an opportunity that is not this customer's. It was turned down." };
  if (SENDS.has(tool)) {
    const a = o(payload["AwsSubmission"] ?? payload);
    return { kind: "send", coSell: a["InvolvementType"] !== "For Visibility Only", full: a["Visibility"] !== "Limited" };
  }
  if (!WRITES.has(tool)) return { kind: "refuse", why: `The agent asked for a kind of change this desk cannot show you (${tool}). It was turned down.` };

  const known = facts.map(know), rows: Row[] = [];
  const add = (field: string, value: string, from: string): void => {
    if (value === from) return;
    // A value AWS already held is not a claim of the agent's.
    const fresh = from ? value.split("; ").filter((x) => !from.includes(x)).join("; ") || value : value;
    const did = facts.find((f) => f.from === "customer"), interest = field === "Sales Activities" && did !== undefined && fresh.includes(INTEREST);
    const left = interest ? fresh.split(", ").filter((x) => x !== INTEREST).join(", ") : fresh;
    const t = left && !AWS_TERMS.has(value) ? trace(field, left, known) : { refs: [], unsaid: [], note: "" };
    if (interest) t.refs.push(did.ref);
    t.unsaid = t.unsaid.filter((u) => !from.includes(u));
    if (value.length > (MOST[field] ?? Infinity)) t.note = `It is ${value.length} characters long and AWS takes ${MOST[field]}.`;
    if (field === "Close date") {
      const d = daysIn(value).days[0], sign = facts.find((f) => f.kind === "why" && /target close date/.test(f.text));
      const says = sign ? daysIn(sign.text.match(/so (.+?) is the target close date/)?.[1] ?? "").days[0] : undefined;
      if (d && says && !sameDay(d.value, says.value)) t.note = `${sign!.ref} names ${says.text} as the last day to sign.`;
    }
    rows.push({ field, value, from, refs: sorted(t.refs, facts), unsaid: [...new Set(t.unsaid)], note: t.note });
  };
  for (const f of FIELDS) {
    const v = at(payload, f.path);
    if (v !== undefined && v !== null) add(f.field, f.show(v), f.show(at(record, f.path) ?? ""));
  }
  for (const [field, value, from] of others(payload, record)) add(field, value, from);
  if (!rows.length) return { kind: "refuse", why: "The agent asked to write what already stands there. Nothing was changed." };
  return { kind: "write", rows };
}

/** What goes back to the agent with a no: exactly the pieces nobody said. */
export const leaveOut = (rows: Row[]): string =>
  `Not like this. ${rows.filter((r) => r.unsaid.length || r.note).map((r) => r.unsaid.includes(r.value) || r.unsaid.join(", ") === r.value ? `Leave the field "${r.field}" out: nobody said "${r.value}".` : [r.unsaid.length ? `In "${r.field}", take out ${r.unsaid.map((x) => `"${x}"`).join(" and ")}: nobody said that.` : "", r.note ? `In "${r.field}": ${r.note} Put that right.` : ""].filter(Boolean).join(" ")).join(" ")} Keep everything else exactly as it was, and ask again.`;

/** Fields longer than AWS takes. Nobody has to judge that, so the agent hears it at once. Empty when all of them fit. */
export function tooLong(rows: Row[]): string {
  const long = rows.filter((r) => r.value.length > (MOST[r.field] ?? Infinity));
  if (!long.length) return "";
  return `Not yet. ${long.map((r) => `"${r.field}" is ${r.value.length} characters long and AWS takes ${MOST[r.field]}: say it in at most ${Math.floor(MOST[r.field]! / 9)} words, with nothing new in it.`).join(" ")} Keep every other field exactly as it was, and ask again.`;
}

/** After a yes: the rows whose value does not stand in the record AWS gives back. */
export function missing(payload: Json, record: Json): string[] {
  const out: string[] = [];
  for (const f of FIELDS) {
    const v = at(payload, f.path);
    // AWS hands a list back in an order of its own.
    const same = (x: unknown): string => squeezed(f.show(Array.isArray(x) && x.every((y) => typeof y === "string") ? [...x].sort() : (x ?? "")));
    if (v !== undefined && v !== null && same(v) !== same(at(record, f.path))) out.push(f.field);
  }
  return out;
}
