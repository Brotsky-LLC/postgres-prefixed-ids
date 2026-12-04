/** Lower-case letter, then up to 15 lower-case letters or digits. */
export const PREFIX_PATTERN = /^[a-z][a-z0-9]{0,15}$/;

export interface PrefixValidation {
  isValid: boolean;
  errors: string[];
  /** Tables with no prefix configured. */
  missing: string[];
  /** Prefixes configured for tables that no longer exist. */
  extra: string[];
  /** Prefixes used by more than one table. */
  duplicates: Array<{ prefix: string; tables: string[] }>;
  /** Prefixes that do not match `PREFIX_PATTERN`. */
  invalid: Array<{ table: string; prefix: string }>;
}

/**
 * Checks a prefix map against the list of tables that need one. Run it in CI
 * so a new table can never ship with the three-letter fallback prefix.
 */
export const validatePrefixes = ({
  tables,
  prefixes,
}: {
  tables: Iterable<string>;
  prefixes: Readonly<Record<string, string>>;
}): PrefixValidation => {
  const tableSet = new Set(tables);
  const configured = Object.keys(prefixes);
  const missing = [...tableSet].filter((table) => !(table in prefixes)).sort();
  const extra = configured.filter((table) => !tableSet.has(table)).sort();

  const byPrefix = new Map<string, string[]>();
  const invalid: PrefixValidation["invalid"] = [];
  for (const [table, prefix] of Object.entries(prefixes)) {
    if (!PREFIX_PATTERN.test(prefix)) invalid.push({ table, prefix });
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), table]);
  }
  const duplicates = [...byPrefix]
    .filter(([, owners]) => owners.length > 1)
    .map(([prefix, owners]) => ({ prefix, tables: owners.sort() }));

  const errors: string[] = [];
  if (missing.length) errors.push(`Missing prefixes for: ${missing.join(", ")}`);
  if (extra.length) errors.push(`Prefixes for tables that do not exist: ${extra.join(", ")}`);
  for (const { prefix, tables: owners } of duplicates)
    errors.push(`Prefix "${prefix}" is used by ${owners.join(", ")}`);
  for (const { table, prefix } of invalid)
    errors.push(`Prefix "${prefix}" for ${table} must match ${PREFIX_PATTERN}`);

  return { isValid: errors.length === 0, errors, missing, extra, duplicates, invalid };
};

/**
 * The table name of every Prisma model (its `@@map` name when it has one),
 * from `Prisma.dmmf`.
 */
export const prismaModelTables = (dmmf: {
  datamodel: { models: ReadonlyArray<{ name: string; dbName?: string | null }> };
}): string[] => dmmf.datamodel.models.map((model) => model.dbName ?? model.name);
