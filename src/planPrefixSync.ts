export interface PrefixRow {
  tableName: string;
  prefix: string;
}

export interface PrefixSyncPlan {
  insert: PrefixRow[];
  /** A prefix moving to a renamed table: keeps the unique prefix in place. */
  reassign: Array<PrefixRow & { fromTableName: string }>;
  /** A table whose prefix changed. */
  update: PrefixRow[];
  unchanged: number;
}

/**
 * Compares the wanted prefixes with the rows already in `"IdPrefix"`. A prefix
 * that already belongs to another table name is treated as a rename and
 * reassigned, so renaming a table does not trip the unique prefix.
 */
export const planPrefixSync = (
  wanted: Readonly<Record<string, string>>,
  existing: readonly PrefixRow[]
): PrefixSyncPlan => {
  const prefixByTable = new Map(existing.map((row) => [row.tableName, row.prefix]));
  const tableByPrefix = new Map(existing.map((row) => [row.prefix, row.tableName]));
  const plan: PrefixSyncPlan = { insert: [], reassign: [], update: [], unchanged: 0 };

  for (const [tableName, prefix] of Object.entries(wanted)) {
    const currentPrefix = prefixByTable.get(tableName);
    const currentOwner = tableByPrefix.get(prefix);
    if (currentPrefix === prefix) plan.unchanged += 1;
    else if (currentPrefix !== undefined) plan.update.push({ tableName, prefix });
    else if (currentOwner !== undefined && !(currentOwner in wanted))
      plan.reassign.push({ fromTableName: currentOwner, tableName, prefix });
    else plan.insert.push({ tableName, prefix });
  }
  return plan;
};
