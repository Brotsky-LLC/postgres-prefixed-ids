import { describe, expect, test } from "bun:test";
import { isPostgresDeadlock, prismaModelTables, runWithPostgresDeadlockRetry, validatePrefixes } from "../src";

describe("validatePrefixes", () => {
  test("reports missing, extra, duplicate and malformed prefixes", () => {
    const result = validatePrefixes({
      tables: ["User", "Team", "Note"],
      prefixes: { User: "usr", Team: "usr", Gone: "gon", Note: "Not!" },
    });
    expect(result.isValid).toBe(false);
    expect(result.missing).toEqual([]);
    expect(result.extra).toEqual(["Gone"]);
    expect(result.duplicates).toEqual([{ prefix: "usr", tables: ["Team", "User"] }]);
    expect(result.invalid).toEqual([{ table: "Note", prefix: "Not!" }]);
  });

  test("passes a complete, unique map", () => {
    expect(validatePrefixes({ tables: ["User"], prefixes: { User: "usr" } }).isValid).toBe(true);
  });

  test("prismaModelTables uses the mapped table name", () => {
    expect(
      prismaModelTables({ datamodel: { models: [{ name: "User", dbName: "users" }, { name: "Team", dbName: null }] } })
    ).toEqual(["users", "Team"]);
  });
});

describe("runWithPostgresDeadlockRetry", () => {
  const deadlock = Object.assign(new Error("deadlock"), { code: "40P01" });
  const prismaDeadlock = Object.assign(new Error("raw failed"), { code: "P2010", meta: { code: "40P01" } });

  test("recognises driver and Prisma deadlocks", () => {
    expect(isPostgresDeadlock(deadlock)).toBe(true);
    expect(isPostgresDeadlock(prismaDeadlock)).toBe(true);
    expect(isPostgresDeadlock(new Error("other"))).toBe(false);
  });

  test("retries a deadlock with linear back-off, then succeeds", async () => {
    const delays: number[] = [];
    let calls = 0;
    const value = await runWithPostgresDeadlockRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw deadlock;
        return "ok";
      },
      { sleepFn: async (ms) => void delays.push(ms) }
    );
    expect(value).toBe("ok");
    expect(delays).toEqual([150, 300]);
  });

  test("throws other errors at once and gives up after maxAttempts", async () => {
    let calls = 0;
    await expect(
      runWithPostgresDeadlockRetry(async () => {
        calls += 1;
        throw new Error("syntax");
      })
    ).rejects.toThrow("syntax");
    expect(calls).toBe(1);
    await expect(
      runWithPostgresDeadlockRetry(async () => { throw deadlock; }, { maxAttempts: 2, sleepFn: async () => {} })
    ).rejects.toBe(deadlock);
  });
});
