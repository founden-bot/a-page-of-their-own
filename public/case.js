/** The one-page case, for whoever has to agree. */
import { call, el, sheet } from "./shared.js";

const token = location.pathname.split("/").pop(), root = document.getElementById("page");
let d;

function draw() {
  document.documentElement.dataset.look = d.look;
  const s = sheet(d.case, null, d.partner), first = d.person.split(" ")[0], theirs = d.forWhom.name.split(" ")[0];
  if (d.case.asked.length) s.querySelector("dl").append(el("div", { class: "row" }, el("dt", {}, `What ${first} asked`), el("dd", { class: "asked" }, d.case.asked.map((x) => [el("p", { class: "q" }, x.q), el("p", {}, x.a)]))));
  const q = el("input", { type: "text", placeholder: "A question first", "aria-label": "A question first", maxlength: 300 });
  const send = async (b) => { try { d = await call(`/api/case/${token}`, b); draw(); } catch (e) { q.value = ""; q.placeholder = e.message; } };
  root.replaceChildren(
    el("div", { class: "strip no-print", style: d.picture === "none" ? "" : `background-image:url(/pictures/${d.picture})` }),
    el("div", { class: "wrap" }, s,
      el("div", { class: "reply no-print" },
        d.approver.ok ? el("h3", {}, "Noted. Thank you.") : el("h3", {}, theirs ? `${theirs}, what do you think?` : "What do you think?"),
        d.approver.asked ? el("p", { style: "margin-top:8px" }, `Your question is with ${d.owner}: ${d.approver.asked}`) : null,
        el("div", { class: "do" },
          d.approver.ok ? null : el("button", { class: "button", onclick: () => send({ ok: true }) }, "I would go ahead with this"),
          d.approver.asked ? null : el("form", { onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) send({ asked: q.value }); } }, q, el("button", { class: "button quiet" }, "Ask")),
        )),
      el("p", { class: "note no-print" }, `Made with what ${first} filled in. ${d.partner} sees when this page is opened and what you answer here.`),
    ),
  );
  root.removeAttribute("aria-busy");
}

try { d = await call(`/api/case/${token}`); draw(); }
catch (e) { root.replaceChildren(el("div", { style: "padding:20vh 24px;text-align:center" }, el("h1", {}, "This page is no longer here."), el("p", { style: "margin-top:12px" }, e.message))); }
