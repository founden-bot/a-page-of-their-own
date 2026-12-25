/** Which desk an opportunity belongs to, so AWS's news finds its way, and how much of the practice desk is used up today. */
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index.ts";

export class Register extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS opportunities (id TEXT PRIMARY KEY, desk TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what));
    `);
  }

  keep(id: string, desk: string): void {
    this.ctx.storage.sql.exec("DELETE FROM opportunities WHERE at < ?", Date.now() - 30 * 86_400_000);
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO opportunities (id, desk, at) VALUES (?, ?, ?)", id, desk, Date.now());
  }

  whose(id: string): string | null {
    return this.ctx.storage.sql.exec<{ desk: string }>("SELECT desk FROM opportunities WHERE id = ?", id).toArray()[0]?.desk ?? null;
  }

  /** Takes one of today's, or says there is none left. */
  take(what: string, most: number): boolean {
    const day = new Date().toISOString().slice(0, 10);
    this.ctx.storage.sql.exec("DELETE FROM used WHERE day < ?", day);
    const n = this.ctx.storage.sql.exec<{ n: number }>("SELECT n FROM used WHERE day = ? AND what = ?", day, what).toArray()[0]?.n ?? 0;
    if (n >= most) return false;
    this.ctx.storage.sql.exec("INSERT INTO used (day, what, n) VALUES (?, ?, 1) ON CONFLICT (day, what) DO UPDATE SET n = n + 1", day, what);
    return true;
  }
}
