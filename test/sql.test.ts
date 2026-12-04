import { describe, expect, test } from "bun:test";
import { countTablesMissingIdTrigger, readInstallSql } from "../src";
import { freshDatabase } from "./helpers";

describe("install SQL", () => {
  test("runs twice without error", async () => {
    const { pg } = await freshDatabase();
    await pg.exec(readInstallSql());
  });

  test("generate_prefixed_id makes <prefix>_<12 base62 chars>, all distinct", async () => {
    const { db } = await freshDatabase();
    const rows = await db.query<{ id: string }>(
      `SELECT generate_prefixed_id('usr') AS id FROM generate_series(1, 2000)`
    );
    for (const { id } of rows) expect(id).toMatch(/^usr_[0-9A-Za-z]{12}$/);
    expect(new Set(rows.map((row) => row.id)).size).toBe(2000);
  });

  test("suffix length is configurable and bounded", async () => {
    const { db } = await freshDatabase();
    const [row] = await db.query<{ id: string }>(`SELECT generate_prefixed_id('org', 20) AS id`);
    expect(row?.id).toMatch(/^org_[0-9A-Za-z]{20}$/);
    await expect(db.query(`SELECT prefixed_id_suffix(2)`)).rejects.toThrow();
  });

  test("trigger fills a missing id from the prefix table and keeps a given one", async () => {
    const { pg, db } = await freshDatabase();
    await pg.exec(`
      CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT);
      CREATE TABLE "Note" (id TEXT PRIMARY KEY);
      CREATE TABLE "Counter" (id INTEGER PRIMARY KEY);
      INSERT INTO "IdPrefix" ("tableName", "prefix") VALUES ('User', 'usr');
    `);
    expect(await countTablesMissingIdTrigger(db)).toBe(2);
    const [covered] = await db.query<{ n: number }>(`SELECT create_id_triggers_for_all_tables() AS n`);
    expect(covered?.n).toBe(2);
    expect(await countTablesMissingIdTrigger(db)).toBe(0);

    await pg.exec(`INSERT INTO "User" (email) VALUES ('a@example.com')`);
    await pg.exec(`INSERT INTO "User" (id, email) VALUES ('usr_kept', 'b@example.com')`);
    await pg.exec(`INSERT INTO "Note" DEFAULT VALUES`);
    const users = await db.query<{ id: string }>(`SELECT id FROM "User" ORDER BY email`);
    expect(users[0]?.id).toMatch(/^usr_[0-9A-Za-z]{12}$/);
    expect(users[1]?.id).toBe("usr_kept");
    const [note] = await db.query<{ id: string }>(`SELECT id FROM "Note"`);
    expect(note?.id).toMatch(/^not_/);

    const [dropped] = await db.query<{ n: number }>(`SELECT drop_all_id_triggers() AS n`);
    expect(dropped?.n).toBe(2);
    expect(await countTablesMissingIdTrigger(db)).toBe(2);
  });

  test("a 63-byte truncated trigger name still counts as present", async () => {
    const { pg, db } = await freshDatabase();
    const longName = "A".repeat(60);
    await pg.exec(`CREATE TABLE "${longName}" (id TEXT PRIMARY KEY)`);
    await db.query(`SELECT create_id_triggers_for_all_tables()`);
    expect(await countTablesMissingIdTrigger(db)).toBe(0);
  });

  test("rejects a malformed prefix", async () => {
    const { db } = await freshDatabase();
    await expect(
      db.query(`INSERT INTO "IdPrefix" ("tableName", "prefix") VALUES ('X', 'Bad-Prefix')`)
    ).rejects.toThrow();
  });
});
