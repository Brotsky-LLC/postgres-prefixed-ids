import type { PrefixedIdDatabase } from "./database";

/**
 * Counts the tables `create_id_triggers_for_all_tables()` would cover that have
 * no id trigger yet. Reads pg_catalog only (ACCESS SHARE), so it is cheap to
 * run on every deploy, unlike the refresh it guards. Matches the trigger by
 * its function rather than its name, because PostgreSQL truncates a long
 * trigger name to 63 bytes.
 */
export const COUNT_TABLES_MISSING_ID_TRIGGER_SQL = `
SELECT COUNT(*)::int AS missing
FROM pg_class cl
JOIN pg_namespace n ON n.oid = cl.relnamespace
JOIN pg_attribute a
  ON a.attrelid = cl.oid AND a.attname = 'id' AND a.attnum > 0 AND NOT a.attisdropped
JOIN pg_type ty ON ty.oid = a.atttypid
WHERE n.nspname = $1
  AND cl.relkind IN ('r', 'p')
  AND (CASE WHEN ty.typtype = 'd' THEN ty.typbasetype ELSE ty.oid END) = 'text'::regtype
  AND cl.relname <> 'IdPrefix'
  AND NOT EXISTS (
    SELECT 1
    FROM pg_trigger tg
    JOIN pg_proc p ON p.oid = tg.tgfoid
    WHERE tg.tgrelid = cl.oid
      AND NOT tg.tgisinternal
      AND p.proname = 'set_prefixed_id_from_table_name'
  )`;

export const countTablesMissingIdTrigger = async (
  db: PrefixedIdDatabase,
  schema = "public"
): Promise<number> => {
  const rows = await db.query<{ missing: number }>(COUNT_TABLES_MISSING_ID_TRIGGER_SQL, [schema]);
  return Number(rows[0]?.missing ?? 0);
};
