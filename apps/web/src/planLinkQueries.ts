import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api/client.ts";
import type { PlanDates } from "./export.ts";
import {
  type ActivePlans,
  byPlan,
  type LinkOutcome,
  type LinkResult,
  linkOutcome,
} from "./planLink.ts";
import { planQuery, plansQuery } from "./planQueries.ts";
import { type Movement, useInvalidateAll } from "./queries.ts";

/*
 * What linking movements needs of the plans. Keys shared with the plan pages: ["plans",
 * portfolioId] (GET /portfolios/:id/plans) and ["plan", planId] (GET /plans/:id).
 */

/**
 * The plans of these portfolios: the active one of each that has one, and when each plan (closed
 * ones too) was created, which names it in the CSV export.
 */
export function usePlansOf(portfolioIds: readonly number[]): {
  active: ActivePlans;
  created: PlanDates;
} {
  const answers = useQueries({
    queries: portfolioIds.map((id) => ({ ...plansQuery(id), staleTime: 30_000 })),
  });
  const active = new Map<number, number>();
  const created = new Map<number, string>();
  for (const a of answers) {
    for (const p of a.data ?? []) {
      created.set(p.id, p.createdOn);
      if (p.state === "active") active.set(p.portfolioId, p.id);
    }
  }
  return { active, created };
}

/** The active plan of a portfolio and the assets of its securities (retired ones included). */
export function useActivePlan(portfolioId: number | null): {
  planId: number | null;
  assets: ReadonlySet<number> | null;
} {
  const plans = useQuery({
    ...plansQuery(portfolioId ?? 0),
    enabled: portfolioId !== null,
    staleTime: 30_000,
  });
  const planId = plans.data?.find((p) => p.state === "active")?.id ?? null;
  const plan = useQuery({
    ...planQuery(planId ?? 0),
    enabled: planId !== null,
    staleTime: 30_000,
  });
  const assets = plan.data ? new Set(plan.data.securities.map((s) => s.assetId)) : null;
  return { planId, assets };
}

function link(planId: number, movementIds: number[], linked: boolean): Promise<LinkResult> {
  return unwrap(
    api.POST("/api/plans/{id}/links", {
      params: { path: { id: planId } },
      body: { movementIds, linked },
    }),
  );
}

/** Links or unlinks one movement to a plan (the movement form). */
export function useLinkMovement() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { planId: number; movementId: number; linked: boolean }) =>
      link(v.planId, [v.movementId], v.linked),
    onSettled: invalidate,
  });
}

/**
 * Links or unlinks the selected movements, each to the active plan of its portfolio. One request
 * per plan: a refusal of one (units going negative) stops there, after what was already done.
 */
export function useLinkMovements(plans: ActivePlans) {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (v: {
      movements: readonly Pick<Movement, "id" | "portfolioId">[];
      linked: boolean;
    }): Promise<LinkOutcome> => {
      const { groups, noPlan } = byPlan(v.movements, plans);
      const results: LinkResult[] = [];
      for (const [planId, ids] of groups) results.push(await link(planId, ids, v.linked));
      return linkOutcome(v.linked, results, noPlan);
    },
    // Movements, plans and their figures all change (keys "movements", "plans", "plan").
    onSettled: invalidate,
  });
}
