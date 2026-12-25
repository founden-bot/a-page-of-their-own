/** Writes a customer's page: the model writes, plain code checks, and a page with something wrong goes back once with what is wrong. */
import { type BrainEnv, think } from "./brain.ts";
import type { Lead } from "./lead.ts";
import { ANSWER_SCHEMA, ANSWER_SYSTEM, type PageText, SCHEMA, SYSTEM, checkedAnswer, problems, request } from "./page.ts";

export async function writePage(env: BrainEnv, lead: Lead, play: string, onStep: (s: string) => void): Promise<PageText> {
  const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: request(lead, play) }];
  for (let tries = 0; ; tries++) {
    const page = await think<PageText>(env, { system: SYSTEM, messages, schema: SCHEMA, tokens: 3500, seconds: 90 });
    const wrong = problems(page, lead, play);
    if (!wrong.length) return page;
    if (tries === 2) throw new Error(`The page did not pass its check: ${wrong[0]}`);
    onStep(wrong.length === 1 ? "One thing on it was not said by anybody. Writing it again." : `${wrong.length} things on it did not pass the check. Writing it again.`);
    messages.push({ role: "assistant", content: JSON.stringify(page) }, { role: "user", content: `This page cannot go out yet:\n- ${wrong.join("\n- ")}\n\nWrite the whole page again with only these things put right.` });
  }
}

export async function answer(env: BrainEnv, question: string): Promise<{ known: boolean; answer: string }> {
  return checkedAnswer(question, await think(env, { system: ANSWER_SYSTEM, messages: [{ role: "user", content: question }], schema: ANSWER_SCHEMA, tokens: 400, seconds: 25 }));
}
