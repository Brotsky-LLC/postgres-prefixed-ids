import { readFileSync } from "node:fs";

/**
 * The SQL that creates the `"IdPrefix"` table and the id functions. Paste it
 * into a migration, or run it from a seed. Safe to run more than once.
 */
export const readInstallSql = (): string =>
  readFileSync(new URL("../sql/prefixed-ids.sql", import.meta.url), "utf8");

/** Runs the install SQL as one multi-statement batch (no parameters). */
export const installPrefixedIds = async (
  run: (sql: string) => Promise<unknown>
): Promise<void> => {
  await run(readInstallSql());
};
