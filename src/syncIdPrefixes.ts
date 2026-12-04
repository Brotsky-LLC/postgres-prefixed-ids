import { countTablesMissingIdTrigger } from "./countTablesMissingIdTrigger";
import type { PrefixedIdDatabase } from "./database";
import { type DeadlockRetryOptions, runWithPostgresDeadlockRetry } from "./deadlockRetry";
import { type PrefixRow, type PrefixSyncPlan, planPrefixSync } from "./planPrefixSync";

export interface SyncIdPrefixesResult {
  plan: PrefixSyncPlan;
  /**
   * Whether the all-table trigger refresh ran, and why. It is skipped only
   * when no prefix changed AND every table already has its trigger.
   */
  triggers: {
    refreshed: boolean;
    reason: "prefix-changes" | "missing-triggers" | "unchanged";
    tablesMissingIdTrigger: number | null;
  };
}

/**
 * Brings `"IdPrefix"` in line with `prefixes` and makes sure every table has
 * its id trigger. Call it from a seed or deploy step, after the install SQL.
 *
 * The trigger refresh locks every table, so it runs only when needed. The
 * missing-trigger check is what makes skipping safe to repeat: the prefix
 * writes commit before the refresh, so a run that dies on the refresh would
 * otherwise see "no changes" next time and leave a table with no id
 * generation forever.
 */
export const syncIdPrefixes = async ({
  db,
  prefixes,
  schema = "public",
  suffixLength = 12,
  retry,
}: {
  db: PrefixedIdDatabase;
  /** Table name -> prefix. Validate it with `validatePrefixes` first. */
  prefixes: Readonly<Record<string, string>>;
  schema?: string;
  suffixLength?: number;
  retry?: DeadlockRetryOptions;
}): Promise<SyncIdPrefixesResult> => {
  const existing = await db.query<PrefixRow>(`SELECT "tableName", "prefix" FROM "IdPrefix"`);
  const plan = planPrefixSync(prefixes, existing);

  // Reassign first, so inserts never hit the unique prefix.
  for (const { fromTableName, tableName, prefix } of plan.reassign) {
    await db.query(
      `UPDATE "IdPrefix" SET "tableName" = $1, "updatedAt" = now() WHERE "tableName" = $2 AND "prefix" = $3`,
      [tableName, fromTableName, prefix]
    );
  }
  for (const { tableName, prefix } of plan.update) {
    await db.query(
      `UPDATE "IdPrefix" SET "prefix" = $1, "updatedAt" = now() WHERE "tableName" = $2`,
      [prefix, tableName]
    );
  }
  if (plan.insert.length > 0) {
    // One statement for every new row: all land or none do.
    await db.query(
      `INSERT INTO "IdPrefix" ("tableName", "prefix")
       SELECT * FROM unnest($1::text[], $2::text[])`,
      [plan.insert.map((row) => row.tableName), plan.insert.map((row) => row.prefix)]
    );
  }

  const refresh = () =>
    runWithPostgresDeadlockRetry(
      () => db.query(`SELECT create_id_triggers_for_all_tables($1, $2)`, [schema, suffixLength]),
      retry
    );

  if (plan.insert.length + plan.reassign.length + plan.update.length > 0) {
    await refresh();
    return { plan, triggers: { refreshed: true, reason: "prefix-changes", tablesMissingIdTrigger: null } };
  }
  const missing = await countTablesMissingIdTrigger(db, schema);
  if (missing > 0) {
    await refresh();
    return { plan, triggers: { refreshed: true, reason: "missing-triggers", tablesMissingIdTrigger: missing } };
  }
  return { plan, triggers: { refreshed: false, reason: "unchanged", tablesMissingIdTrigger: 0 } };
};
