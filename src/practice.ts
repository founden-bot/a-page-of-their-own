/** Three made-up customers for the practice desk, the way AWS shares leads: one sentence of their own, and who they are. */
import type { Json } from "./partner.ts";

const PEOPLE = [
  {
    title: "Tidewater Cold Storage: freezer doors", company: "Tidewater Cold Storage", industry: "Transportation and Logistics", maturity: "Evaluating",
    contact: { FirstName: "Dana", LastName: "Whitlock", BusinessTitle: "VP Operations", Email: "dana.whitlock@example.com", Phone: "+12025550143" },
    source: "Webinar", where: "Keeping food safe with IoT", did: "Asked a question", on: "2026-12-22T15:00:00Z",
    words: "Freezer doors left open cost us two loads of shrimp this year and nobody was told until morning.",
  },
  {
    title: "Pinecrest Orchids: heating alarm", company: "Pinecrest Orchids", industry: "Agriculture", maturity: "Not started",
    contact: { FirstName: "Marcus", LastName: "Bell", BusinessTitle: "Owner", Email: "marcus.bell@example.com", Phone: "+12025550171" },
    source: "Event", where: "Growers' day at the AWS booth", did: "Talked to us at the booth", on: "2026-12-17T10:00:00Z",
    words: "The heating went out on a January night and we lost nine thousand orchids. I found them when I came in for coffee.",
  },
  {
    title: "Larkspur Hotels: hot water records", company: "Larkspur Hotels", industry: "Hospitality", maturity: "Using a few services",
    contact: { FirstName: "Elena", LastName: "Ruiz", BusinessTitle: "Director of Facilities", Email: "elena.ruiz@example.com", Phone: "+12025550186" },
    source: "Content", where: "Guide: sensors for old buildings", did: "Downloaded the guide", on: "2026-12-18T09:00:00Z",
    words: "In eleven hotels somebody walks round every day with a clipboard to write down the hot water temperatures for the health inspector.",
  },
];

/** AWS refuses a second opportunity with the same customer website as a duplicate, so every desk gets addresses of its own. */
export const practiceLeads = (): { title: string; lead: Json }[] => {
  const own = crypto.randomUUID().slice(0, 8);
  return PEOPLE.map((p) => ({
    title: p.title,
    lead: {
      QualificationStatus: "Unqualified",
      Customer: { CompanyName: p.company, Industry: p.industry, WebsiteUrl: `https://${p.company.toLowerCase().replace(/[^a-z]+/g, "-")}-${own}.example.com`, Address: { CountryCode: "US" }, AwsMaturity: p.maturity },
      Interactions: [{ SourceType: p.source, SourceId: `practice-${own}`, SourceName: p.where, Usecase: "IOT", InteractionDate: p.on, CustomerAction: p.did, BusinessProblem: p.words, Contact: p.contact }],
    },
  }));
};
