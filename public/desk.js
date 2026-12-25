/** The partner's desk. It draws what the desk's own record says, every time that record changes. */
import { call, el } from "./shared.js";

const nav = document.getElementById("leads"), main = document.getElementById("lead");
let desk = "", view = null, at = 0, seen = new Set(), lit = "", clock = null, asked = null;

const LOOK = { "cold.jpg": "ice", "glass.jpg": "leaf", "hotel.jpg": "clay", "machines.jpg": "steel" };
const BUSY = ["making", "writing", "saving", "sending"];
const firstName = (l) => l.person.split(" ")[0];

/** AWS's agent likes a long dash. We don't. */
const plain = (t) => t.replace(/\s*\u2014\s*/g, ", ");

const STATE = {
  lead: () => ["New from AWS"], making: () => ["Making their page", 1], page: (l) => (l.did_something ? [`${firstName(l)} is on it`, 1] : ["Page is ready", 1]), writing: () => ["The agent is writing", 1],
  check: () => ["Waits for your yes", 1], saving: () => ["Saving", 1], saved: () => ["Saved at AWS"], sending: () => ["Going to AWS", 1], sent: (l) => [l.review === "Approved" ? "AWS took it on" : "With AWS"],
};

function lead(what, body = {}) {
  asked = what;
  call(`/api/desk/${desk}/${at}/${what}`, body).then((v) => { if (!live) draw(v); }, (e) => { view.leads[at].trouble = e.message; draw(view); });
}

const ref = (r, facts) => el("button", { type: "button", class: `ref ${r[0]}`, "data-says": facts.find((f) => f.ref === r)?.text, onclick: () => { lit = lit === r ? "" : r; draw(view); document.querySelector(".facts .lit")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }, r);

/** The value, with the pieces nobody said marked in it. */
function marked(value, unsaid) {
  let parts = [value];
  for (const u of [...unsaid].sort((a, b) => b.length - a.length)) parts = parts.flatMap((p) => (typeof p !== "string" ? [p] : p.split(u).flatMap((x, i) => (i ? [el("mark", {}, u), x] : [x]))));
  return parts;
}

const seconds = (a, b) => `${Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000))} s`;
function steps(l) {
  if (!l.steps.length || (!BUSY.includes(l.stage) && !l.trouble)) return null;
  const busy = BUSY.includes(l.stage);
  return el("ol", { class: "steps-now" }, l.steps.map((s, i) => {
    const last = i === l.steps.length - 1;
    return el("li", { class: last && busy ? "on" : "" }, el("span", {}, s.text), el("time", last && busy ? { id: "running", "data-from": s.at } : {}, last ? "" : seconds(s.at, l.steps[i + 1].at)));
  }));
}
const trouble = (l) => (l.trouble ? el("p", { class: "trouble", role: "alert" }, l.trouble) : null);

function theLead(l) {
  return el("section", { class: "block" },
    el("p", { class: "words" }, `\u201C${l.words}\u201D`),
    el("p", { class: "from" }, `${l.person}, ${l.title} at ${l.company}. ${l.did}, \u201C${l.where}\u201D, ${l.on}. AWS keeps this lead as ${l.engagement}.`),
    l.stage === "lead" ? el("div", { class: "do" }, el("button", { class: "button", onclick: () => lead("make") }, `Make a page for ${firstName(l)}`), el("p", {}, "It takes about a minute. AWS's agent writes the sales play, and each question in it becomes something the customer wants to do.")) : null,
    l.stage === "making" || (l.stage === "lead" && l.trouble) ? steps(l) : null,
    l.stage === "lead" ? trouble(l) : null,
    l.play ? el("details", {}, el("summary", {}, "The sales play Partner Central's agent wrote"), el("pre", {}, plain(l.play))) : null,
  );
}

let frame = null;
function phone(l) {
  if (frame?.link !== l.page.link) frame = { link: l.page.link, node: el("div", { class: "phone" }, el("iframe", { src: l.page.link, title: `The page made for ${l.person}` })) };
  return frame.node;
}

function thePage(l, stays) {
  const list = (from) => l.facts.filter((f) => f.from === from).map((f) => {
    const id = `${at}${f.ref}${f.text}`, fresh = view.known && !seen.has(id);
    seen.add(id);
    return el("li", { class: [fresh ? "fresh" : "", lit === f.ref ? "lit" : ""].join(" ").trim() }, el("span", { class: `ref ${f.ref[0]}` }, f.ref), el("span", {}, f.text));
  });
  const did = list("customer"), got = l.five.filter((q) => q.ref).length;
  const mail = `${firstName(l)},\n\n${l.page.note}\n\n${location.origin}${l.page.link}\n\n${view.owner}\n${view.partner}`;
  return el("section", { class: "block" },
    el("h2", {}, `The page made for ${firstName(l)}`),
    el("p", { class: "sub" }, `Be ${firstName(l)}: fill it in on the phone here, or `, el("a", { href: l.page.link, target: "_blank", rel: "noopener" }, "open it on a big screen"), ". What you do shows up here at once.", l.written === "earlier" ? " This one was written earlier: the practice desk has used up today's writing." : ""),
    el("div", { class: "both" },
      stays ? null : phone(l),
      el("div", {},
        l.five.length ? el("div", { class: "group" }, el("h3", {}, got ? `${got === l.five.length ? "All" : got} of the ${l.five.length} things AWS's agent said to find out` : `${l.five.length} things AWS's agent said to find out`), el("ul", { class: "five" }, l.five.map((q) => el("li", { class: q.ref ? "got" : "" }, q.ref ? el("span", { class: `ref ${q.ref[0]}` }, q.ref) : el("span", { class: "open" }), el("span", {}, plain(q.question)))))) : null,
        el("div", { class: "group" }, el("h3", {}, `What ${firstName(l)} did`), did.length ? el("ul", { class: "facts" }, did) : el("p", { class: "none" }, "Nothing yet.")),
        el("details", { open: lit && lit[0] !== "C" ? "" : null }, el("summary", {}, "What AWS's lead and our own price list say"), el("ul", { class: "facts" }, list("AWS"), list("partner"))),
        el("details", {}, el("summary", {}, `The email that takes the link to ${firstName(l)}`), el("div", { class: "mail" }, el("b", {}, l.page.subject), el("p", { style: "white-space:pre-line" }, mail), el("div", { class: "do" }, el("button", { class: "button quiet", onclick: async (e) => { await navigator.clipboard.writeText(`${l.page.subject}\n\n${mail}`).catch(() => {}); e.target.textContent = "Copied"; } }, "Copy it")))),
      ),
    ),
  );
}

function rows(l) {
  return el("dl", { class: "rows" }, [...l.rows].sort((a, b) => Number(Boolean(b.unsaid.length || b.note)) - Number(Boolean(a.unsaid.length || a.note))).map((r) => el("div", {},
    el("dt", {}, r.field),
    el("dd", {}, r.value ? marked(r.value, r.unsaid) : "left empty", r.note ? el("span", { class: "why" }, r.note) : null, l.differs.includes(r.field) ? el("span", { class: "why" }, "AWS did not keep this one.") : null),
    el("div", { class: "refs" }, r.unsaid.length ? el("span", { class: "nobody" }, "Nobody said this") : null, r.refs.map((x) => ref(x, l.facts))),
  )));
}

let wrong = "";
function theOpportunity(l) {
  const busy = BUSY.includes(l.stage), made = l.rows.filter((r) => r.unsaid.length).length, look = l.rows.filter((r) => r.note && !r.unsaid.length).length, odd = made + look;
  const block = (title, sub, ...rest) => el("section", { class: "block" }, el("h2", {}, title), sub ? el("p", { class: "sub" }, sub) : null, rest);
  if (busy) return block(l.stage === "sending" ? "On its way to AWS" : l.stage === "saving" ? "Saving it" : "The agent writes the opportunity", null, steps(l));
  if (l.stage === "page") return block("The opportunity", l.did_something ? `Partner Central's agent writes it from the numbered facts above, and stops before it saves anything.` : `It can be written now, but there is little to go on: ${firstName(l)} has not done anything yet.`, l.trouble ? [steps(l), trouble(l)] : null, el("div", { class: "do" }, el("button", { class: `button${l.did_something ? "" : " quiet"}`, onclick: () => lead("write") }, "Write it up for AWS")));
  if (l.stage === "check") {
    const input = el("input", { type: "text", placeholder: "Or say what is wrong", "aria-label": "What is wrong", maxlength: 500 });
    input.value = wrong; input.addEventListener("input", () => { wrong = input.value; });
    return block("Is this right?", odd ? [`The agent wants to write ${l.rows.length === 1 ? "one field" : `${l.rows.length} fields`}.`, made ? `Something in ${made === 1 ? "one of them" : `${made} of them`} was said by nobody.` : "", look ? `${look === 1 ? "One needs" : `${look} need`} a second look.` : ""].filter(Boolean).join(" ") : l.rows.length === 1 ? `The agent wants to add one thing to ${l.opportunity}, and it rests on something that was said.` : `The agent wants to write ${l.rows.length} fields in ${l.opportunity}. Every one rests on something that was said. Nothing is saved yet.`, rows(l),
      el("div", { class: "do" },
        odd ? el("button", { class: "button", onclick: () => lead("no") }, made ? "Take out what nobody said" : "Have it put right") : null,
        el("button", { class: `button${odd ? " quiet" : ""}`, onclick: () => lead("yes") }, odd ? "Save it anyway" : "Yes, save it"),
        el("form", { class: "wrong", onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) { wrong = ""; lead("no", { words: input.value }); } } }, input, el("button", { class: "button quiet" }, "Send back"))));
  }
  const taken = l.review === "Approved";
  const good = (title, text) => el("div", { class: "good" }, el("div", {}, el("b", {}, title), el("p", {}, text)));
  if (l.stage === "saved") {
    const partly = l.differs.length > 0;
    return block("The opportunity", null,
      l.trouble ? [steps(l), trouble(l)]
        : partly ? el("p", { class: "trouble", role: "alert" }, `AWS kept only part of it. Not saved: ${l.differs.join(", ")}.\n${l.agentSaid}`)
          : good(`Saved as ${l.opportunity}`, "Read back from AWS, field by field: it says there what you said yes to."),
      el("div", { class: "do" }, partly || l.trouble
        ? el("button", { class: "button", onclick: () => lead("write") }, "Let the agent finish it")
        : [el("button", { class: "button", onclick: () => lead("send") }, "Send it to AWS"), el("p", {}, "To sell it together. AWS's sales team sees all of it.")]),
      rows(l));
  }
  return block("The opportunity", null, taken ? good("AWS took it on", `${l.opportunity} is approved for co-sell.${view.practice ? " In the Sandbox nobody at AWS reviews, so this answer is played, the way AWS describes for testing." : ""}`) : good(`Sent: ${l.opportunity}`, `At AWS it now says "${l.review}". The answer shows up here by itself.`), rows(l));
}

function draw(v) {
  const known = view !== null;
  view = v; view.known = known;
  document.getElementById("practice").hidden = !v.practice;
  if (!v.leads.length) { main.replaceChildren(el("section", { class: "block" }, el("h2", {}, "No leads from AWS yet"), el("p", { class: "sub" }, "Accept a lead in Partner Central and it shows up here."))); return; }
  at = Math.min(at, v.leads.length - 1);
  nav.replaceChildren(...v.leads.map((l, i) => { const [text, go] = STATE[l.stage](l); return el("button", { type: "button", "aria-current": i === at ? "true" : "false", onclick: () => { at = i; lit = ""; draw(view); } }, el("b", {}, l.company), el("span", { class: `state${go ? " go" : ""}` }, text)); }));
  const l = v.leads[at], typing = document.activeElement?.closest?.(".wrong") !== null && document.activeElement?.tagName === "INPUT";
  document.documentElement.dataset.look = l.page ? LOOK[l.picture] ?? "ice" : "ice";
  const blocks = [["lead", () => theLead(l)], ...(l.page ? [["page", (stays) => thePage(l, stays)], ["opportunity", () => theOpportunity(l)]] : [])];
  // The phone must not be taken off the page: an iframe that moves loads again.
  for (const [name, make] of blocks) {
    const old = main.querySelector(`[data-block="${name}"]`), node = make(old?.dataset.lead === String(at));
    node.dataset.block = name; node.dataset.lead = String(at);
    if (name === "page" && old && old.dataset.lead === String(at)) {
      const now = old.querySelector(".both > div:last-child"), next = node.querySelector(".both > div:last-child");
      const open = [...now.querySelectorAll("details")].map((x) => x.open);
      now.replaceWith(next);
      next.querySelectorAll("details").forEach((x, i) => { x.open ||= open[i] ?? false; });
      continue;
    }
    const open = old && old.dataset.lead === String(at) ? [...old.querySelectorAll("details")].map((x) => x.open) : [];
    if (old) old.replaceWith(node); else main.append(node);
    node.querySelectorAll("details").forEach((x, i) => { x.open = open[i] ?? false; });
  }
  for (const b of [...main.querySelectorAll("[data-block]")]) if (!blocks.some(([n]) => n === b.dataset.block)) b.remove();
  if (typing) main.querySelector(".wrong input")?.focus();
  clearInterval(clock);
  const tick = () => { const t = document.getElementById("running"); if (t) t.textContent = seconds(t.dataset.from, new Date().toISOString()); };
  tick(); clock = setInterval(tick, 1000);
  if (asked && l.stage === "check") { asked = null; main.querySelector('[data-block="opportunity"]')?.scrollIntoView({ block: "start", behavior: "smooth" }); }
}

let live = false;
function listen() {
  const s = new WebSocket(`${location.origin.replace(/^http/, "ws")}/live/${desk}`);
  s.onopen = () => { live = true; };
  s.onmessage = (m) => draw(JSON.parse(m.data));
  s.onclose = () => { live = false; setTimeout(listen, 2000); };
}

async function start() {
  main.replaceChildren(el("section", { class: "block" }, el("p", { class: "from", style: "margin:0" }, "Opening your desk. AWS is setting out three leads.")));
  const mine = location.hash.slice(1) || localStorage.getItem("desk") || "";
  try {
    if (mine) try { view = null; await call(`/api/desk/${mine}`); desk = mine; } catch { desk = ""; }
    if (!desk) {
      const open = (key) => call("/api/desk", key ? { key } : {});
      desk = (await open().catch((e) => { const key = /needs its key/.test(e.message) ? prompt("The key of this desk") : ""; if (!key) throw e; return open(key); })).desk;
    }
    localStorage.setItem("desk", desk);
    main.replaceChildren();
    listen();
  } catch (e) { main.replaceChildren(el("section", { class: "block" }, el("h2", {}, "The desk did not open"), el("p", { class: "sub" }, e.message), el("div", { class: "do" }, el("button", { class: "button", onclick: start }, "Try again")))); }
}
start();
