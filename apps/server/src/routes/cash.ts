import {
  balanceAt,
  type CashLock,
  type CashMovement,
  cashEffect,
  cashSeries,
  cashSummary,
  checkLock,
  correctionDelta,
  dec,
  deleteAccount,
  type HorizonKind,
  horizonStart,
  netWorth,
  netWorthSeries,
  round,
  sum,
  toDecimalString,
} from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { overview } from "../overview.ts";
import { type SeriesCache, seriesCache } from "../performance.ts";
import { romeDate } from "../prices/time.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

/** Cash accounts and goals (domain.md "Cash accounts and goals"). Everything is EUR. */

const Money = Decimal.describe("EUR");

/** Euro and cents, as the user types them. */
const MoneyInput = z
  .string()
  .regex(/^-?\d{1,13}(\.\d{1,2})?$/)
  .meta({ id: "MoneyInput", description: 'EUR with at most 2 decimals, e.g. "-12.50"' });
const PositiveMoney = MoneyInput.refine((v) => !v.startsWith("-") && /[1-9]/.test(v), {
  message: "Must be greater than 0",
});
const NonNegativeMoney = MoneyInput.refine((v) => !v.startsWith("-"), {
  message: "Must not be negative",
});

const Name = z.string().trim().min(1).max(80);
const Note = z.string().trim().max(500).nullable().optional();

const CashAccount = z
  .object({
    id: z.number().int(),
    name: z.string(),
    createdAt: z.iso.datetime(),
    balance: Money,
    locked: Money,
    available: Money.describe("balance − locked; negative when short"),
    short: Money.nullable().describe("The part of its locks the balance does not cover"),
    movementCount: z.number().int(),
  })
  .meta({ id: "CashAccount" });

const Goal = z
  .object({
    id: z.number().int(),
    name: z.string(),
    createdAt: z.iso.datetime(),
    target: Money.nullable(),
    locked: Money,
    progress: Decimal.nullable().describe("locked / target, at most 1; null without a target"),
    reached: z.boolean(),
    flagged: z.boolean().describe("One of its locks is on a short account"),
    locks: z.array(z.object({ accountId: z.number().int(), amount: Money })),
  })
  .meta({ id: "Goal" });

const Cash = z
  .object({
    today: CalendarDate,
    accounts: z.array(CashAccount).describe("In creation order"),
    goals: z.array(Goal).describe("In creation order"),
    cash: Money,
    locked: Money,
    available: Money,
    portfolios: Money.describe("Value of the Total, rounded to cents"),
    netWorth: Money.describe("portfolios + cash"),
  })
  .meta({ id: "Cash" });

const CashMovementView = z
  .object({
    id: z.number().int(),
    type: z.enum(["correction", "transfer"]),
    date: CalendarDate,
    amount: Money.describe("Correction: the signed difference. Transfer: > 0"),
    accountId: z.number().int().describe("The account of a correction, the source of a transfer"),
    toAccountId: z.number().int().nullable(),
    note: z.string().nullable(),
    effect: Money.describe("Its effect on the account listed"),
    balanceAfter: Money.describe("The account's balance after it (date, then id order)"),
  })
  .meta({ id: "CashMovement" });

const CorrectionResult = z
  .object({
    id: z.number().int().nullable().describe("Null when the difference is 0: nothing is recorded"),
    delta: Money,
  })
  .meta({ id: "CorrectionResult" });

const AccountInput = z
  .object({
    name: Name,
    balance: MoneyInput.optional().describe("Opening balance, recorded as a first correction"),
    date: CalendarDate.optional().describe("Date of the opening balance; today when missing"),
  })
  .meta({ id: "CashAccountBody" });

const CorrectionInput = z
  .object({
    accountId: z.number().int().positive(),
    date: CalendarDate,
    balance: MoneyInput.describe("The balance at the end of that date"),
    note: Note,
  })
  .meta({ id: "CorrectionBody" });

const CorrectionEdit = CorrectionInput.omit({ accountId: true }).meta({
  id: "CorrectionEditBody",
});

const TransferInput = z
  .object({
    fromId: z.number().int().positive(),
    toId: z.number().int().positive(),
    date: CalendarDate,
    amount: PositiveMoney,
    note: Note,
  })
  .meta({ id: "TransferBody" });

const GoalInput = z
  .object({ name: Name, target: PositiveMoney.nullable().optional() })
  .meta({ id: "GoalBody" });

const LocksInput = z
  .object({
    locks: z
      .array(z.object({ accountId: z.number().int().positive(), amount: NonNegativeMoney }))
      .max(1000)
      .describe("The goal's lock on each account; accounts not listed have none"),
  })
  .meta({ id: "GoalLocksBody" });

const SeriesQuery = z.object({
  accountId: Id.optional().describe("One account; all of them when missing"),
  horizon: z.enum(["1m", "ytd", "1y", "max", "custom"]),
  from: CalendarDate.optional().describe("custom: the first point is the balance of this day"),
  to: CalendarDate.optional().describe("custom"),
});

const CashSeries = z
  .object({
    points: z
      .array(z.object({ date: CalendarDate, balance: Money }))
      .describe("One per calendar day; empty before the first movement"),
  })
  .meta({ id: "CashSeries" });

const NetWorthSeries = z
  .object({
    points: z
      .array(
        z.object({
          date: CalendarDate,
          investments: Money.describe("Value of every portfolio at the close of the day"),
          cash: Money,
          total: Money,
        }),
      )
      .describe("One per calendar day; empty before the first movement of either kind"),
  })
  .meta({ id: "NetWorthSeries" });

const Params = z.object({ id: Id });

type MovementRow = {
  id: number;
  type: "correction" | "transfer";
  date: string;
  amount: string;
  account_id: number;
  to_account_id: number | null;
  note: string | null;
};

const toDomain = (r: MovementRow): CashMovement => ({
  id: r.id,
  type: r.type,
  date: r.date,
  amount: r.amount,
  account: r.account_id,
  to: r.to_account_id,
});

const noteOf = (note: string | null | undefined) => (note ? note : null);

export function cashRoutes(deps: {
  db: Db;
  now?: () => Date;
  /** The valuation series of the Total, for the net worth; shared with the charts. */
  series?: SeriesCache;
}): FastifyPluginAsyncZod {
  const seriesFor = deps.series ?? seriesCache(deps.db, deps.now);
  const now = deps.now ?? (() => new Date());
  const today = () => romeDate(now());

  /** Every cash row of the owner, in creation order. A few hundred rows at most. */
  const load = async (db: Db, ownerId: number) => {
    const o = owned(db, ownerId);
    const [accounts, goals, locks, movements] = await Promise.all([
      o
        .cashAccounts()
        .select(["cash_accounts.id", "cash_accounts.name", "cash_accounts.created_at"])
        .orderBy("cash_accounts.id")
        .execute(),
      o
        .goals()
        .select(["goals.id", "goals.name", "goals.target", "goals.created_at"])
        .orderBy("goals.id")
        .execute(),
      o
        .cashLocks()
        .select(["cash_locks.goal_id", "cash_locks.account_id", "cash_locks.amount"])
        .orderBy("cash_locks.account_id")
        .execute(),
      o
        .cashMovements()
        .select([
          "cash_movements.id",
          "cash_movements.type",
          "cash_movements.date",
          "cash_movements.amount",
          "cash_movements.account_id",
          "cash_movements.to_account_id",
          "cash_movements.note",
        ])
        .orderBy("cash_movements.date")
        .orderBy("cash_movements.id")
        .execute(),
    ]);
    const domainLocks: CashLock[] = locks.map((l) => ({
      goal: l.goal_id,
      account: l.account_id,
      amount: l.amount,
    }));
    return {
      accounts,
      goals,
      locks: domainLocks,
      rows: movements,
      movements: movements.map(toDomain),
    };
  };

  const cashOf = async (ownerId: number) => {
    const day = today();
    const data = await load(deps.db, ownerId);
    const summary = cashSummary({
      accounts: data.accounts.map((a) => a.id),
      goals: data.goals.map((g) => ({ id: g.id, target: g.target })),
      locks: data.locks,
      movements: data.movements,
      today: day,
    });
    const portfolios = round((await overview(deps.db, ownerId, null)).value, 2);
    const counts = new Map<number, number>();
    for (const m of data.movements) {
      counts.set(m.account, (counts.get(m.account) ?? 0) + 1);
      if (m.to !== null) counts.set(m.to, (counts.get(m.to) ?? 0) + 1);
    }
    return {
      today: day,
      accounts: data.accounts.map((a, i) => {
        const s = summary.accounts[i];
        if (!s) throw new Error("account summary missing");
        return {
          id: a.id,
          name: a.name,
          createdAt: a.created_at,
          balance: s.balance,
          locked: s.locked,
          available: s.available,
          short: s.short,
          movementCount: counts.get(a.id) ?? 0,
        };
      }),
      goals: data.goals.map((g, i) => {
        const s = summary.goals[i];
        if (!s) throw new Error("goal summary missing");
        return {
          id: g.id,
          name: g.name,
          createdAt: g.created_at,
          target: g.target,
          locked: s.locked,
          progress: s.progress === null ? null : round(s.progress, 6),
          reached: s.reached,
          flagged: s.flagged,
          locks: data.locks
            .filter((l) => l.goal === g.id)
            .map((l) => ({ accountId: l.account, amount: l.amount })),
        };
      }),
      cash: summary.cash,
      locked: summary.locked,
      available: summary.available,
      portfolios,
      netWorth: netWorth(portfolios, summary.cash),
    };
  };

  /** The movements of one account, oldest first (date, then id), with the balance after each. */
  const movementViews = async (ownerId: number, account: number) => {
    const { rows } = await load(deps.db, ownerId);
    const out: z.infer<typeof CashMovementView>[] = [];
    let balance = dec("0");
    for (const r of rows) {
      const effect = cashEffect(toDomain(r), account);
      if (r.account_id !== account && r.to_account_id !== account) continue;
      balance = balance.plus(effect);
      out.push({
        id: r.id,
        type: r.type,
        date: r.date,
        amount: r.amount,
        accountId: r.account_id,
        toAccountId: r.to_account_id,
        note: r.note,
        effect: toDecimalString(effect),
        balanceAfter: toDecimalString(balance),
      });
    }
    return out;
  };

  const accountView = async (ownerId: number, id: number) => {
    const account = (await cashOf(ownerId)).accounts.find((a) => a.id === id);
    if (!account) throw new Error("account not found after saving");
    return account;
  };

  const goalView = async (ownerId: number, id: number) => {
    const goal = (await cashOf(ownerId)).goals.find((g) => g.id === id);
    if (!goal) throw new Error("goal not found after saving");
    return goal;
  };

  const viewOf = async (ownerId: number, id: number, account: number) => {
    const view = (await movementViews(ownerId, account)).find((m) => m.id === id);
    if (!view) throw new Error("movement not found after saving");
    return view;
  };

  const ownsAccount = async (db: Db, ownerId: number, id: number) =>
    (await owned(db, ownerId)
      .cashAccounts()
      .select("cash_accounts.id")
      .where("cash_accounts.id", "=", id)
      .executeTakeFirst()) !== undefined;

  const accountNameTaken = async (ownerId: number, name: string, exceptId?: number) => {
    let q = owned(deps.db, ownerId)
      .cashAccounts()
      .select("cash_accounts.id")
      .where("cash_accounts.name", "=", name);
    if (exceptId !== undefined) q = q.where("cash_accounts.id", "<>", exceptId);
    return (await q.executeTakeFirst()) !== undefined;
  };

  const goalNameTaken = async (ownerId: number, name: string, exceptId?: number) => {
    let q = owned(deps.db, ownerId).goals().select("goals.id").where("goals.name", "=", name);
    if (exceptId !== undefined) q = q.where("goals.id", "<>", exceptId);
    return (await q.executeTakeFirst()) !== undefined;
  };

  const movementOf = (db: Db, ownerId: number, id: number) =>
    owned(db, ownerId)
      .cashMovements()
      .select([
        "cash_movements.id",
        "cash_movements.type",
        "cash_movements.account_id",
        "cash_movements.to_account_id",
      ])
      .where("cash_movements.id", "=", id)
      .executeTakeFirst();

  /** Records (or, when editing, changes or removes) a correction to `balance` at `date`. */
  const saveCorrection = (
    ownerId: number,
    input: { accountId: number; date: string; balance: string; note: string | null },
    editing?: number,
  ) =>
    deps.db.transaction().execute(async (trx) => {
      // Checked again here: the account or the correction may have gone meanwhile.
      if (!(await ownsAccount(trx, ownerId, input.accountId))) return null;
      if (editing !== undefined) {
        const row = await movementOf(trx, ownerId, editing);
        if (row?.type !== "correction" || row.account_id !== input.accountId) return null;
      }
      const { movements } = await load(trx, ownerId);
      const delta = correctionDelta(movements, input.accountId, input.date, input.balance, editing);
      const stamp = new Date().toISOString();
      if (dec(delta).isZero()) {
        if (editing !== undefined) {
          await trx
            .deleteFrom("cash_movements")
            .where("id", "=", editing)
            .where("owner_id", "=", ownerId)
            .execute();
        }
        return { id: null, delta };
      }
      if (editing !== undefined) {
        await trx
          .updateTable("cash_movements")
          .set({ date: input.date, amount: delta, note: input.note, updated_at: stamp })
          .where("id", "=", editing)
          .where("owner_id", "=", ownerId)
          .execute();
        return { id: editing, delta };
      }
      const { id } = await trx
        .insertInto("cash_movements")
        .values({
          owner_id: ownerId,
          type: "correction",
          date: input.date,
          amount: delta,
          account_id: input.accountId,
          to_account_id: null,
          note: input.note,
          created_at: stamp,
          updated_at: stamp,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id, delta };
    });

  return async (app) => {
    app.get(
      "/cash",
      {
        schema: {
          operationId: "getCash",
          summary: "Cash accounts, goals, totals and net worth",
          tags: ["cash"],
          response: { 200: Cash, 401: ApiError },
        },
      },
      async (request) => cashOf(request.auth.id),
    );

    app.get(
      "/cash/series",
      {
        schema: {
          operationId: "getCashSeries",
          summary: "Cash day by day, of every account or of one",
          tags: ["cash"],
          querystring: SeriesQuery,
          response: { 200: CashSeries, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const ownerId = request.auth.id;
        if (q.horizon === "custom" && (!q.from || !q.to || q.from >= q.to)) {
          return reply.code(400).send({ error: "invalid_range" });
        }
        const account = q.accountId ?? null;
        if (account !== null && !(await ownsAccount(deps.db, ownerId, account))) {
          return reply.code(404).send({ error: "cash_account_not_found" });
        }
        const day = today();
        const [from, to] =
          q.horizon === "custom"
            ? [q.from ?? null, q.to && q.to < day ? q.to : day]
            : [horizonStart(q.horizon as HorizonKind, day, day), day];
        const { movements } = await load(deps.db, ownerId);
        return { points: cashSeries(movements, account, to, from) };
      },
    );

    app.get(
      "/net-worth/series",
      {
        schema: {
          operationId: "getNetWorthSeries",
          summary: "Net worth day by day: investments and cash",
          tags: ["cash"],
          querystring: SeriesQuery.omit({ accountId: true }),
          response: { 200: NetWorthSeries, 400: ApiError, 401: ApiError },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const ownerId = request.auth.id;
        if (q.horizon === "custom" && (!q.from || !q.to || q.from >= q.to)) {
          return reply.code(400).send({ error: "invalid_range" });
        }
        const day = today();
        const [from, to] =
          q.horizon === "custom"
            ? [q.from ?? null, q.to && q.to < day ? q.to : day]
            : [horizonStart(q.horizon as HorizonKind, day, day), day];
        const [{ movements }, series] = await Promise.all([
          load(deps.db, ownerId),
          seriesFor(ownerId, null),
        ]);
        const points = netWorthSeries(series.days, movements, to, from);
        // Only drawn: display precision keeps the answer small.
        return {
          points: points.map((p) => ({
            date: p.date,
            investments: round(p.investments, 2),
            cash: round(p.cash, 2),
            total: round(p.total, 2),
          })),
        };
      },
    );

    app.post(
      "/cash/accounts",
      {
        schema: {
          operationId: "createCashAccount",
          tags: ["cash"],
          body: AccountInput,
          response: { 201: CashAccount, 400: ApiError, 401: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { name, balance } = request.body;
        const date = request.body.date ?? today();
        if (date > today()) return reply.code(400).send({ error: "date_in_future" });
        if (await accountNameTaken(ownerId, name)) {
          return reply.code(409).send({ error: "cash_account_name_taken", details: { name } });
        }
        const stamp = new Date().toISOString();
        const id = await deps.db.transaction().execute(async (trx) => {
          const row = await trx
            .insertInto("cash_accounts")
            .values({ owner_id: ownerId, name, created_at: stamp })
            .returning("id")
            .executeTakeFirstOrThrow();
          // The opening balance is a first correction from 0; nothing when it is 0.
          if (balance !== undefined && !dec(balance).isZero()) {
            await trx
              .insertInto("cash_movements")
              .values({
                owner_id: ownerId,
                type: "correction",
                date,
                amount: toDecimalString(dec(balance)),
                account_id: row.id,
                to_account_id: null,
                note: null,
                created_at: stamp,
                updated_at: stamp,
              })
              .execute();
          }
          return row.id;
        });
        const made = await accountView(ownerId, id);
        return reply.code(201).send(made);
      },
    );

    app.patch(
      "/cash/accounts/:id",
      {
        schema: {
          operationId: "renameCashAccount",
          tags: ["cash"],
          params: Params,
          body: z.object({ name: Name }).meta({ id: "CashAccountRenameBody" }),
          response: { 200: CashAccount, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const { name } = request.body;
        if (!(await ownsAccount(deps.db, ownerId, id))) {
          return reply.code(404).send({ error: "cash_account_not_found" });
        }
        if (await accountNameTaken(ownerId, name, id)) {
          return reply.code(409).send({ error: "cash_account_name_taken", details: { name } });
        }
        await deps.db
          .updateTable("cash_accounts")
          .set({ name })
          .where("id", "=", id)
          .where("owner_id", "=", ownerId)
          .execute();
        return accountView(ownerId, id);
      },
    );

    app.delete(
      "/cash/accounts/:id",
      {
        schema: {
          operationId: "deleteCashAccount",
          summary:
            "Deletes an account with its corrections and locks; each of its transfers becomes a correction on the other account",
          tags: ["cash"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const done = await deps.db.transaction().execute(async (trx) => {
          if (!(await ownsAccount(trx, ownerId, id))) return false;
          const { movements } = await load(trx, ownerId);
          const { removed, corrections } = deleteAccount(movements, id);
          const stamp = new Date().toISOString();
          if (removed.length > 0) {
            await trx
              .deleteFrom("cash_movements")
              .where("id", "in", removed)
              .where("owner_id", "=", ownerId)
              .execute();
          }
          for (const c of corrections) {
            await trx
              .updateTable("cash_movements")
              .set({
                type: "correction",
                account_id: c.account,
                to_account_id: null,
                amount: c.amount,
                updated_at: stamp,
              })
              .where("id", "=", c.id)
              .where("owner_id", "=", ownerId)
              .execute();
          }
          // Its locks go with it (on delete cascade).
          await trx
            .deleteFrom("cash_accounts")
            .where("id", "=", id)
            .where("owner_id", "=", ownerId)
            .execute();
          return true;
        });
        if (!done) return reply.code(404).send({ error: "cash_account_not_found" });
        return reply.code(204).send(null);
      },
    );

    app.get(
      "/cash/accounts/:id/movements",
      {
        schema: {
          operationId: "listCashMovements",
          summary: "The movements of one account, newest first, with the balance after each",
          tags: ["cash"],
          params: Params,
          response: { 200: z.array(CashMovementView), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        if (!(await ownsAccount(deps.db, ownerId, id))) {
          return reply.code(404).send({ error: "cash_account_not_found" });
        }
        return (await movementViews(ownerId, id)).reverse();
      },
    );

    app.post(
      "/cash/corrections",
      {
        schema: {
          operationId: "createCorrection",
          summary:
            "Sets an account's balance at a date: records the difference from the balance it had",
          tags: ["cash"],
          body: CorrectionInput,
          response: {
            200: CorrectionResult,
            201: CorrectionResult,
            400: ApiError,
            401: ApiError,
            404: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const b = request.body;
        if (b.date > today()) return reply.code(400).send({ error: "date_in_future" });
        if (!(await ownsAccount(deps.db, ownerId, b.accountId))) {
          return reply.code(404).send({ error: "cash_account_not_found" });
        }
        const result = await saveCorrection(ownerId, { ...b, note: noteOf(b.note) });
        if (!result) return reply.code(404).send({ error: "cash_account_not_found" });
        return reply.code(result.id === null ? 200 : 201).send(result);
      },
    );

    app.patch(
      "/cash/corrections/:id",
      {
        schema: {
          operationId: "editCorrection",
          summary:
            "Changes a correction's date, balance or note; a difference of 0 removes it (id null)",
          tags: ["cash"],
          params: Params,
          body: CorrectionEdit,
          response: { 200: CorrectionResult, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const b = request.body;
        if (b.date > today()) return reply.code(400).send({ error: "date_in_future" });
        const row = await movementOf(deps.db, ownerId, id);
        if (row?.type !== "correction") {
          return reply.code(404).send({ error: "cash_movement_not_found" });
        }
        const result = await saveCorrection(
          ownerId,
          { accountId: row.account_id, date: b.date, balance: b.balance, note: noteOf(b.note) },
          id,
        );
        if (!result) return reply.code(404).send({ error: "cash_movement_not_found" });
        return result;
      },
    );

    const checkTransfer = async (ownerId: number, b: z.infer<typeof TransferInput>) => {
      if (b.date > today()) return { error: "date_in_future", code: 400 } as const;
      if (b.fromId === b.toId) return { error: "same_account", code: 400 } as const;
      for (const account of [b.fromId, b.toId]) {
        if (!(await ownsAccount(deps.db, ownerId, account))) {
          return { error: "cash_account_not_found", code: 404 } as const;
        }
      }
      return null;
    };

    const transferValues = (b: z.infer<typeof TransferInput>) => ({
      date: b.date,
      amount: toDecimalString(dec(b.amount)),
      account_id: b.fromId,
      to_account_id: b.toId,
      note: noteOf(b.note),
    });

    app.post(
      "/cash/transfers",
      {
        schema: {
          operationId: "createTransfer",
          tags: ["cash"],
          body: TransferInput,
          response: { 201: CashMovementView, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const b = request.body;
        const wrong = await checkTransfer(ownerId, b);
        if (wrong) return reply.code(wrong.code).send({ error: wrong.error });
        const stamp = new Date().toISOString();
        const { id } = await deps.db
          .insertInto("cash_movements")
          .values({
            owner_id: ownerId,
            type: "transfer",
            ...transferValues(b),
            created_at: stamp,
            updated_at: stamp,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        return reply.code(201).send(await viewOf(ownerId, id, b.fromId));
      },
    );

    app.patch(
      "/cash/transfers/:id",
      {
        schema: {
          operationId: "editTransfer",
          tags: ["cash"],
          params: Params,
          body: TransferInput,
          response: { 200: CashMovementView, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const b = request.body;
        const row = await movementOf(deps.db, ownerId, id);
        if (row?.type !== "transfer") {
          return reply.code(404).send({ error: "cash_movement_not_found" });
        }
        const wrong = await checkTransfer(ownerId, b);
        if (wrong) return reply.code(wrong.code).send({ error: wrong.error });
        const saved = await deps.db.transaction().execute(async (trx) => {
          // Checked again here: the transfer or one of the accounts may have gone meanwhile.
          if ((await movementOf(trx, ownerId, id))?.type !== "transfer") return false;
          for (const account of [b.fromId, b.toId]) {
            if (!(await ownsAccount(trx, ownerId, account))) return false;
          }
          await trx
            .updateTable("cash_movements")
            .set({ ...transferValues(b), updated_at: new Date().toISOString() })
            .where("id", "=", id)
            .where("owner_id", "=", ownerId)
            .execute();
          return true;
        });
        if (!saved) return reply.code(404).send({ error: "cash_movement_not_found" });
        return viewOf(ownerId, id, b.fromId);
      },
    );

    app.delete(
      "/cash/movements/:id",
      {
        schema: {
          operationId: "deleteCashMovement",
          tags: ["cash"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const row = await deps.db
          .deleteFrom("cash_movements")
          .where("id", "=", request.params.id)
          .where("owner_id", "=", ownerId)
          .returning("id")
          .executeTakeFirst();
        if (!row) return reply.code(404).send({ error: "cash_movement_not_found" });
        return reply.code(204).send(null);
      },
    );

    app.post(
      "/cash/goals",
      {
        schema: {
          operationId: "createGoal",
          tags: ["cash"],
          body: GoalInput,
          response: { 201: Goal, 401: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { name } = request.body;
        if (await goalNameTaken(ownerId, name)) {
          return reply.code(409).send({ error: "goal_name_taken", details: { name } });
        }
        const target = request.body.target ?? null;
        const { id } = await deps.db
          .insertInto("goals")
          .values({
            owner_id: ownerId,
            name,
            target: target === null ? null : toDecimalString(dec(target)),
            created_at: new Date().toISOString(),
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        return reply.code(201).send(await goalView(ownerId, id));
      },
    );

    app.patch(
      "/cash/goals/:id",
      {
        schema: {
          operationId: "editGoal",
          summary: "Renames a goal and sets its target (null: none)",
          tags: ["cash"],
          params: Params,
          body: GoalInput,
          response: { 200: Goal, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const { name } = request.body;
        const exists = await owned(deps.db, ownerId)
          .goals()
          .select("goals.id")
          .where("goals.id", "=", id)
          .executeTakeFirst();
        if (!exists) return reply.code(404).send({ error: "goal_not_found" });
        if (await goalNameTaken(ownerId, name, id)) {
          return reply.code(409).send({ error: "goal_name_taken", details: { name } });
        }
        const target = request.body.target ?? null;
        await deps.db
          .updateTable("goals")
          .set({ name, target: target === null ? null : toDecimalString(dec(target)) })
          .where("id", "=", id)
          .where("owner_id", "=", ownerId)
          .execute();
        return goalView(ownerId, id);
      },
    );

    app.delete(
      "/cash/goals/:id",
      {
        schema: {
          operationId: "deleteGoal",
          summary: "Deletes a goal and its locks",
          tags: ["cash"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const row = await deps.db
          .deleteFrom("goals")
          .where("id", "=", request.params.id)
          .where("owner_id", "=", request.auth.id)
          .returning("id")
          .executeTakeFirst();
        if (!row) return reply.code(404).send({ error: "goal_not_found" });
        return reply.code(204).send(null);
      },
    );

    app.put(
      "/cash/goals/:id/locks",
      {
        schema: {
          operationId: "setGoalLocks",
          summary:
            "Sets what a goal locks on each account. Raising a lock needs that much available on the account; lowering is always allowed",
          tags: ["cash"],
          params: Params,
          body: LocksInput,
          response: { 200: Goal, 400: ApiError, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const goalId = request.params.id;
        const wanted = request.body.locks;
        if (new Set(wanted.map((l) => l.accountId)).size !== wanted.length) {
          return reply.code(400).send({ error: "duplicate_account" });
        }
        const failure = await deps.db.transaction().execute(async (trx) => {
          const data = await load(trx, ownerId);
          if (!data.goals.some((g) => g.id === goalId)) {
            return { code: 404, body: { error: "goal_not_found" } } as const;
          }
          const accounts = new Set(data.accounts.map((a) => a.id));
          if (!wanted.every((l) => accounts.has(l.accountId))) {
            return { code: 404, body: { error: "cash_account_not_found" } } as const;
          }
          const day = today();
          const changes: { account: number; amount: string }[] = [];
          for (const account of accounts) {
            const current = data.locks.find((l) => l.goal === goalId && l.account === account);
            const amount = wanted.find((l) => l.accountId === account)?.amount ?? "0";
            if (dec(amount).equals(dec(current?.amount ?? "0"))) continue;
            const check = checkLock({
              amount,
              current: current?.amount ?? "0",
              balance: balanceAt(data.movements, account, day),
              locked: sum(data.locks.filter((l) => l.account === account).map((l) => l.amount)),
            });
            if (!check.ok) {
              return {
                code: 409,
                body: {
                  error: "lock_exceeds_available",
                  details: { accountId: account, max: check.max },
                },
              } as const;
            }
            changes.push({ account, amount });
          }
          // Each account is checked on its own: this goal's lock is the only one that changes there.
          for (const { account, amount } of changes) {
            await trx
              .deleteFrom("cash_locks")
              .where("goal_id", "=", goalId)
              .where("account_id", "=", account)
              .where("owner_id", "=", ownerId)
              .execute();
            if (!dec(amount).isZero()) {
              await trx
                .insertInto("cash_locks")
                .values({
                  owner_id: ownerId,
                  goal_id: goalId,
                  account_id: account,
                  amount: toDecimalString(dec(amount)),
                })
                .execute();
            }
          }
          return null;
        });
        if (failure) return reply.code(failure.code).send(failure.body);
        return goalView(ownerId, goalId);
      },
    );
  };
}
