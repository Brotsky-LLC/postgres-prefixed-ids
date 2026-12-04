import { PGlite } from "@electric-sql/pglite";
import type { PrefixedIdDatabase } from "../src";
import { readInstallSql } from "../src";

export const freshDatabase = async (): Promise<{ pg: PGlite; db: PrefixedIdDatabase }> => {
  const pg = new PGlite();
  await pg.exec(readInstallSql());
  const db: PrefixedIdDatabase = {
    query: async <Row>(sql: string, params: readonly unknown[] = []) =>
      (await pg.query<Row>(sql, params as unknown[])).rows,
  };
  return { pg, db };
};
