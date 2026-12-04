/**
 * The one thing this package needs from your database driver: run a
 * parameterised statement (`$1`, `$2`, ...) and return its rows.
 *
 *   // node-postgres
 *   const db: PrefixedIdDatabase = { query: async (sql, params) => (await pool.query(sql, params)).rows };
 *   // Prisma
 *   const db: PrefixedIdDatabase = { query: (sql, params = []) => prisma.$queryRawUnsafe(sql, ...params) };
 */
export interface PrefixedIdDatabase {
  query<Row = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<Row[]>;
}
