# Postgres Prefixed IDs for readable primary keys

`@brotskyllc/postgres-prefixed-ids` generates readable, table-specific text IDs in PostgreSQL, such as `usr_4kQ9xT2mBa7c`. It includes SQL triggers, a prefix registry, and a deploy-time prefix sync utility.

[npm package](https://www.npmjs.com/package/@brotskyllc/postgres-prefixed-ids) · [License](./LICENSE)

<p>
  <a href="https://www.prlane.com/"><img src="https://www.prlane.com/brand/prlane/prlane-symbol-dark.png" alt="" height="24" align="absmiddle"> Proudly uses PRLane</a>
  &nbsp;·&nbsp;
  <a href="https://www.brotskydesigns.com/"><img src="https://www.brotskydesigns.com/apple-touch-icon.png" alt="" height="24" align="absmiddle"> By Brotsky, LLC</a>
</p>

Readable, prefixed text primary keys for PostgreSQL:

```
usr_4kQ9xT2mBa7c   team_Zp81rWq0LmXe   inv_b7TQe2Hn0sKd
```

You can tell what an id points at from a log line, a URL or a support ticket,
and an id pasted into the wrong place fails loudly instead of matching a row
in another table.

Ids are made **in the database** by a `BEFORE INSERT` trigger, so every writer
(your ORM, raw SQL, a psql session, a bulk import) gets the same ids with no
application code. The prefixes live in one table, `"IdPrefix"`, and a small
sync step keeps that table in line with your config on every deploy.

- No extensions. PostgreSQL 14+.
- 12 base62 characters of randomness by default (about 71 bits), adjustable
  from 4 to 64.
- Works with Prisma, node-postgres, Drizzle, Kysely or anything that can run a
  parameterised query.
- Tests run against a real Postgres engine in-process (PGlite).

MIT licensed.

## Used by

<p>
  <a href="https://www.myguardforce.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.myguardforce.com/myguardforce-logo-dark.svg"><img src="https://www.myguardforce.com/myguardforce-logo.png" alt="" height="24" align="absmiddle"></picture> MyGuardForce</a>
</p>

MyGuardForce uses the original prefixed ID generator in PostgreSQL.

## Install

```sh
npm install @brotskyllc/postgres-prefixed-ids
```

## 1. Install the SQL

Copy [`sql/prefixed-ids.sql`](sql/prefixed-ids.sql) into a migration (it is
safe to run more than once). The npm package also exposes the SQL file through
`@brotskyllc/postgres-prefixed-ids/sql`, and a seed can execute it using
`installPrefixedIds`:

```ts
import { installPrefixedIds } from "@brotskyllc/postgres-prefixed-ids";
await installPrefixedIds((sql) => pool.query(sql));
```

It creates:

| Object | What it does |
| --- | --- |
| `"IdPrefix"` table | `tableName` → `prefix` (lower-case letter, then up to 15 letters or digits; unique) |
| `generate_prefixed_id(prefix, length = 12)` | `<prefix>_<random>`; usable as a column default |
| `set_prefixed_id_from_table_name()` | the trigger: fills `NEW.id` when it is NULL or empty, keeps an id you supplied |
| `create_id_triggers_for_all_tables(schema = 'public', length = 12)` | adds the trigger to every table with a `text` `id` column |
| `drop_all_id_triggers(schema = 'public')` | removes them |

A table with no `"IdPrefix"` row falls back to the first three letters of its
name. Treat that as a safety net, not a feature: validate in CI (step 3).

## 2. Sync your prefixes on deploy

```ts
import { syncIdPrefixes } from "@brotskyllc/postgres-prefixed-ids";

const PREFIXES = { User: "usr", Team: "team", Invoice: "inv" };

// node-postgres
const db = { query: async (sql, params) => (await pool.query(sql, params)).rows };
// or Prisma
const db = { query: (sql, params = []) => prisma.$queryRawUnsafe(sql, ...params) };

const { plan, triggers } = await syncIdPrefixes({ db, prefixes: PREFIXES });
```

What it does:

- Inserts new prefixes in one statement, updates changed ones, and treats a
  prefix already held by a table name you no longer list as a **rename**
  (`CouponDefinition` → `Coupon` keeps `cpn`).
- Refreshes the triggers on every table only when it has to. That refresh
  locks every table, so it is skipped when no prefix changed **and** every
  table already has its trigger. The second condition matters: prefix rows
  commit before the refresh, so without it a deploy that died mid-refresh
  would look "unchanged" next time and leave a new table with no id
  generation, silently, forever.
- Retries the refresh on a deadlock (SQLSTATE `40P01`, including Prisma's
  `P2010` wrapper) with a short linear back-off. Any other error is thrown.

## 3. Validate in CI

```ts
import { prismaModelTables, validatePrefixes } from "@brotskyllc/postgres-prefixed-ids";
import { Prisma } from "@prisma/client";

const result = validatePrefixes({
  tables: prismaModelTables(Prisma.dmmf), // uses @@map names
  prefixes: PREFIXES,
});
if (!result.isValid) {
  console.error(result.errors.join("\n"));
  process.exit(1);
}
```

It reports tables with no prefix, prefixes for tables that no longer exist,
prefixes shared by two tables, and prefixes that break the format.

## With Prisma

Declare ids as plain strings and let the trigger fill them:

```prisma
model User {
  id String @id @default(dbgenerated("generate_prefixed_id('usr')"))
}
```

The `dbgenerated` default keeps Prisma from requiring an id in `create()`; the
trigger then fills any row written without one, including rows from raw SQL.

## Other helpers

- `countTablesMissingIdTrigger(db, schema?)`: catalog-only health check,
  matching triggers by function rather than name (PostgreSQL truncates long
  trigger names to 63 bytes, which would otherwise look like a missing
  trigger forever).
- `planPrefixSync(wanted, existing)`: the pure diff `syncIdPrefixes` uses.
- `runWithPostgresDeadlockRetry(fn, options)` and `isPostgresDeadlock(error)`.

## Development

```sh
bun install
bun test test
bun run typecheck
```

## Frequently asked questions

### Can I use prefixed IDs with Prisma?

Yes. Use a string ID with the database-generated default shown in the Prisma example and install the trigger for the relevant table. PostgreSQL generates the ID on insert.

## License

MIT © Brotsky, LLC
