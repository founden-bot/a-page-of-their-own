/**
 * The whole way without a browser, against the real Partner Central Sandbox: a made-up lead, the agent's sales play, a
 * page, a customer who fills it in, and the opportunity the agent asks to write, traced back to who said what.
 *
 *   node evals/claude-code-brain.mjs &   (or set ANTHROPIC_API_KEY)
 *   BRAIN_URL=http://127.0.0.1:8787 AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... npx tsx evals/live.ts [0|1|2]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { leaveOut, missing, weigh } from "../src/evidence.ts";
import { type Kind, answered, caseOf, factsOf, note, nothingYet } from "../src/facts.ts";
import { leadFacts, leadOf } from "../src/lead.ts";
import { offer, partner } from "../src/offer.ts";
import { addToLead, ask, convert, decide, lookUp, makeLead, read } from "../src/partner.ts";
import { practiceLeads } from "../src/practice.ts";
import { answer, writePage } from "../src/writer.ts";

const env = { ...process.env, CATALOG: "Sandbox" } as unknown as Parameters<typeof ask>[0] & Parameters<typeof writePage>[0];
const which = Number(process.argv[2] ?? 0), t0 = Date.now();
const say = (...x: unknown[]) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s`, ...x);
mkdirSync(new URL("./out", import.meta.url), { recursive: true });
const keep = (name: string, v: unknown) => writeFileSync(new URL(`./out/${which}-${name}.json`, import.meta.url), JSON.stringify(v, null, 1));

const PEOPLE = [
  { values: { count: 2, money: 38000 }, buildings: 1, today: 1, by: "2027-02-26", who: { name: "Luis Ortega", role: "CFO" }, where: "Norfolk, VA 23510", ask: "Does the alarm still go out if our internet is down?" },
  { values: { count: 9000, money: 14 }, buildings: 1, today: 0, by: "2027-03-12", who: { name: "June Bell", role: "Bookkeeper" }, where: "Apopka, FL 32703", ask: "Can you connect to our old Priva climate computer?" },
  { values: { count: 11, minutes: 45, money: 31 }, buildings: 11, today: 0, by: "2027-04-30", who: { name: "Tom Aldana", role: "General manager" }, where: "Santa Fe, NM 87501", ask: "Will the health inspector accept your record?" },
][which]!;

const { title, lead: raw } = practiceLeads()[which]!;
const lead = leadOf(await makeLead(env, title, raw))!;
say("lead", lead.engagement, leadFacts(lead));
const [insights, play] = await Promise.all([lookUp(env, lead.engagement), ask(env, null, `Write a short sales play for this lead, for our first conversation with the customer. Say what they likely need, the AWS services that fit, what AWS needs before this can become a co-sell opportunity, and under the heading "Questions to ask" at most five numbered questions, each on one line: what it costs them, why now and by when, who approves it, what they use today, and how they want to buy. Don't create or change anything.

The lead is engagement ${lead.engagement}. ${leadFacts(lead).join(" ")}
We are ${partner.name}. ${partner.facts[0]} We deliver it as ${partner.aws.delivery.toLowerCase()} on ${partner.aws.services}.`, (s) => s.activity && say("  agent:", s.tool, s.activity))]);
say("insights", JSON.stringify(insights), "play", play.text.length, "characters");
const page = await writePage(env, lead, play.text, (s) => say("  writer:", s));
keep("page", { play: play.text, page });
say("page", JSON.stringify(page, null, 1));

const a = nothingYet(page), did = (k: Kind, s: number) => { a.first[k] = new Date(t0 + s * 1000).toISOString(); };
for (const b of page.cost.blanks) a.values[b.key] = b.known ?? (PEOPLE.values as Record<string, number>)[b.kind === "hours" ? "minutes" : b.kind] ?? 1;
a.buildings = page.building.known ?? PEOPLE.buildings; did("cost", 1);
a.today = page.today.choices[PEOPLE.today]!; did("today", 2);
a.why = page.why.choices[0]!; a.by = PEOPLE.by; did("why", 3);
a.who = PEOPLE.who; did("who", 4);
a.buy = "On our AWS bill, through AWS Marketplace"; a.onAws = "Yes"; did("buy", 5);
const r = await answer(env, PEOPLE.ask); a.asked = [{ q: PEOPLE.ask, a: r.answer, known: r.known }]; did("asked", 6);
a.where = PEOPLE.where; did("where", 7);
a.call = "2027-01-06T10:00"; did("call", 8);
const facts = factsOf(lead, page, a);
for (const f of facts) say(`[${f.ref}]`, f.text);
say("case", JSON.stringify(caseOf(lead, page, a)));
say("answered", answered(page, facts).map((x) => `${x.ref ?? "--"} ${x.question}`));

const c = lead.contact;
await addToLead(env, lead.engagement, lead.context, { source: "eval", name: "The page made for them", useCase: lead.useCase, action: "Built their business case and picked a call", problem: facts.find((f) => f.kind === "cost")!.text.slice(0, 250), contact: { FirstName: c.firstName, LastName: c.lastName, BusinessTitle: c.title, Email: c.email } });
const id = await convert(env, lead.engagement, lead.context);
say("opportunity", id, offer(page.offer).name);
let x = await ask(env, null, note(id, lead, facts, new Date().toISOString().slice(0, 10)), (s) => s.activity && say("  agent:", s.tool, s.activity));
if (!x.approval) { say("no request yet:", x.text); x = await ask(env, x.session, "Yes, go ahead and do it now with what you have. What is missing you tell me afterwards.", () => {}); }
for (let round = 0; x.approval && round < 3; round++) {
  const before = await read(env, id), w = weigh(x.approval, before, facts);
  keep(`request-${round}`, { approval: x.approval, record: before, facts, weighed: w });
  if (w.kind !== "write") { say("not a write", JSON.stringify(w)); break; }
  for (const row of w.rows) say(`${row.unsaid.length || row.note ? "!!" : "ok"} ${row.field}: ${row.value}  <- ${row.refs.join(" ")}${row.unsaid.length ? `  NOBODY SAID: ${JSON.stringify(row.unsaid)}` : ""}${row.note ? `  NOTE: ${row.note}` : ""}`);
  if (round === 0 && w.rows.some((row) => row.unsaid.length || row.note)) { say("sent back:", leaveOut(w.rows)); x = await decide(env, x.session, x.approval.toolUseId, "reject", leaveOut(w.rows), () => {}); continue; }
  const { payload, toolUseId } = x.approval;
  const saved = await decide(env, x.session, toolUseId, "approve", null, () => {});
  say("after the yes, differs:", missing(payload, await read(env, id)), "|", saved.text.slice(0, 600), "| asks again:", saved.approval?.tool ?? "no");
  break;
}
if (!x.approval) say("the agent:", x.text);
