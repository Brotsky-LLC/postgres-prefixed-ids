import { describe, expect, test } from "bun:test";
import { planPrefixSync, syncIdPrefixes } from "../src";
import { freshDatabase } from "./helpers";

describe("planPrefixSync", () => {
  test("sorts rows into insert, reassign, update and unchanged", () => {
    const plan = planPrefixSync(
      { User: "usr", Coupon: "cpn", Org: "org2", Note: "not" },
      [
        { tableName: "User", prefix: "usr" },
        { tableName: "CouponDefinition", prefix: "cpn" },
        { tableName: "Org", prefix: "org" },
      ]
    );
    expect(plan.unchanged).toBe(1);
    expect(plan.reassign).toEqual([{ fromTableName: "CouponDefinition", tableName: "Coupon", prefix: "cpn" }]);
    expect(plan.update).toEqual([{ tableName: "Org", prefix: "org2" }]);
    expect(plan.insert).toEqual([{ tableName: "Note", prefix: "not" }]);
  });
});

describe("syncIdPrefixes", () => {
  test("writes prefixes, refreshes triggers, then skips when nothing changed", async () => {
    const { pg, db } = await freshDatabase();
    await pg.exec(`CREATE TABLE "User" (id TEXT PRIMARY KEY); CREATE TABLE "Team" (id TEXT PRIMARY KEY);`);

    const first = await syncIdPrefixes({ db, prefixes: { User: "usr", Team: "team" } });
    expect(first.plan.insert).toHaveLength(2);
    expect(first.triggers).toEqual({ refreshed: true, reason: "prefix-changes", tablesMissingIdTrigger: null });

    const second = await syncIdPrefixes({ db, prefixes: { User: "usr", Team: "team" } });
    expect(second.triggers).toEqual({ refreshed: false, reason: "unchanged", tablesMissingIdTrigger: 0 });

    await pg.exec(`INSERT INTO "Team" DEFAULT VALUES`);
    const [team] = await db.query<{ id: string }>(`SELECT id FROM "Team"`);
    expect(team?.id).toMatch(/^team_[0-9A-Za-z]{12}$/);
  });

  test("repairs a table left without a trigger even when no prefix changed", async () => {
    const { pg, db } = await freshDatabase();
    await pg.exec(`CREATE TABLE "User" (id TEXT PRIMARY KEY)`);
    // A previous run committed the prefix row and died before the refresh.
    await pg.exec(`INSERT INTO "IdPrefix" ("tableName", "prefix") VALUES ('User', 'usr')`);

    const result = await syncIdPrefixes({ db, prefixes: { User: "usr" } });
    expect(result.triggers).toEqual({ refreshed: true, reason: "missing-triggers", tablesMissingIdTrigger: 1 });
  });

  test("a renamed table keeps its prefix", async () => {
    const { pg, db } = await freshDatabase();
    await pg.exec(`CREATE TABLE "Coupon" (id TEXT PRIMARY KEY)`);
    await pg.exec(`INSERT INTO "IdPrefix" ("tableName", "prefix") VALUES ('CouponDefinition', 'cpn')`);
    await syncIdPrefixes({ db, prefixes: { Coupon: "cpn" } });
    const rows = await db.query(`SELECT "tableName", "prefix" FROM "IdPrefix"`);
    expect(rows).toEqual([{ tableName: "Coupon", prefix: "cpn" }]);
  });
});
