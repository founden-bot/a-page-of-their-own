/** What the partner sells, from partner.json, and the sums on a customer's page. Every amount a customer sees is worked out here, never by a model. */
import facts from "../partner.json" with { type: "json" };
import { addDays } from "./numbers.ts";

export interface Offer {
  id: string;
  name: string;
  fits: string;
  /** Dollars, for each building. */
  setup: number;
  monthly: number;
  awsMonthly: number;
  steps: { weeks: number; what: string }[];
  solution: string;
}

export const partner = facts;
export const offers: Offer[] = facts.offers;
export const offer = (id: string): Offer => offers.find((o) => o.id === id) ?? offers[0]!;
export const owner = `${facts.person.firstName} ${facts.person.lastName}`;

/** Everything the partner states about itself, for the model that writes and for the check on its numbers. */
export const said = (): string => [
  ...facts.facts,
  ...offers.map((o) => `${o.name}, for ${o.fits}: $${o.setup} to set up and $${o.monthly} a month for each building. ${o.steps.map((s) => `${s.what} (${s.weeks} ${s.weeks === 1 ? "week" : "weeks"})`).join(". ")}. That is ${weeks(o)} weeks in all.`),
].join("\n");

export const weeks = (o: Offer): number => o.steps.reduce((n, s) => n + s.weeks, 0);
export const firstYear = (o: Offer, buildings: number): number => buildings * (o.setup + 12 * o.monthly);
export const laterYears = (o: Offer, buildings: number): number => buildings * 12 * o.monthly;
/** The last day the work can begin, for it to be running on the day the customer named. It is also the day to sign by. */
export const startBy = (o: Offer, by: string): string => addDays(by, -7 * weeks(o));

const HOLIDAYS = new Set(["01-01", "12-24", "12-25", "12-26", "12-31"]);

/** Three moments for a call: working days, from three days ahead, morning and afternoon in turn. */
export function slots(now: Date): { id: string; day: string; time: string }[] {
  const out: { id: string; day: string; time: string }[] = [];
  for (let d = addDays(now.toISOString().slice(0, 10), 3); out.length < 3; d = addDays(d, 1)) {
    const weekday = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6 || HOLIDAYS.has(d.slice(5))) continue;
    const time = out.length === 1 ? "14:00" : "10:00";
    out.push({ id: `${d}T${time}`, day: d, time });
  }
  return out;
}
