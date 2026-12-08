import type { Db } from "./database.ts";

/**
 * Owner scoping (guardrail 6) lives here. Every query on user data starts from one of these
 * builders, which already restrict rows to the signed-in owner; routes never filter by owner
 * themselves and never take the owner from the request.
 */
export function owned(db: Db, ownerId: number) {
  return {
    ownerId,
    portfolios: () => db.selectFrom("portfolios").where("portfolios.owner_id", "=", ownerId),

    /** Movements of the owner's portfolios. */
    movements: () =>
      db
        .selectFrom("movements")
        .innerJoin("portfolios", "portfolios.id", "movements.portfolio_id")
        .where("portfolios.owner_id", "=", ownerId),

    /** Shared reference assets plus the ones this owner created by hand, those only compared with left out. */
    assets: () =>
      db
        .selectFrom("assets")
        .where("assets.compare_only", "=", 0)
        .where((eb) =>
          eb.or([eb("assets.owner_id", "is", null), eb("assets.owner_id", "=", ownerId)]),
        ),

    /** The classes this owner chose by hand (domain.md, Allocation, Class). */
    classChoices: () =>
      db.selectFrom("asset_class_choices").where("asset_class_choices.owner_id", "=", ownerId),

    /** Cash accounts, goals, cash movements and locks all carry their owner (migration 0010). */
    cashAccounts: () =>
      db.selectFrom("cash_accounts").where("cash_accounts.owner_id", "=", ownerId),
    cashMovements: () =>
      db.selectFrom("cash_movements").where("cash_movements.owner_id", "=", ownerId),
    goals: () => db.selectFrom("goals").where("goals.owner_id", "=", ownerId),
    cashLocks: () => db.selectFrom("cash_locks").where("cash_locks.owner_id", "=", ownerId),

    async ownsPortfolio(id: number): Promise<boolean> {
      const row = await db
        .selectFrom("portfolios")
        .select("id")
        .where("id", "=", id)
        .where("owner_id", "=", ownerId)
        .executeTakeFirst();
      return row !== undefined;
    },

    async canUseAsset(id: number): Promise<boolean> {
      const row = await this.assets()
        .select("assets.id")
        .where("assets.id", "=", id)
        .executeTakeFirst();
      return row !== undefined;
    },

    async ownsMovement(id: number): Promise<boolean> {
      const row = await this.movements()
        .select("movements.id")
        .where("movements.id", "=", id)
        .executeTakeFirst();
      return row !== undefined;
    },
  };
}

export type Owned = ReturnType<typeof owned>;
