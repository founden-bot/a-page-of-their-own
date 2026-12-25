/**
 * The writer's model. It writes words for a page and answers from the partner's facts. It has no way to reach Partner
 * Central. Three places can do the thinking:
 *   - Anthropic's API, with your own key (ANTHROPIC_API_KEY),
 *   - any endpoint that speaks OpenAI's chat format (OPENAI_COMPATIBLE_URL, _KEY and _MODEL),
 *   - a plain HTTP endpoint that takes the request and returns the answer (BRAIN_URL), which is how the practice desk
 *     runs on Founden's gateway and how the evals run on a Claude Code plan.
 */
export interface BrainEnv {
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  OPENAI_COMPATIBLE_URL?: string;
  OPENAI_COMPATIBLE_KEY?: string;
  OPENAI_COMPATIBLE_MODEL?: string;
  /** More fields for the request, as JSON: what one host or one model wants, such as {"reasoning_effort":"low"}. */
  OPENAI_COMPATIBLE_EXTRA?: string;
  BRAIN_URL?: string;
  BRAIN_TOKEN?: string;
  BRAIN_MODEL?: string;
}

export interface Question {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  schema: unknown;
  /** The most the answer may take. */
  tokens: number;
  seconds: number;
}

/** The JSON in a model's text. Open models put their thinking in front of it, or a fence around it, on some hosts. */
export function jsonIn(text: string): unknown {
  const after = text.slice(text.lastIndexOf("</think>") + 1);
  const from = after.indexOf("{"), to = after.lastIndexOf("}");
  if (from < 0 || to < from) throw new Error(`The model gave no answer to read: ${text.slice(0, 120) || "(nothing)"}`);
  return JSON.parse(after.slice(from, to + 1));
}

export async function think<T>(env: BrainEnv, q: Question): Promise<T> {
  const post = async (url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(q.seconds * 1000) });
    if (!r.ok) throw new Error(`The model answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return (await r.json()) as Record<string, unknown>;
  };
  const { system, messages, schema } = q;

  if (env.BRAIN_URL) {
    const d = await post(env.BRAIN_URL, env.BRAIN_TOKEN ? { authorization: `Bearer ${env.BRAIN_TOKEN}` } : {}, {
      system, messages, json_schema: schema, max_tokens: q.tokens, effort: "low", feature: "a-page-of-their-own", ...(env.BRAIN_MODEL ? { model: env.BRAIN_MODEL } : {}),
    });
    return (d["json"] ?? jsonIn(String(d["text"] ?? ""))) as T;
  }
  if (env.ANTHROPIC_API_KEY) {
    const d = await post("https://api.anthropic.com/v1/messages", { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }, {
      model: env.ANTHROPIC_MODEL || "claude-sonnet-5-6", max_tokens: q.tokens + 1500, system, messages,
      output_config: { effort: "low", format: { type: "json_schema", schema } },
    });
    const block = (d["content"] as { type: string; text?: string }[]).find((c) => c.type === "text");
    return jsonIn(block?.text ?? "") as T;
  }
  if (env.OPENAI_COMPATIBLE_URL && env.OPENAI_COMPATIBLE_MODEL) {
    const d = await post(`${env.OPENAI_COMPATIBLE_URL.replace(/\/$/, "")}/chat/completions`, { authorization: `Bearer ${env.OPENAI_COMPATIBLE_KEY ?? ""}` }, {
      model: env.OPENAI_COMPATIBLE_MODEL,
      max_tokens: q.tokens + 3000, // a model that thinks first spends these too
      // The schema goes in the prompt as well: not every open model is held to response_format.
      messages: [{ role: "system", content: `${system}\n\nAnswer with one JSON object and nothing else. It must match this schema:\n${JSON.stringify(schema)}` }, ...messages],
      response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
      ...(env.OPENAI_COMPATIBLE_EXTRA ? (JSON.parse(env.OPENAI_COMPATIBLE_EXTRA) as Record<string, unknown>) : {}),
    });
    const choice = (d["choices"] as { message: { content: string | null }; finish_reason?: string }[] | undefined)?.[0];
    if (choice?.finish_reason === "length") throw new Error("The model ran out of room before it answered.");
    return jsonIn(choice?.message.content ?? "") as T;
  }
  throw new Error("No model is set: give ANTHROPIC_API_KEY, OPENAI_COMPATIBLE_URL or BRAIN_URL.");
}
