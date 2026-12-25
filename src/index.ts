/** The front door: the partner's desk, the customer's page, the case for whoever has to agree, and AWS knocking. */
import type { BrainEnv } from "./brain.ts";
import { PartnerDesk } from "./desk.ts";
import type { Json, PartnerEnv } from "./partner.ts";
import { Register } from "./register.ts";

export { PartnerDesk, Register };

export interface Env extends BrainEnv, PartnerEnv {
  DESKS: DurableObjectNamespace<PartnerDesk>;
  REGISTER: DurableObjectNamespace<Register>;
  ASSETS: Fetcher;
  /** "yes": anybody can open a desk of their own with made-up leads. Otherwise there is one desk, with the partner's real leads, behind DESK_KEY. */
  PRACTICE: string;
  DESK_KEY?: string;
  /** What AWS's event bus shows to be let in. */
  HOOK_TOKEN?: string;
  SALT?: string;
  DESKS_A_DAY: string;
  DESKS_A_DAY_PER_VISITOR: string;
  PAGES_A_DAY: string;
  ANSWERS_A_DAY: string;
}

const HOUSE = "house234";
const ID = 8;
const no = (status: number, text: string): Response => Response.json({ error: text }, { status });
const found = (v: Json | null): Response => (v ? Response.json(v, { headers: { "cache-control": "no-store" } }) : no(404, "This link does not work any more."));
const body = async (r: Request): Promise<Json> => ((await r.json().catch(() => ({}))) ?? {}) as Json;

async function same(a: string, b: string): Promise<boolean> {
  const h = async (t: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  const [x, y] = [await h(a), await h(b)];
  return x.every((v, i) => v === y[i]);
}

async function openDesk(request: Request, env: Env): Promise<Response> {
  if (env.PRACTICE !== "yes") {
    if (!env.DESK_KEY || !(await same(String((await body(request))["key"] ?? ""), env.DESK_KEY))) return no(403, "This desk needs its key.");
    return Response.json({ desk: await env.DESKS.getByName(HOUSE).open(HOUSE) });
  }
  const who = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.SALT ?? ""}${new Date().toISOString().slice(0, 10)}${request.headers.get("cf-connecting-ip") ?? ""}`));
  const register = env.REGISTER.getByName("register"), visitor = [...new Uint8Array(who)].slice(0, 9).map((b) => b.toString(16)).join("");
  if (!(await register.take(`visitor ${visitor}`, Number(env.DESKS_A_DAY_PER_VISITOR))) || !(await register.take("desk", Number(env.DESKS_A_DAY)))) return no(429, "All of today's practice desks are taken. There are new ones tomorrow. The film shows the whole way in three minutes.");
  const id = [...crypto.getRandomValues(new Uint8Array(ID))].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
  return Response.json({ desk: await env.DESKS.getByName(id).open(id) });
}

/** The page's shell, with the customer's name in the tab and in a link preview. Nothing here is for search engines. */
async function shell(request: Request, env: Env, file: string, token: string): Promise<Response> {
  const h = token.length > ID ? await env.DESKS.getByName(token.slice(0, ID)).heading(token) : null;
  const page = await env.ASSETS.fetch(new URL(h ? file : "/gone", request.url));
  const origin = new URL(request.url).origin;
  const out = new HTMLRewriter()
    .on("title", { element: (e) => { if (h) e.setInnerContent(h.title); } })
    .on("head", { element: (e) => {
      if (!h) return;
      for (const [k, v] of [["og:title", h.title], ["og:description", h.words], ...(h.picture === "none" ? [] : [["og:image", `${origin}/pictures/${h.picture}`]])]) e.append(`<meta property="${k}" content="${v!.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`, { html: true });
    } })
    .transform(page);
  const r = new Response(out.body, { status: h ? 200 : 404, headers: out.headers });
  r.headers.set("x-robots-tag", "noindex, nofollow");
  r.headers.set("referrer-policy", "no-referrer");
  r.headers.set("cache-control", "no-store");
  return r;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url), post = request.method === "POST";
    const [, area, a = "", b = "", c = ""] = pathname.split("/");

    if (area === "for") return shell(request, env, "/customer", b);
    if (area === "case") return shell(request, env, "/case-page", a);

    if (area === "live" && request.headers.get("upgrade") === "websocket") {
      const desk = env.DESKS.getByName(a.slice(0, ID));
      return (await desk.mayEnter(a)) ? desk.fetch(request) : no(404, "There is no such desk.");
    }

    if (area === "hooks" && a === "aws" && post) {
      // Partner Central's events, brought here by EventBridge: see infra/partner-central.yaml
      if (!env.HOOK_TOKEN || !(await same(request.headers.get("authorization") ?? "", `Bearer ${env.HOOK_TOKEN}`))) return no(403, "Not for you.");
      const event = await body(request), id = String(((event["detail"] as { opportunity?: { identifier?: string } } | undefined)?.opportunity ?? {}).identifier ?? "");
      if (event["detail-type"] === "Engagement Invitation Accepted" && env.PRACTICE !== "yes") { await env.DESKS.getByName(HOUSE).open(HOUSE); return Response.json({ known: true }); }
      const desk = id ? await env.REGISTER.getByName("register").whose(id) : null;
      if (desk) await env.DESKS.getByName(desk).awsSpoke(id);
      return Response.json({ known: desk !== null });
    }

    if (area === "api") {
      if (a === "desk" && !b) return post ? openDesk(request, env).catch((e) => { console.error("No desk", e); return no(502, "AWS Partner Central did not answer. Try it again in a minute."); }) : no(405, "Open a desk with POST.");
      const stub = env.DESKS.getByName(b.slice(0, ID));
      if (a === "desk") {
        if (!(await stub.mayEnter(b))) return no(404, "This desk is closed. Open a new one.");
        if (!post) return found(await stub.view());
        const [i, what] = [Number(c), pathname.split("/")[5]];
        if (what === "make") await stub.make(i);
        else if (what === "write") await stub.write(i);
        else if (what === "yes") await stub.yes(i);
        else if (what === "no") await stub.no(i, String((await body(request))["words"] ?? ""));
        else if (what === "send") await stub.send(i);
        else return no(404, "Nothing here.");
        return found(await stub.view());
      }
      if (a === "page") {
        if (!post) return found(await stub.customerView(b));
        if (c === "ask") return found(await stub.question(b, String((await body(request))["question"] ?? "")));
        if (c === "forget") return found(await stub.forget(b));
        return found(await stub.act(b, c, await body(request)));
      }
      if (a === "case") return found(post ? await stub.approver(b, await body(request)) : await stub.caseView(b));
      return no(404, "Nothing here.");
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
