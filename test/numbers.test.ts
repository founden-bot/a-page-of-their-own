import { expect, test } from "vitest";
import { daysIn, numbersIn, sameDay } from "../src/numbers.ts";

const values = (t: string) => numbersIn(t).map((n) => n.value);

test("reads amounts the way people write them", () => {
  expect(values("two loads at $38,000 each, about 76k")).toEqual(["38000", "76000", "2"]);
  expect(values("Nine thousand orchids, gone")).toEqual(["9000"]);
  expect(values("a hundred and twenty-five a night")).toEqual(["125"]);
  expect(values("one of them called")).toEqual([]);
});

test("a day is one thing, not three numbers", () => {
  expect(values("01/06/27: call at noon. Must work by 2027-02-26, renews March 1")).toEqual([]);
  expect(daysIn("01/06/27: call. By 2027-02-26, renews on March 1 and May 3, 2027").days.map((d) => d.value).sort()).toEqual(["--03-01", "2027-01-06", "2027-02-26", "2027-05-03"].sort());
  expect(sameDay("--03-01", "2027-03-01")).toBe(true);
  expect(sameDay("2026-03-01", "2027-03-01")).toBe(false);
});
