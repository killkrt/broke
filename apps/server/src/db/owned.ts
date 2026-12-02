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
