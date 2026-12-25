/**
 * AWS Partner Central, both ways in:
 *   - `ask` and `decide` talk to Partner Central's own agent through its MCP server. It writes the sales play for a
 *     lead, and every field of an opportunity goes in through it, because it stops before each write and hands over
 *     the exact fields it wants to write.
 *   - The Selling API carries the lead itself: reading it, letting AWS look the company up, adding what the customer
 *     did, turning it into an opportunity. It also reads the record back, so what is compared and shown is the record
 *     and not what an agent says about it.
 */
import { AwsClient } from "aws4fetch";

export interface PartnerEnv {
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
  CATALOG: string;
}

const AGENT = "https://partnercentral-agents-mcp.us-east-1.api.aws/mcp";
const SELLING = "https://partnercentral-selling.us-east-1.api.aws/";

/** AWS's front door turns away callers that don't say who they are, and Workers send no user agent of their own. */
const NAME = "a-page-of-their-own/1.0";

export type Json = Record<string, unknown>;

/** What the agent wants to write, stopped until somebody decides. */
export interface Approval {
  toolUseId: string;
  tool: string;
  payload: Json;
}

export interface Answer {
  session: string;
  text: string;
  approval: Approval | null;
}

/** One thing the agent did on the way, for the page. */
export interface Step {
  tool: string;
  activity: string;
  /** For its readiness check: how many of AWS's rules this deal meets. */
  passed?: number;
  of?: number;
}

const client = (env: PartnerEnv) => new AwsClient({ accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, region: "us-east-1", retries: 0 });

async function* frames(body: ReadableStream<Uint8Array>): AsyncGenerator<Json> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(chunk, { stream: true });
    for (let i; (i = rest.indexOf("\n")) >= 0;) {
      const line = rest.slice(0, i).trim();
      rest = rest.slice(i + 1);
      if (line.startsWith("data:")) yield JSON.parse(line.slice(5)) as Json;
    }
  }
}

function readiness(output: unknown): Partial<Step> {
  try {
    const d = JSON.parse(String(output)) as { satisfied_rules?: unknown[]; unsatisfied_rules?: unknown[]; failed_rules?: unknown[] };
    const passed = d.satisfied_rules?.length ?? 0, failed = (d.unsatisfied_rules ?? d.failed_rules ?? []).length;
    return passed ? { passed, of: passed + failed } : {};
  } catch {
    return {};
  }
}

export class PartnerCentralError extends Error {
  readonly busy: boolean;
  constructor(message: string, busy: boolean) {
    super(message);
    this.busy = busy;
  }
}

async function send(env: PartnerEnv, session: string | null, content: Json, onStep: (s: Step) => void): Promise<Answer> {
  const r = await client(env).fetch(AGENT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": NAME },
    body: JSON.stringify({
      jsonrpc: "2.0", id: crypto.randomUUID(), method: "tools/call",
      params: {
        name: "sendMessage",
        arguments: { content: [content], catalog: env.CATALOG, stream: true, ...(session ? { sessionId: session } : {}) },
        _meta: { progressToken: crypto.randomUUID() },
      },
    }),
    signal: AbortSignal.timeout(120_000),
    aws: { service: "partnercentral-agents-mcp" },
  });
  if (!r.ok || !r.body) throw new PartnerCentralError(`Partner Central answered ${r.status}: ${(await r.text()).slice(0, 300)}`, r.status === 429);

  const answer: Answer = { session: session ?? "", text: "", approval: null };
  const take = (block: Json) => {
    const type = String(block["type"]), c = (block["content"] ?? {}) as Json;
    if (type === "tool_approval_request") {
      const a = JSON.parse(String(c["text"])) as { tool_use_id: string; tool_name: string; input?: { payload?: Json } & Json };
      answer.approval = { toolUseId: a.tool_use_id, tool: a.tool_name, payload: a.input?.payload ?? a.input ?? {} };
    }
    if (type === "ASSISTANT_RESPONSE" && c["text"]) answer.text = [answer.text, String(c["text"])].filter(Boolean).join("\n");
  };
  let ended = false;
  const events = (r.headers.get("content-type") ?? "").includes("event-stream") ? frames(r.body) : [await r.json() as Json];
  for await (const m of events) {
    if (m["error"]) {
      const e = m["error"] as { code?: number; message?: string };
      throw new PartnerCentralError(`Partner Central refused: ${e.message}`, e.code === -32004);
    }
    const meta = ((m["params"] as Json | undefined)?.["_meta"] ?? {}) as Json;
    if (meta["sessionId"]) answer.session = String(meta["sessionId"]);
    const c = ((meta["contentBlock"] as Json | undefined)?.["content"] ?? {}) as Json;
    if (meta["eventType"] === "server-tool-use" && c["name"] !== "thinking") onStep({ tool: String(c["name"]), activity: String(c["displayToolActivity"] ?? "") });
    if (meta["eventType"] === "server-tool-response" && c["name"] === "validate_submission_readiness") onStep({ tool: "validate_submission_readiness", activity: "", ...readiness(c["output"]) });
    const result = m["result"] as { content?: { text?: string }[] } | undefined;
    if (result) {
      const text = result.content?.[0]?.text ?? "{}";
      // A refusal comes as a plain sentence in the place of the answer.
      if (!text.trimStart().startsWith("{")) throw new PartnerCentralError(`Partner Central refused: ${text.slice(0, 400)}`, false);
      const whole = JSON.parse(text) as { sessionId?: string; content?: Json[]; status?: string };
      if (whole.sessionId) answer.session = whole.sessionId;
      for (const block of whole.content ?? []) take(block);
      ended = true;
    }
  }
  if (!ended) throw new PartnerCentralError("Partner Central stopped in the middle of its answer.", false);
  return answer;
}

/** The server takes two messages a minute once a burst of ten is used up, so a full line waits its turn. */
async function patiently<T>(run: () => Promise<T>, onStep: (s: Step) => void): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return await run(); } catch (e) {
      if (!(e instanceof PartnerCentralError) || !e.busy || tries === 3) throw e;
      onStep({ tool: "wait", activity: "waiting for its turn" });
      await wait(12_000 + Math.random() * 8_000);
    }
  }
}

export const ask = (env: PartnerEnv, session: string | null, text: string, onStep: (s: Step) => void): Promise<Answer> =>
  patiently(() => send(env, session, { type: "text", text }, onStep), onStep);

export const decide = (env: PartnerEnv, session: string, toolUseId: string, decision: "approve" | "reject", message: string | null, onStep: (s: Step) => void): Promise<Answer> =>
  patiently(() => send(env, session, { type: "tool_approval_response", toolUseId, decision, ...(message ? { message } : {}) }, onStep), onStep);

async function selling<T = Json>(env: PartnerEnv, operation: string, body: Json): Promise<T> {
  const r = await client(env).fetch(SELLING, {
    method: "POST",
    headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": `AWSPartnerCentralSelling.${operation}`, "user-agent": NAME },
    body: JSON.stringify({ Catalog: env.CATALOG, ...body }),
    signal: AbortSignal.timeout(20_000),
    aws: { service: "partnercentral-selling" },
  });
  const d = (await r.json()) as Json;
  if (!r.ok) throw new Error(`${operation}: ${r.status} ${JSON.stringify(d).slice(0, 600)}`);
  return d as T;
}

export const read = (env: PartnerEnv, id: string): Promise<Json> => selling(env, "GetOpportunity", { Identifier: id });

// ---- Leads. AWS keeps a lead as an engagement, with the lead as one of its contexts. ----

export const engagement = (env: PartnerEnv, id: string): Promise<Json> => selling(env, "GetEngagement", { Identifier: id });

/** The leads AWS shared with this partner, the newest first. */
export async function leadsAtAws(env: PartnerEnv, most = 12): Promise<Json[]> {
  const d = await selling<{ EngagementSummaryList?: { Id: string }[] }>(env, "ListEngagements", { MaxResults: most, ContextTypes: ["Lead"], Sort: { SortBy: "CreatedDate", SortOrder: "DESCENDING" } });
  return Promise.all((d.EngagementSummaryList ?? []).map((e) => engagement(env, e.Id)));
}

/** AWS looks the company up and adds what it knows to the lead. Returns the insights, or null when it has none. */
export async function lookUp(env: PartnerEnv, id: string): Promise<Json | null> {
  const { TaskId } = await selling<{ TaskId: string }>(env, "StartProspectingFromEngagementTask", { ClientToken: crypto.randomUUID(), TaskName: "look-up", Identifiers: [id] });
  for (let i = 0; i < 12; i++) {
    await wait(1500);
    if ((await selling(env, "GetProspectingFromEngagementTask", { TaskIdentifier: TaskId }))["EndTime"]) break;
  }
  const contexts = ((await engagement(env, id))["Contexts"] as Json[] | undefined) ?? [];
  const found = contexts.findLast((c) => c["Type"] === "ProspectingResult");
  const insights = (((found?.["Payload"] as Json | undefined)?.["ProspectingResult"] as Json | undefined)?.["Aws"] as Json | undefined)?.["Insights"] as Json | undefined;
  return insights && Object.keys(insights).length ? insights : null;
}

/** Puts what the customer did on their page on the lead itself, and marks it as qualified. */
export async function addToLead(env: PartnerEnv, id: string, context: string, did: { source: string; name: string; useCase: string; action: string; problem: string; contact: Json }): Promise<void> {
  const e = await engagement(env, id);
  const lead = ((e["Contexts"] as Json[]).find((c) => c["Id"] === context)?.["Payload"] as Json)["Lead"] as Json;
  await selling(env, "UpdateEngagementContext", {
    EngagementIdentifier: id, ContextIdentifier: context, EngagementLastModifiedAt: e["ModifiedAt"], Type: "Lead",
    Payload: { Lead: { QualificationStatus: "Qualified", Customer: lead["Customer"], Interaction: {
      SourceType: "Website", SourceId: did.source, SourceName: did.name, Usecase: did.useCase, InteractionDate: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      CustomerAction: did.action, BusinessProblem: did.problem, Contact: did.contact,
    } } },
  });
}

/** AWS turns the lead into an opportunity. The lead stays attached to it. */
export async function convert(env: PartnerEnv, id: string, context: string): Promise<string> {
  let t = await selling<{ TaskId: string; OpportunityId?: string; TaskStatus?: string; Message?: string }>(env, "StartOpportunityFromEngagementTask", { ClientToken: crypto.randomUUID(), Identifier: id, ContextIdentifier: context });
  for (let i = 0; !t.OpportunityId && t.TaskStatus !== "FAILED" && i < 12; i++) {
    await wait(1500);
    const d = await selling<{ TaskSummaries?: (typeof t)[] }>(env, "ListOpportunityFromEngagementTasks", { TaskIdentifier: [t.TaskId] });
    t = { ...t, ...d.TaskSummaries?.[0] };
  }
  if (!t.OpportunityId) throw new Error(`AWS did not turn the lead into an opportunity${t.Message ? `: ${t.Message}` : "."}`);
  return t.OpportunityId;
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ---- What only the practice desk does. It refuses to run on the real catalog. ----

function sandboxOnly(env: PartnerEnv): void {
  if (env.CATALOG !== "Sandbox") throw new Error("Made-up leads and played answers are for the Sandbox catalog only.");
}

export async function makeLead(env: PartnerEnv, title: string, lead: Json): Promise<Json> {
  sandboxOnly(env);
  const { Id } = await selling<{ Id: string }>(env, "CreateEngagement", { ClientToken: crypto.randomUUID(), Title: title, Description: "A made-up lead for the practice desk", Contexts: [{ Type: "Lead", Payload: { Lead: lead } }] });
  return engagement(env, Id);
}

/** AWS's side of a co-sell, played the way AWS's guide to the sandbox describes: an update that sets the review status. */
export async function playReview(env: PartnerEnv, id: string, status: "Approved" | "Action Required", comments: string): Promise<void> {
  sandboxOnly(env);
  const { Id, Arn: _a, CreatedDate: _c, OpportunityTeam: _t, RelatedEntityIdentifiers: _r, Catalog: _k, LifeCycle, ...rest } = await read(env, id);
  const { ReviewStatusReason: _why, ReviewComments: _old, ...life } = LifeCycle as Json;
  await selling(env, "UpdateOpportunity", {
    ...rest, Identifier: Id,
    LifeCycle: { ...life, ReviewStatus: status, ...(status === "Action Required" ? { ReviewStatusReason: "Other", ReviewComments: comments } : { ReviewComments: comments }) },
  });
}
