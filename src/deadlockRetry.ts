const DEADLOCK_SQLSTATE = "40P01";

const stringProperty = (value: unknown, key: string): string | undefined => {
  if (!value || typeof value !== "object" || !(key in value)) return undefined;
  const candidate = (value as Record<string, unknown>)[key];
  return typeof candidate === "string" ? candidate : undefined;
};

/**
 * True for a PostgreSQL deadlock (SQLSTATE 40P01), whether the driver puts the
 * code on the error (node-postgres) or Prisma wraps it as P2010 with the
 * SQLSTATE in `meta`.
 */
export const isPostgresDeadlock = (error: unknown): boolean => {
  const code = stringProperty(error, "code");
  if (code === DEADLOCK_SQLSTATE) return true;
  if (code !== "P2010" || !error || typeof error !== "object") return false;
  const meta = (error as { meta?: unknown }).meta;
  return (
    stringProperty(meta, "code") === DEADLOCK_SQLSTATE ||
    stringProperty(meta, "message")?.includes(DEADLOCK_SQLSTATE) === true
  );
};

export interface DeadlockRetryOptions {
  /** Total attempts, including the first. Default 3. */
  maxAttempts?: number;
  /** Linear back-off: `baseDelayMs * failedAttempt`. Default 150. */
  baseDelayMs?: number;
  /** Replaces the real timer (tests). */
  sleepFn?: (delayMs: number) => Promise<void>;
}

/**
 * Runs idempotent DDL, retrying only on a deadlock. Refreshing triggers on
 * every table takes locks that can deadlock with a concurrent migration or
 * long transaction; any other error is thrown at once.
 */
export const runWithPostgresDeadlockRetry = async <T>(
  operation: () => Promise<T>,
  options: DeadlockRetryOptions = {}
): Promise<T> => {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 150);
  const sleep =
    options.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isPostgresDeadlock(error)) throw error;
      await sleep(baseDelayMs * attempt);
    }
  }
};
