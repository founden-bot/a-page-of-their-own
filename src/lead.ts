/** A lead as AWS hands it over: Partner Central's engagement, brought down to what matters here. */
import type { Json } from "./partner.ts";
import { day } from "./numbers.ts";

export interface Lead {
  /** The engagement at Partner Central, and the part of it that holds the lead. */
  engagement: string;
  context: string;
  company: string;
  industry: string;
  place: string;
  maturity: string;
  contact: { firstName: string; lastName: string; title: string; email: string };
  /** What they did to become a lead, where, and when. */
  did: string;
  where: string;
  on: string;
  useCase: string;
  /** Their own words. */
  words: string;
}

const s = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const o = (v: unknown): Json => (v ?? {}) as Json;
const COUNTRY: Record<string, string> = { US: "United States", CA: "Canada", GB: "United Kingdom", DE: "Germany", FR: "France", NL: "Netherlands", AU: "Australia" };

export function leadOf(engagement: Json): Lead | null {
  const context = ((engagement["Contexts"] as Json[] | undefined) ?? []).find((c) => c["Type"] === "Lead");
  if (!context) return null;
  const lead = o(o(context["Payload"])["Lead"]), customer = o(lead["Customer"]), address = o(customer["Address"]);
  const first = o((lead["Interactions"] as Json[] | undefined)?.find((i) => s(i["BusinessProblem"]))), contact = o(first["Contact"]);
  if (!s(first["BusinessProblem"])) return null;
  return {
    engagement: s(engagement["Id"]), context: s(context["Id"]),
    company: s(customer["CompanyName"]), industry: s(customer["Industry"]), maturity: s(customer["AwsMaturity"]),
    place: [address["City"], address["StateOrRegion"], address["PostalCode"], COUNTRY[s(address["CountryCode"])] ?? address["CountryCode"]].map(s).filter(Boolean).join(", "),
    contact: { firstName: s(contact["FirstName"]), lastName: s(contact["LastName"]), title: s(contact["BusinessTitle"]), email: s(contact["Email"]) },
    did: s(first["CustomerAction"]), where: s(first["SourceName"]), on: s(first["InteractionDate"]).slice(0, 10), useCase: s(first["Usecase"]),
    words: s(first["BusinessProblem"]),
  };
}

export const person = (l: Lead): string => `${l.contact.firstName} ${l.contact.lastName}`.trim();

/** The lead in full sentences: what the model reads, and the first two facts of the case. */
export const leadFacts = (l: Lead): [string, string] => [
  `${person(l)}, ${l.contact.title} at ${l.company}, ${l.contact.email}. ${l.did} at "${l.where}" on ${day(l.on)}: "${l.words}"`,
  `${l.company} is in ${l.place}. Industry: ${l.industry}.${l.maturity ? ` On AWS: ${l.maturity.toLowerCase()}.` : ""}`,
];
