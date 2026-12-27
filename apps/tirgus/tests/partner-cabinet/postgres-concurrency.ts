import { strict as assert } from "node:assert";
import type { CabinetAction } from "../../lib/partner-cabinet/contract";

/** Adapter supplied by a separately approved disposable PostgreSQL runner. Not PGlite. */
export type PostgreSqlConnection = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
};
export type PostgreSqlFactory = () => Promise<PostgreSqlConnection>;
export type ConcurrentCommand = {
  actorId: string; action: CabinetAction; payload: Record<string, unknown>;
  requestId: string; expectedRevision: number;
};
async function assertDisposable(connection: PostgreSqlConnection) {
  const result = await connection.query<{ database: string; address: string | null; backend: number }>(
    "SELECT current_database() database,inet_server_addr()::text address,pg_backend_pid() backend",
  );
  assert.match(result.rows[0].database, /^cabinet_test_[a-z0-9_]+$/);
  assert.ok(result.rows[0].address === null || ["127.0.0.1", "::1"].includes(result.rows[0].address),
    "Optional concurrency runner only permits local disposable PostgreSQL, never remote/live databases");
  return result.rows[0].backend;
}
async function execute(connection: PostgreSqlConnection, draft: ConcurrentCommand) {
  await connection.query("BEGIN");
  try {
    await connection.query("SELECT set_config('statement_timeout','15000',true)");
    await connection.query("SELECT set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: draft.actorId, role: "authenticated" }),
    ]);
    await connection.query("SET LOCAL ROLE authenticated");
    const result = await connection.query<{ value: unknown }>(
      "SELECT public.fr_cabinet_command($1::text,$2::jsonb,$3::uuid,$4::integer) value",
      [draft.action, JSON.stringify(draft.payload), draft.requestId, draft.expectedRevision],
    );
    await connection.query("COMMIT");
    return result.rows[0].value;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  }
}

/**
 * Deliberately has no default URL, driver, fixtures, credentials or auto-execution.
 * Caller must provision synthetic rows and prove final invariants after both commits.
 * Use two independent commands contending for >remaining capacity and expect one
 * fulfilled operation; repeat with identical payment requestId and expect two
 * fulfilled receipts but precisely one payment/share/audit in verify().
 */
export async function runPostgreSqlRace(
  factory: PostgreSqlFactory,
  commands: readonly [ConcurrentCommand, ConcurrentCommand],
  expectedFulfilled: 1 | 2,
  verify: (connection: PostgreSqlConnection) => Promise<void>,
) {
  const first = await factory();
  let second: PostgreSqlConnection | undefined;
  try {
    second = await factory();
    const firstPid = await assertDisposable(first), secondPid = await assertDisposable(second);
    assert.notEqual(firstPid, secondPid, "Concurrency requires separate PostgreSQL backend processes");
    const results = await Promise.allSettled([execute(first, commands[0]), execute(second, commands[1])]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, expectedFulfilled,
      "Unexpected number of committed contending operations");
    await verify(first);
    return results;
  } finally {
    await first.close();
    await second?.close();
  }
}

/** Two synthetic commands must individually fit but together exceed remaining capacity. */
export async function capacityRace(
  factory: PostgreSqlFactory, lockerId: string,
  commands: readonly [ConcurrentCommand, ConcurrentCommand],
) {
  assert.ok(commands.every(command => ["reservation.create", "share.add"].includes(command.action)));
  assert.ok(commands.every(command => command.payload.lockerId === lockerId));
  return runPostgreSqlRace(factory, commands, 1, async connection => {
    const result = await connection.query<{ total: number; used: number }>(
      "SELECT share_total_bps total,public.fr_capacity_used(id) used FROM public.fr_lockers WHERE id=$1::uuid", [lockerId],
    );
    assert.equal(result.rows.length, 1);
    assert.ok(result.rows[0].used <= result.rows[0].total, "Concurrent commands oversold capacity");
  });
}

/** Provision an invoiced synthetic reservation first; expected amount is post-command total. */
export async function paymentReplayRace(
  factory: PostgreSqlFactory, draft: ConcurrentCommand,
  expected: { reservationId: string; receivedCents: string; allocatedShares: 0 | 1 },
) {
  assert.equal(draft.action, "reservation.payment");
  assert.equal(draft.payload.id, expected.reservationId);
  return runPostgreSqlRace(factory, [draft, draft], 2, async connection => {
    const result = await connection.query<{
      received: string; payments: number; receipts: number; shares: number;
    }>(`
      SELECT r.received_cents::text received,
        (SELECT count(*)::int FROM public.fr_payments WHERE request_id=$2::uuid) payments,
        (SELECT count(*)::int FROM public.fr_receipts WHERE request_id=$2::uuid) receipts,
        (SELECT count(*)::int FROM public.fr_shares WHERE reservation_id=r.id) shares
      FROM public.fr_reservations r WHERE r.id=$1::uuid
    `, [expected.reservationId, draft.requestId]);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].received, expected.receivedCents);
    assert.equal(result.rows[0].payments, 1, "Concurrent replay inserted duplicate payments");
    assert.equal(result.rows[0].receipts, 1, "Concurrent replay inserted duplicate receipts");
    assert.equal(result.rows[0].shares, expected.allocatedShares, "Concurrent payment allocated incorrect share count");
  });
}
