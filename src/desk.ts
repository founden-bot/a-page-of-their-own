/**
 * One partner's desk: its leads, the page made for each, what the customer does there, and the opportunity that comes
 * out of it. Everything that happens is kept here and shown to whoever has the desk open, as it happens.
 */
import { DurableObject } from "cloudflare:workers";
import { type Request as Asked, type Row, leaveOut, missing, stateCode, tooLong, weigh } from "./evidence.ts";
import { type Answers, type Kind, answered, caseOf, factsOf, note, nothingYet, yearly } from "./facts.ts";
import type { Env } from "./index.ts";
import { type Lead, leadFacts, leadOf, person } from "./lead.ts";
import { day } from "./numbers.ts";
import { offer, owner, partner, slots } from "./offer.ts";
import { type PageText, passedOn } from "./page.ts";
import { type Answer, type Json, type Step, addToLead, ask, convert, decide, engagement, leadsAtAws, lookUp, makeLead, playReview, read } from "./partner.ts";
import { practiceLeads } from "./practice.ts";
import ready from "./ready.json" with { type: "json" };
import { answer, writePage } from "./writer.ts";

type Stage = "lead" | "making" | "page" | "writing" | "check" | "saving" | "saved" | "sending" | "sent";
const CUT_OFF: Partial<Record<Stage, Stage>> = { making: "lead", writing: "page", saving: "page", sending: "saved" };

interface Kept {
  lead: Lead;
  stage: Stage;
  steps: { text: string; at: string }[];
  trouble: string;
  play: string;
  page: PageText | null;
  /** Written for this desk just now, or taken from the ones written before because today's writing is used up. */
  written: "now" | "earlier";
  secrets: { page: string; case: string };
  answers: Answers | null;
  opportunity: string;
  session: string;
  pending: { toolUseId: string; tool: string; payload: Json; rows: Row[] } | null;
  saved: { rows: Row[]; differs: string[] } | null;
  /** The agent's last words, where they matter to the person at the desk. */
  agentSaid: string;
  /** Where it stands with AWS, in AWS's own words. */
  review: string;
}
interface Desk { id: string; secret: string; leads: number; opened: number; plays: { lead: number; at: number }[] }

const DAY = 86_400_000;
const secret = (n: number): string => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
const now = (): string => new Date().toISOString();
const today = (): string => now().slice(0, 10);
const cut = (v: unknown, most: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, most);

const playFor = (l: Lead): string =>
  `Write a short sales play for this lead, for our first conversation with the customer. Say what they likely need, the AWS services that fit, what AWS needs before this can become a co-sell opportunity, and under the heading "Questions to ask" at most five numbered questions, each on one line: what it costs them, why now and by when, who approves it, what they use today, and how they want to buy. Don't create or change anything.

The lead is engagement ${l.engagement}. ${leadFacts(l).join(" ")}
We are ${partner.name}. ${partner.facts[0]} We deliver it as ${partner.aws.delivery.toLowerCase()} on ${partner.aws.services}.`;
const GO_AHEAD = "Yes, go ahead and do it now with what you have. What is missing you tell me afterwards.";
/** The agent answers in Markdown. The desk shows words. */
const words = (t: string): string => t.replace(/\*\*|^#+ /gm, "").replace(/^\s*[-*] /gm, "\u2022 ").replace(/\s*\u2014\s*/g, ", ").replace(/\n{3,}/g, "\n\n").trim();
const SEND = (id: string): string => `Submit opportunity ${id} to AWS for co-sell with full visibility, as it stands.`;

export class PartnerDesk extends DurableObject<Env> {
  private desk: Desk | null = null;
  private kept: Kept[] = [];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.desk = (await ctx.storage.get<Desk>("desk")) ?? null;
      for (let i = 0; i < (this.desk?.leads ?? 0); i++) {
        const k = (await ctx.storage.get<Kept>(`lead:${i}`))!;
        const back = CUT_OFF[k.stage];
        if (back) Object.assign(k, { stage: k.saved && k.opportunity ? "saved" : back, trouble: "That was cut off in the middle. Try it again." });
        this.kept.push(k);
      }
    });
  }

  // ---- The desk ----

  async open(id: string): Promise<string> {
    const practice = this.env.PRACTICE === "yes";
    const engagements = practice ? await Promise.all(practiceLeads().map((p) => makeLead(this.env, p.title, p.lead))) : await leadsAtAws(this.env);
    this.desk ??= { id, secret: secret(16), leads: 0, opened: Date.now(), plays: [] };
    for (const e of engagements) {
      const lead = leadOf(e);
      if (!lead || this.kept.some((k) => k.lead.engagement === lead.engagement)) continue;
      this.kept.push({
        lead, stage: "lead", steps: [], trouble: "", play: "", page: null, written: "now", secrets: { page: secret(12), case: secret(12) }, answers: null,
        opportunity: "", session: "", pending: null, saved: null, agentSaid: "", review: "",
      });
      await this.save(this.kept.length - 1);
    }
    this.desk.leads = this.kept.length;
    await this.ctx.storage.put("desk", this.desk);
    if (practice) await this.ctx.storage.setAlarm(this.desk.opened + 14 * DAY);
    return this.desk.id + this.desk.secret;
  }

  mayEnter(key: string): boolean {
    return this.desk !== null && key === this.desk.id + this.desk.secret;
  }

  view(): Json {
    return { partner: partner.name, owner, practice: this.env.PRACTICE === "yes", leads: this.kept.map((k) => this.show(k)) };
  }

  private show(k: Kept): Json {
    const facts = factsOf(k.lead, k.page, k.answers);
    const p = k.page, o = p ? offer(p.offer) : null;
    return {
      company: k.lead.company, person: person(k.lead), title: k.lead.contact.title, words: k.lead.words, did: k.lead.did, where: k.lead.where, on: day(k.lead.on), engagement: k.lead.engagement,
      stage: k.stage, steps: k.steps, trouble: k.trouble, play: k.play, written: k.written, picture: p?.picture ?? "",
      page: p && o ? { link: `/for/${slug(k.lead.company)}/${this.desk!.id}${k.secrets.page}`, subject: p.subject, note: p.note, to: k.lead.contact.email } : null,
      facts, five: p ? answered(p, facts) : [], did_something: facts.some((f) => f.from === "customer"),
      opportunity: k.opportunity, rows: k.pending?.rows ?? k.saved?.rows ?? [], pending: k.pending !== null, differs: k.saved?.differs ?? [], agentSaid: k.agentSaid, review: k.review,
    };
  }

  override async fetch(): Promise<Response> {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    ours.send(JSON.stringify(this.view()));
    return new Response(null, { status: 101, webSocket: theirs });
  }
  override webSocketMessage(): void { /* the page only listens */ }

  private async save(i: number): Promise<void> {
    await this.ctx.storage.put(`lead:${i}`, this.kept[i]!);
    this.tell();
  }
  private tell(): void {
    const all = JSON.stringify(this.view());
    for (const s of this.ctx.getWebSockets()) try { s.send(all); } catch { /* gone */ }
  }

  /** Runs one piece of work on a lead. When it fails, the lead goes back to where it stood, with the reason. */
  private async work(i: number, from: Stage[], during: Stage, run: (k: Kept, step: (text: string) => void) => Promise<Stage>): Promise<void> {
    const k = this.kept[i];
    if (!k || !from.includes(k.stage)) return;
    const before = k.stage;
    Object.assign(k, { stage: during, trouble: "", steps: [] });
    const step = (text: string): void => { if (text && k.steps[k.steps.length - 1]?.text !== text) { k.steps.push({ text, at: now() }); this.tell(); } };
    await this.save(i);
    try { k.stage = await run(k, step); } catch (e) {
      console.error(`${k.lead.engagement} ${during}`, e);
      Object.assign(k, { stage: before === "check" && !k.pending ? (k.saved ? "saved" : "page") : before, trouble: (e as Error).message.slice(0, 700) });
    }
    await this.save(i);
  }
  private agentStep = (step: (text: string) => void) => (s: Step): void => {
    if (s.tool === "wait") step("Partner Central is busy. Waiting for our turn.");
    else if (s.of) step(`AWS's own check: ${s.passed} of ${s.of} rules met`);
    else if (s.activity && s.tool !== "thinking" && s.tool !== "validate_submission_readiness") step(`Partner Central's agent: ${s.activity.toLowerCase().replace(/\.+$/, "")}`);
  };

  /** From a lead to a page of their own. */
  make(i: number): Promise<void> {
    return this.work(i, ["lead"], "making", async (k, step) => {
      step("Reading the lead in Partner Central");
      k.lead = leadOf(await engagement(this.env, k.lead.engagement)) ?? k.lead;
      step(`Partner Central's agent writes a sales play for ${k.lead.company}`);
      const found = lookUp(this.env, k.lead.engagement).then((x) => step(x ? "AWS looked the company up and added what it knows" : "AWS looked the company up and had nothing to add"), () => step("AWS could not look the company up"));
      const old = (ready as unknown as Record<string, { play: string; page: PageText }>)[k.lead.company];
      const practice = this.env.PRACTICE === "yes";
      const mayWrite = !practice || (await this.env.REGISTER.getByName("register").take("page", Number(this.env.PAGES_A_DAY)));
      if (!mayWrite && !old) throw new Error("The practice desk has written all the pages it can today. It writes again tomorrow.");
      if (mayWrite) {
        try {
          const play = await ask(this.env, null, playFor(k.lead), this.agentStep(step));
          Object.assign(k, { play: play.text, session: play.session });
          step(`Writing the page for ${k.lead.contact.firstName}`);
          k.page = await writePage(this.env, k.lead, play.text, step);
          k.written = "now";
        } catch (e) {
          if (!practice || !old) throw e;
          console.error("The page was not written now, so the one written earlier is used", e);
        }
      }
      if (!k.page && old) Object.assign(k, { play: old.play, page: old.page, written: "earlier" });
      await found;
      step("Checked: every number on it stands in the lead or in our price list");
      k.answers = nothingYet(k.page!);
      return "page";
    });
  }

  /** From what the customer did to an opportunity the agent asks to write. */
  write(i: number): Promise<void> {
    return this.work(i, ["page", "saved"], "writing", async (k, step) => {
      const page = k.page!, a = k.answers!, facts = factsOf(k.lead, page, a);
      const wanting = k.saved ? k.agentSaid : "";
      if (!k.opportunity) {
        const c = k.lead.contact, did = facts.filter((f) => f.from === "customer");
        if (did.length) {
          step("Adding what they did to the lead at AWS");
          await addToLead(this.env, k.lead.engagement, k.lead.context, {
            source: `page-${this.desk!.id}`, name: "The page made for them", useCase: k.lead.useCase, action: a.call ? "Built their business case and picked a call" : "Worked on their business case",
            problem: cut(did.find((f) => f.kind === "cost")?.text ?? did[0]!.text, 250), contact: { FirstName: c.firstName, LastName: c.lastName, BusinessTitle: c.title, Email: c.email },
          });
        }
        step("AWS turns the lead into an opportunity");
        k.opportunity = await convert(this.env, k.lead.engagement, k.lead.context);
        await this.env.REGISTER.getByName("register").keep(k.opportunity, this.desk!.id);
        k.session = "";
      }
      step(`Partner Central's agent writes ${k.opportunity} from ${facts.length} facts`);
      return this.heard(k, await ask(this.env, k.session || null, note(k.opportunity, k.lead, facts, today(), wanting), this.agentStep(step)), step, false);
    });
  }

  /** What the agent wants is weighed against the facts and put before a person. Nothing it asks for is granted here, but for the one thing already pressed. */
  private async heard(k: Kept, a: Answer, step: (text: string) => void, sending: boolean, tries = 0, shorter = 0): Promise<Stage> {
    Object.assign(k, { session: a.session || k.session, agentSaid: words(a.text), pending: null });
    const record = await read(this.env, k.opportunity);
    k.review = String(((record["LifeCycle"] ?? {}) as Json)["ReviewStatus"] ?? "");
    if (!a.approval) {
      if (tries === 0 && !sending) return this.heard(k, await ask(this.env, k.session, GO_AHEAD, this.agentStep(step)), step, sending, 1);
      throw new Error(sending ? `Not sent. Partner Central's agent says: ${words(a.text)}` : `The agent did not ask to write anything. It says: ${words(a.text)}`);
    }
    const asked: Asked = weigh(a.approval, record, factsOf(k.lead, k.page, k.answers));
    if (asked.kind === "send" && sending && asked.coSell && asked.full) {
      step("Handing it to AWS");
      const done = await decide(this.env, k.session, a.approval.toolUseId, "approve", null, this.agentStep(step));
      return this.sent(k, done);
    }
    if (asked.kind === "write") {
      const long = tooLong(asked.rows);
      if (long && shorter < 2) {
        step("One field is longer than AWS takes. The agent says it shorter.");
        return this.heard(k, await decide(this.env, k.session, a.approval.toolUseId, "reject", long, this.agentStep(step)), step, sending, 1, shorter + 1);
      }
      step("Tracing every field back to who said it");
      k.pending = { toolUseId: a.approval.toolUseId, tool: a.approval.tool, payload: a.approval.payload, rows: asked.rows };
      return "check";
    }
    await decide(this.env, k.session, a.approval.toolUseId, "reject", "Not this. Only what I asked for.", this.agentStep(step));
    throw new Error(asked.kind === "refuse" ? asked.why : "The agent asked to send it to AWS before you did. It was turned down.");
  }

  yes(i: number): Promise<void> {
    return this.work(i, ["check"], "saving", async (k, step) => {
      const { toolUseId, payload, rows } = k.pending!, before = await read(this.env, k.opportunity);
      k.pending = null;
      step("Saving it in Partner Central");
      const a = await decide(this.env, k.session, toolUseId, "approve", null, this.agentStep(step));
      step("Reading it back from AWS");
      const after = await read(this.env, k.opportunity);
      if (after["LastModifiedDate"] === before["LastModifiedDate"]) throw new Error(`AWS did not save it. The agent says: ${words(a.text)}`);
      // The agent may ask for one field only: what was saved before stays, and stays shown.
      const others = <T,>(old: T[] | undefined, field: (x: T) => string): T[] => (old ?? []).filter((x) => !rows.some((r) => r.field === field(x)));
      k.saved = { rows: [...others(k.saved?.rows, (r) => r.field), ...rows], differs: [...others(k.saved?.differs, (f) => f), ...missing(payload, after)] };
      if (a.approval) return this.heard(k, a, step, false, 1);
      Object.assign(k, { session: a.session || k.session, agentSaid: words(a.text) });
      return "saved";
    });
  }

  /** A no, with what is wrong. With nothing said it is what nobody said that has to go. */
  no(i: number, words: string): Promise<void> {
    return this.work(i, ["check"], "writing", async (k, step) => {
      const { toolUseId, rows } = k.pending!;
      k.pending = null;
      const what = cut(words, 600);
      step(what ? "Handing your correction to the agent" : "Sending back what nobody said");
      return this.heard(k, await decide(this.env, k.session, toolUseId, "reject", what ? `Not like this. ${what} Keep everything else exactly as it was, and ask again.` : leaveOut(rows), this.agentStep(step)), step, false);
    });
  }

  send(i: number): Promise<void> {
    return this.work(i, ["saved"], "sending", async (k, step) => {
      step("AWS's rules for co-sell are checked");
      return this.heard(k, await ask(this.env, k.session || null, SEND(k.opportunity), this.agentStep(step)), step, true);
    });
  }
  private async sent(k: Kept, a: Answer): Promise<Stage> {
    k.review = String(((await read(this.env, k.opportunity))["LifeCycle"] as Json)["ReviewStatus"]);
    k.agentSaid = words(a.text);
    if (k.review === "Pending Submission") throw new Error(`Not sent. The agent says: ${words(a.text)}`);
    if (this.env.PRACTICE === "yes") {
      this.desk!.plays.push({ lead: this.kept.indexOf(k), at: Date.now() + 20_000 });
      await this.ctx.storage.put("desk", this.desk);
      await this.ctx.storage.setAlarm(Date.now() + 20_000);
    }
    return "sent";
  }

  /** AWS's side changed something on one of our opportunities. */
  async awsSpoke(id: string): Promise<void> {
    const i = this.kept.findIndex((k) => k.opportunity === id), k = this.kept[i];
    if (!k) return;
    const review = String(((await read(this.env, id))["LifeCycle"] as Json)["ReviewStatus"]);
    if (review !== k.review) { k.review = review; await this.save(i); }
  }

  /** The practice desk plays AWS's answer, and closes after two weeks. */
  override async alarm(): Promise<void> {
    if (!this.desk) return;
    const due = this.desk.plays.filter((p) => p.at <= Date.now() + 1000);
    this.desk.plays = this.desk.plays.filter((p) => !due.includes(p));
    await this.ctx.storage.put("desk", this.desk);
    for (const p of due) {
      const k = this.kept[p.lead];
      if (k) await playReview(this.env, k.opportunity, "Approved", "We know this account. Let's set up a call together.").then(() => this.awsSpoke(k.opportunity), (e) => console.error("The answer could not be played", e));
    }
    if (Date.now() >= this.desk.opened + 14 * DAY) { await this.ctx.storage.deleteAll(); this.desk = null; this.kept = []; return; }
    await this.ctx.storage.setAlarm(this.desk.plays[0]?.at ?? this.desk.opened + 14 * DAY);
  }

  // ---- The customer's page ----

  private byPage(token: string): number { return this.kept.findIndex((k) => k.page && `${this.desk?.id}${k.secrets.page}` === token); }
  private byCase(token: string): number { return this.kept.findIndex((k) => k.page && `${this.desk?.id}${k.secrets.case}` === token); }

  /** What the browser tab and a link preview say, before the page itself loads. */
  heading(token: string): { title: string; words: string; picture: string } | null {
    const k = this.kept[Math.max(this.byPage(token), this.byCase(token))];
    return k?.page ? { title: `For ${k.lead.company}, from ${partner.name}`, words: k.page.headline, picture: k.page.picture } : null;
  }

  customerView(token: string): Json | null {
    const k = this.kept[this.byPage(token)];
    if (!k?.page || !k.answers) return null;
    const p = k.page, { five: _five, subject: _subject, note: _note, offer: _offer, ...page } = p, l = k.lead;
    return {
      partner: partner.name, owner, ownerTitle: partner.person.title, firstName: l.contact.firstName, person: person(l), company: l.company, where: l.where, did: l.did, on: day(l.on),
      page, look: partner.pictures.find((x) => x.file === p.picture)?.look ?? "steel", steps: offer(p.offer).steps, slots: slots(new Date()).map((s) => ({ ...s, day: day(s.day) })),
      answers: k.answers, case: caseOf(l, p, k.answers), caseLink: `/case/${this.desk!.id}${k.secrets.case}`, taken: ["check", "saving", "saved", "sending", "sent"].includes(k.stage), practice: this.env.PRACTICE === "yes",
    };
  }

  /** One thing the customer filled in. What is empty again counts as not said. */
  async act(token: string, kind: string, b: Json): Promise<Json | null> {
    const i = this.byPage(token), k = this.kept[i];
    if (!k?.page || !k.answers) return null;
    const a = k.answers, amount = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1e10 ? n : 0; };
    let said = false;
    switch (kind) {
      case "cost":
        for (const x of k.page.cost.blanks) { const n = amount((b["values"] as Json | undefined)?.[x.key]); if (n) a.values[x.key] = n; else delete a.values[x.key]; }
        a.buildings = Math.min(Math.round(amount(b["buildings"])), 10_000) || null;
        said = yearly(k.page, a) !== null;
        break;
      case "today": a.today = cut(b["today"], 120); said = a.today !== ""; break;
      case "why": {
        a.why = cut(b["why"], 160);
        const by = String(b["by"] ?? "");
        a.by = /^20\d\d-\d\d-\d\d$/.test(by) && by > today() && Date.parse(by) < Date.now() + 3 * 365 * DAY ? by : "";
        said = a.why !== "" || a.by !== "";
        break;
      }
      case "who": a.who = { name: cut(b["name"], 60), role: cut(b["role"], 60) }; said = a.who.name !== ""; break;
      case "buy": a.buy = cut(b["buy"], 80); a.onAws = cut(b["onAws"], 20); said = a.buy !== "" || a.onAws !== ""; break;
      case "where": {
        const city = cut(b["city"], 60), state = stateCode(cut(b["state"], 30)), zip = cut(b["zip"], 10);
        a.where = city && state && /^\d{5}(-\d{4})?$/.test(zip) ? `${city}, ${state} ${zip}` : "";
        said = a.where !== "";
        break;
      }
      case "call": a.call = slots(new Date()).find((s) => s.id === b["call"])?.id ?? ""; said = a.call !== ""; break;
      default: return null;
    }
    if (said) a.first[kind as Kind] ??= now(); else delete a.first[kind as Kind];
    await this.save(i);
    return this.customerView(token);
  }

  async question(token: string, words: string): Promise<Json | null> {
    const i = this.byPage(token), k = this.kept[i], q = cut(words, 300);
    if (!k?.answers || !q) return null;
    const a = k.answers;
    if (a.asked.length < 8) {
      const may = this.env.PRACTICE !== "yes" || (await this.env.REGISTER.getByName("register").take("answer", Number(this.env.ANSWERS_A_DAY)));
      const r = may ? await answer(this.env, q).catch((e) => { console.error("No answer", e); return { known: false, answer: passedOn }; }) : { known: false, answer: passedOn };
      a.asked.push({ q, a: r.answer, known: r.known });
      a.first.asked ??= now();
      await this.save(i);
    }
    return this.customerView(token);
  }

  /** Everything the customer filled in is gone. What already went to AWS with a yes of the partner stays there. */
  async forget(token: string): Promise<Json | null> {
    const i = this.byPage(token), k = this.kept[i];
    if (!k?.page) return null;
    k.answers = nothingYet(k.page);
    await this.save(i);
    return this.customerView(token);
  }

  // ---- The case, for whoever has to agree ----

  async caseView(token: string): Promise<Json | null> {
    const i = this.byCase(token), k = this.kept[i];
    if (!k?.page || !k.answers) return null;
    if (!k.answers.approver.opened) {
      k.answers.approver.opened = now();
      k.answers.first.approver = now();
      await this.save(i);
    }
    return {
      partner: partner.name, owner, picture: k.page.picture, look: partner.pictures.find((x) => x.file === k.page!.picture)?.look ?? "steel", headline: k.page.headline, person: person(k.lead),
      forWhom: k.answers.who, approver: k.answers.approver, case: caseOf(k.lead, k.page, k.answers), again: k.page.again,
    };
  }
  async approver(token: string, b: Json): Promise<Json | null> {
    const i = this.byCase(token), a = this.kept[i]?.answers;
    if (!a) return null;
    if (b["ok"]) a.approver.ok ||= now();
    if (b["asked"]) a.approver.asked = cut(b["asked"], 300);
    await this.save(i);
    return this.caseView(token);
  }
}

const slug = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
