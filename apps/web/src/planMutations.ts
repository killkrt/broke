import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Schemas, unwrap } from "./api/client.ts";
import { type Plan, planQuery } from "./planQueries.ts";
import { useInvalidateAll } from "./queries.ts";

/**
 * Writing a savings plan (design.md "Plan form", "Close and delete a plan"), and the read of one
 * plan the form starts from. Query keys shared with the plan page: `["plans", portfolioId]`,
 * `["plan", planId]`, `["plan", planId, "months"]`, `["plan", planId, "series"]`.
 */

export type PlanBody = Schemas["PlanBodyInput"];
export type PlanUpdate = Schemas["PlanUpdate"];
export { type Plan, planQuery, usePlan } from "./planQueries.ts";

/**
 * A plan changes the portfolio's plan card and the plan's own figures; a deleted one also the
 * movements (their links). Everything derived from user data is refetched, as for other writes.
 */
export function useCreatePlan() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { portfolioId: number; body: PlanBody }): Promise<Plan> =>
      unwrap(
        api.POST("/api/portfolios/{id}/plans", {
          params: { path: { id: v.portfolioId } },
          body: v.body,
        }),
      ),
    onSuccess: invalidate,
  });
}

/** With `dryRun`, only what the change would retire and remove: nothing is saved. */
export function useUpdatePlan() {
  const invalidate = useInvalidateAll();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { planId: number; body: PlanBody; dryRun?: boolean }): Promise<PlanUpdate> =>
      unwrap(
        api.PUT("/api/plans/{id}", {
          params: {
            path: { id: v.planId },
            query: v.dryRun ? { dryRun: "true" } : {},
          },
          body: v.body,
        }),
      ),
    onSuccess: (result, v) => {
      if (v.dryRun) return;
      if (result.plan) client.setQueryData(planQuery(v.planId).queryKey, result.plan);
      invalidate();
    },
  });
}

export function useClosePlan() {
  const invalidate = useInvalidateAll();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (planId: number): Promise<Plan> =>
      unwrap(api.POST("/api/plans/{id}/close", { params: { path: { id: planId } } })),
    onSuccess: (plan) => {
      client.setQueryData(planQuery(plan.id).queryKey, plan);
      invalidate();
    },
  });
}

export function useDeletePlan() {
  const invalidate = useInvalidateAll();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (planId: number) =>
      unwrap(api.DELETE("/api/plans/{id}", { params: { path: { id: planId } } })),
    onSuccess: (_, planId) => {
      // Not refetched: it is gone (a refetch would only answer 404).
      client.removeQueries({ queryKey: ["plan", planId] });
      invalidate();
    },
  });
}
