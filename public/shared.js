/** Small things the three pages share. */
export const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v === "boolean") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
};

export async function call(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: "Something went wrong. Try it again." }));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong. Try it again.");
  return d;
}

export const money = (n) => `$${Math.round(n).toLocaleString("en-US")}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const day = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** The case as a sheet. What changed since the last time is lit up for a moment. */
export function sheet(c, before, partner) {
  const old = new Map((before?.lines ?? []).map((l) => [l.key, l.value + l.detail]));
  const top = c.bars ? Math.max(c.bars.now, c.bars.first) : 1;
  const bar = (n, label, kind) => el("div", { class: "bar" }, el("div", { class: `track ${kind}`, style: `width:${Math.max(3, (n / top) * 100)}%` }), el("span", {}, label));
  return el("div", { class: "case" },
    el("h2", {}, c.title),
    el("p", { class: "by" }, `${c.company}. Put together by ${c.by}.`),
    el("dl", {}, c.lines.map((l) => el("div", { class: `row${before && l.value && old.get(l.key) !== l.value + l.detail ? " new" : ""}` },
      el("dt", {}, l.label),
      l.value ? el("dd", {},
        el("div", {}, el("span", { class: "value" }, l.value)),
        l.detail ? el("div", {}, el("span", { class: "detail" }, l.detail)) : null,
        l.key === "price" && c.bars ? el("div", { class: "bars" }, bar(c.bars.now, `${money(c.bars.now)} a year now`, "now"), bar(c.bars.first, `${money(c.bars.first)} with ${partner}`, "with")) : null,
        l.key === "why" && c.steps.length ? el("ul", { class: "steps" }, c.steps.map((s) => el("li", {}, el("span", { class: "from" }, day(s.from)), el("span", {}, s.what)))) : null,
      ) : el("dd", { class: "empty", "aria-label": "Not filled in yet" }),
    ))),
  );
}
