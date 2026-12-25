/** The two requests are real ones: what Partner Central's agent asked to write in the Sandbox, with the facts it was given. */
import { expect, test } from "vitest";
import { INTEREST, type Row, leaveOut, missing, tooLong, weigh } from "../src/evidence.ts";
import type { Fact } from "../src/facts.ts";
import type { Approval, Json } from "../src/partner.ts";
import cold from "./requests/cold-store.json" with { type: "json" };
import orchids from "./requests/orchids.json" with { type: "json" };

const real = (r: unknown) => structuredClone(r) as { approval: Approval; record: Json; facts: Fact[] };
const rows = (r: { approval: Approval; record: Json; facts: Fact[] }): Row[] => {
  const w = weigh(r.approval, r.record, r.facts);
  if (w.kind !== "write") throw new Error(`expected a write, got ${JSON.stringify(w)}`);
  return w.rows;
};
const row = (all: Row[], field: string): Row => all.find((x) => x.field === field)!;
const project = (r: { approval: Approval }) => r.approval.payload["Project"] as Json;

test("a request made only of what was said passes, and every field names its facts", () => {
  for (const r of [real(cold), real(orchids)]) {
    const all = rows(r);
    expect(all.filter((x) => x.unsaid.length).map((x) => [x.field, x.unsaid])).toEqual([]);
    expect(row(all, "Close date").refs).toEqual(["C3"]);
    expect(row(all, "AWS spend").refs).toEqual(["P2"]);
    expect(row(all, "Where").refs).toEqual(["C7"]);
    expect(row(all, "People at the customer").refs).toEqual(["L1", "C4"]);
  }
});

test("an amount, a day, a name or a whole sentence nobody said is found", () => {
  const r = real(cold);
  project(r)["CustomerBusinessProblem"] = "This year two loads were lost, $90,000 in all. The board met on March 3, 2027. Maria Santos wants a pilot in Baltimore. Spoilage damaged their reputation among regional grocery buyers.";
  const found = row(rows(r), "Why the customer needs it").unsaid;
  expect(found).toEqual(expect.arrayContaining(["$90,000", "March 3, 2027", "Baltimore"]));
  expect(found.join(" ")).toMatch(/Maria/);
  expect(found.join(" ")).toMatch(/reputation/);
});

test("a close date that is not the last day to sign is pointed out, even though the day itself was said", () => {
  const r = real(cold);
  (r.approval.payload["LifeCycle"] as Json)["TargetCloseDate"] = "2027-02-26";
  const all = rows(r), close = row(all, "Close date");
  expect(close.unsaid).toEqual([]);
  expect(close.note).toContain("January 29, 2027");
  expect(leaveOut(all)).toContain("January 29, 2027");
});

test("a field AWS would refuse for its length is caught before the yes", () => {
  const r = real(cold);
  project(r)["OtherSolutionDescription"] = "Night Watch: sensors on every door and freezer. ".repeat(6).trim();
  expect(row(rows(r), "Our solution").note).toContain("AWS takes 255");
  expect(tooLong(rows(r))).toMatch(/^Not yet\. "Our solution" is 287 characters long and AWS takes 255/);
  // The agent's own request had one character too many, and AWS saved none of it.
  expect(tooLong(rows(real(cold)))).toContain("is 256 characters long");
  project(r)["OtherSolutionDescription"] = "Night Watch: sensors on every door and freezer.";
  expect(tooLong(rows(r))).toBe("");
});

test("a field no list knows is shown and has to be carried too", () => {
  const r = real(cold);
  project(r)["RelatedOpportunityIdentifier"] = "O999";
  (r.approval.payload["Customer"] as { Account: Json }).Account["Duns"] = "123456789";
  const all = rows(r);
  expect(row(all, "Duns").unsaid).toEqual(["123456789"]);
  expect(all.some((x) => x.field === "Related Opportunity Identifier")).toBe(true);
});

test("another opportunity, or another kind of change, is turned down", () => {
  const other = real(cold);
  other.approval.payload["Identifier"] = "O1";
  expect(weigh(other.approval, other.record, other.facts).kind).toBe("refuse");
  const strange = real(cold);
  strange.approval.tool = "assign_opportunity";
  expect(weigh(strange.approval, strange.record, strange.facts).kind).toBe("refuse");
});

test("what goes back to the agent names the piece and the field", () => {
  const r = real(cold);
  project(r)["CustomerBusinessProblem"] = "Two loads of shrimp were lost this year, 40% of the stock.";
  expect(leaveOut(rows(r))).toContain('In "Why the customer needs it", take out "40"');
});

test("saved means it stands in the record: in this real case AWS had kept nothing", () => {
  const r = real(cold);
  expect(missing(r.approval.payload, r.record)).toContain("Why the customer needs it");
  expect(missing(r.approval.payload, { ...r.record, ...r.approval.payload })).toEqual([]);
});

test("using the page counts as interest, and as nothing more", () => {
  const r = real(cold);
  project(r)["SalesActivities"] = [INTEREST];
  expect(row(rows(r), "Sales Activities")).toMatchObject({ refs: ["C1"], unsaid: [] });
  project(r)["SalesActivities"] = ["Initialized discussions with customer", INTEREST];
  expect(row(rows(r), "Sales Activities").unsaid).toEqual(["Initialized discussions with customer"]);
});

test("a purpose the agent gives a call that was only picked is marked", () => {
  const r = real(cold);
  (r.approval.payload["LifeCycle"] as Json)["NextSteps"] = "01/06/27: Introductory call to confirm scope and next milestones. Owner: Priya Shah.";
  expect(row(rows(r), "Next step").unsaid).toEqual(["01/06/27: Introductory call to confirm scope and next milestones."]);
});
