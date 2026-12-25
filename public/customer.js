/** The customer's page. Everything they do here goes to the desk at once; every sum comes back from there. */
import { call, day, el, sheet } from "./shared.js";

const token = location.pathname.split("/").pop();
const root = document.getElementById("page");
let d, shownCase = null;

const later = (ms, f) => { let t; return (...x) => { clearTimeout(t); t = setTimeout(() => f(...x), ms); }; };
const digits = (s) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const grouped = (n) => (n ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "");

async function act(kind, body) {
  try { d = await call(`/api/page/${token}/${kind}`, body); refresh(); } catch (e) { say(e.message); }
}
function say(text) { const t = document.getElementById("trouble"); t.textContent = text; t.hidden = !text; }

/** Only what can change is drawn again, so nobody loses the blank they are typing in. */
const live = [];
const alive = (node, draw) => { live.push(() => node.replaceChildren(...[draw()].flat().filter(Boolean))); return node; };
function refresh() { say(""); for (const f of live) f(); }

function amount(blank, value, change) {
  const i = el("input", { type: "text", inputmode: "decimal", "aria-label": blank.label, placeholder: blank.kind === "money" ? "how much" : "how many", autocomplete: "off" });
  i.value = grouped(value);
  i.addEventListener("input", () => change());
  i.addEventListener("blur", () => { i.value = grouped(digits(i.value)); });
  return i;
}

function cost() {
  const { cost: c, building } = d.page, inputs = {};
  const send = later(350, () => act("cost", { values: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, digits(i.value)])), buildings: digits(many.value) }));
  const parts = c.sentence.split(/(\{\w+\})/).map((p) => {
    const b = c.blanks.find((x) => `{${x.key}}` === p);
    if (!b) return p;
    inputs[b.key] = amount(b, d.answers.values[b.key], send);
    return b.kind === "money" ? [el("span", { class: "sign" }, "$"), inputs[b.key]] : inputs[b.key];
  });
  const many = amount({ label: `How many ${building.many}`, kind: "count" }, d.answers.buildings, send);
  return el("section", {},
    el("p", { class: "sentence" }, parts),
    alive(el("div", { class: "total", "aria-live": "polite" }), () => {
      const line = d.case.lines.find((l) => l.key === "cost");
      return [el("strong", {}, line.value.replace(" a year", "") || "$ ?"), el("span", {}, line.value ? `a year, on ${c.what}` : "Fill in the blanks and this works out a year.")];
    }),
    el("p", { class: "sentence", style: "margin-top:34px" }, "It is about ", many, " ", alive(el("span"), () => `${d.answers.buildings === 1 ? building.one : building.many}.`)),
  );
}

function pick(options, chosen, choose, other) {
  const own = other ? el("input", { type: "text", placeholder: other, "aria-label": other, maxlength: 120 }) : null;
  const buttons = options.map((o) => el("button", { type: "button", onclick: () => { if (own) own.value = ""; choose(chosen() === o ? "" : o); } }, o));
  live.push(() => buttons.forEach((b, i) => b.setAttribute("aria-pressed", chosen() === options[i])));
  if (own) {
    if (chosen() && !options.includes(chosen())) own.value = chosen();
    own.addEventListener("input", later(500, () => choose(own.value)));
  }
  return el("div", { class: "choices" }, buttons, own);
}

const today = () => el("section", {},
  el("h2", {}, d.page.today.question),
  pick(d.page.today.choices, () => d.answers.today, (today) => act("today", { today }), "Something else"),
);

function again() {
  const night = (kind, title, moments) => el("div", { class: `night ${kind}` },
    el("h3", {}, title),
    el("div", { class: "sky", role: "img", "aria-label": moments.map((m) => `${m.when}: ${m.what}`).join(" ") }, el("div", { class: "open" })),
    el("ul", { class: "moments" }, moments.map((m) => el("li", {}, el("b", {}, m.when), el("span", {}, m.what)))),
  );
  const s = el("section", {},
    el("h2", {}, "The next night it happens"),
    el("div", { class: "nights" }, night("now", "The way it goes now", d.page.again.today), night("ours", `With ${d.partner}`, d.page.again.withUs)),
  );
  new IntersectionObserver((seen, o) => { if (seen[0].isIntersecting) { s.classList.add("seen"); o.disconnect(); } }, { threshold: .45 }).observe(s);
  return s;
}

function why() {
  const by = el("input", { type: "date", "aria-label": "The day it has to work", min: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) });
  by.value = d.answers.by;
  const send = (w = d.answers.why) => act("why", { why: w, by: by.value });
  by.addEventListener("change", () => send());
  return el("section", {},
    el("h2", {}, d.page.why.question),
    pick(d.page.why.choices, () => d.answers.why, send, "Another reason"),
    el("p", { class: "sentence then" }, "So it has to work by ", by, "."),
    alive(el("p", { class: "more" }), () => (d.case.steps.length ? `Then the work starts by ${day(d.case.steps[0].from)}. Your case shows the weeks in between.` : "")),
  );
}

function who() {
  const name = el("input", { type: "text", class: "name", placeholder: "Name", "aria-label": "Name", autocomplete: "off", maxlength: 60 }), role = el("input", { type: "text", class: "role", placeholder: "role", "aria-label": "Role", autocomplete: "off", maxlength: 60 });
  name.value = d.answers.who.name; role.value = d.answers.who.role;
  const send = later(600, () => act("who", { name: name.value, role: role.value }));
  name.addEventListener("input", send); role.addEventListener("input", send);
  return el("section", {},
    el("h2", {}, d.page.who.question),
    el("p", { class: "sentence", style: "margin-top:16px" }, name, ", ", role, "."),
    el("div", { class: "choices" }, d.page.who.roles.map((r) => el("button", { type: "button", onclick: () => { role.value = r; send(); } }, r))),
    alive(el("div", { class: "after" }), () => {
      const first = d.answers.who.name.split(" ")[0];
      if (!first) return null;
      const link = `${location.origin}${d.caseLink}`;
      return [
        el("p", {}, d.answers.approver.ok ? `${first} would go ahead with this.` : `Your case has a page of its own that you can send to ${first}.`),
        el("button", { type: "button", class: "button", onclick: async (e) => { await navigator.clipboard.writeText(link).catch(() => {}); e.target.textContent = "Link copied"; } }, `Copy the link for ${first}`),
        el("a", { href: d.caseLink, target: "_blank", rel: "noopener" }, "See what it shows"),
      ];
    }),
  );
}

function buy() {
  const send = (x) => act("buy", { buy: d.answers.buy, onAws: d.answers.onAws, ...x });
  return el("section", {},
    el("h2", {}, "How would you rather buy it?"),
    pick([`Straight from ${d.partner}`, "On our AWS bill, through AWS Marketplace", "Through the reseller we use"], () => d.answers.buy, (b) => send({ buy: b })),
    el("p", { class: "more", style: "margin-top:26px" }, `Is ${d.company} on AWS already?`),
    pick(["Yes", "No", "Not sure"], () => d.answers.onAws, (onAws) => send({ onAws })),
  );
}

function ask() {
  const q = el("input", { type: "text", placeholder: "Your question", "aria-label": "Your question", maxlength: 300 }), go = el("button", { class: "button" }, "Ask");
  const send = async (words) => {
    if (!words.trim()) return;
    go.disabled = true; go.textContent = "One moment";
    await act("ask", { question: words });
    q.value = ""; go.disabled = false; go.textContent = "Ask";
  };
  return el("section", {},
    el("h2", {}, "What else do you want to know?"),
    alive(el("div", { class: "asked", "aria-live": "polite" }), () => d.answers.asked.map((x) => el("div", {}, el("p", { class: "q" }, x.q), el("p", { class: "a" }, x.a)))),
    alive(el("div", { class: "choices" }), () => d.page.asks.filter((x) => !d.answers.asked.some((y) => y.q === x)).map((x) => el("button", { type: "button", onclick: () => send(x) }, x))),
    el("form", { class: "asking", onsubmit: (e) => { e.preventDefault(); send(q.value); } }, q, go),
  );
}

function talk() {
  const [city, state, zip] = [["city", "City"], ["state", "State"], ["zip", "ZIP"]].map(([k, l]) => el("input", { type: "text", class: k, placeholder: l, "aria-label": l, autocomplete: "off", maxlength: 60 }));
  const m = d.answers.where.match(/^(.*), (\w\w) (\S+)$/);
  if (m) [city.value, state.value, zip.value] = m.slice(1);
  const send = later(600, () => act("where", { city: city.value, state: state.value, zip: zip.value }));
  for (const i of [city, state, zip]) i.addEventListener("input", send);
  const slots = d.slots.map((s) => el("button", { type: "button", onclick: () => act("call", { call: d.answers.call === s.id ? "" : s.id }) }, el("b", {}, s.day.replace(/, \d{4}$/, "")), s.time.replace(/^(\d\d):00$/, (_, h) => (h > 12 ? `${h - 12} pm` : `${Number(h)} am`))));
  live.push(() => slots.forEach((b, i) => b.setAttribute("aria-pressed", d.answers.call === d.slots[i].id)));
  const first = d.owner.split(" ")[0];
  return el("section", {},
    el("h2", {}, `Go through it with ${d.owner}`),
    el("p", { class: "more" }, `${d.ownerTitle} at ${d.partner}. ${first} has your case open already, so you don't have to explain it again. The time is on your clock.`),
    el("div", { class: "slots" }, slots),
    el("div", { class: "place" }, el("label", {}, `Which ${d.page.building.one} should we look at first?`), el("div", { class: "fields" }, city, state, zip)),
  );
}

function paint() {
  document.documentElement.dataset.look = d.look;
  const p = d.page, aside = el("aside", {});
  aside.append(
    el("button", { type: "button", class: "drawer", "aria-expanded": "false", onclick: (e) => { const up = aside.classList.toggle("up"); e.currentTarget.setAttribute("aria-expanded", up); } }, el("span", {}, "Your case"), alive(el("span", { class: "count" }), () => `${d.case.filled} of ${d.case.of} filled in`)),
    el("div", { class: "stay sheet" },
      alive(el("div", { "aria-live": "off" }), () => { const s = sheet(d.case, shownCase, d.partner); shownCase = d.case; return s; }),
      el("div", { class: "under" }, el("button", { type: "button", class: "button quiet", onclick: () => print() }, "Print it"), el("a", { class: "button quiet", href: d.caseLink, target: "_blank", rel: "noopener" }, "Open it alone")),
    ),
  );
  root.replaceChildren(
    el("header", { class: "hero" },
      p.picture === "none" ? null : el("img", { src: `/pictures/${p.picture}`, alt: "", fetchpriority: "high" }),
      el("div", { class: "top" }, el("span", {}, d.partner), el("span", {}, `Made for ${d.company}. Only you have this link.`)),
      el("div", {}, el("h1", { class: p.headline.length > 60 ? "long" : "" }, (p.headline[0].toUpperCase() + p.headline.slice(1)).replace(/[.\s]+$/, "")), el("p", { class: "who" }, `${d.person}, ${d.on}. ${d.where}`)),
    ),
    el("div", { class: "layout" },
      el("main", {},
        el("p", { class: "opening" }, p.opening),
        cost(), today(), again(), why(), who(), buy(), ask(), talk(),
        el("footer", { class: "foot" },
          el("p", { id: "trouble", role: "alert", hidden: true }),
          el("p", {}, `${d.partner} reads what you fill in here. Once a person there has read it, it can go to AWS, who passed on your question. `, el("button", { type: "button", onclick: async () => { await act("forget", {}); shownCase = null; paint(); scrollTo(0, 0); } }, "Forget everything I filled in")),
          d.practice ? el("p", {}, "A practice page: the companies and people on it are made up.") : null,
        ),
      ),
      aside,
    ),
  );
  root.removeAttribute("aria-busy");
  refresh();
}

try { d = await call(`/api/page/${token}`); live.length = 0; paint(); }
catch (e) { root.replaceChildren(el("main", { style: "padding:20vh 24px;text-align:center" }, el("h1", {}, "This page is no longer here."), el("p", { style: "margin-top:12px" }, e.message))); }
