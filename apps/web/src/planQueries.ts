import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, type Schemas, unwrap } from "./api/client.ts";

/**
 * Savings plans (concept "Savings plan (PAC)", D36). The keys are shared by the plan's page, its
 * form and the links of movements: `["plans", portfolioId]` is a portfolio's list with the card's
 * figures, `["plan", planId]` one plan with its numbers; `["plan", planId, "months"]` and
 * `["plan", planId, "series"]` are those of month by month and of the charts. Kept on the device
 * like the other answers (offline/keep.ts, D29).
 */

export type PlanSummary = Schemas["PlanSummary"];
export type Plan = Schemas["Plan"];
export type PlanFigures = Schemas["PlanFigures"];
export type PlanSecurityFigures = Schemas["PlanSecurityFigures"];
export type PlanClassFigures = Schemas["PlanClassFigures"];
export type PlanMonth = Schemas["PlanMonth"];
export type PlanSeries = Schemas["PlanSeries"];

export const planKeys = {
  plans: (portfolioId: number) => ["plans", portfolioId] as const,
  plan: (planId: number) => ["plan", planId] as const,
  months: (planId: number) => ["plan", planId, "months"] as const,
  series: (planId: number) => ["plan", planId, "series"] as const,
};

const path = (id: number) => ({ params: { path: { id } } });

export const plansQuery = (portfolioId: number) =>
  queryOptions({
    queryKey: planKeys.plans(portfolioId),
    queryFn: (): Promise<PlanSummary[]> =>
      unwrap(api.GET("/api/portfolios/{id}/plans", path(portfolioId))),
  });

export const planQuery = (planId: number) =>
  queryOptions({
    queryKey: planKeys.plan(planId),
    queryFn: (): Promise<Plan> => unwrap(api.GET("/api/plans/{id}", path(planId))),
  });

export const planMonthsQuery = (planId: number) =>
  queryOptions({
    queryKey: planKeys.months(planId),
    queryFn: (): Promise<PlanMonth[]> => unwrap(api.GET("/api/plans/{id}/months", path(planId))),
  });

export const planSeriesQuery = (planId: number) =>
  queryOptions({
    queryKey: planKeys.series(planId),
    queryFn: (): Promise<PlanSeries> => unwrap(api.GET("/api/plans/{id}/series", path(planId))),
  });

/** The portfolio's plans, the active one first, then the closed ones from the last closed. */
export function usePlans(portfolioId: number | null) {
  return useQuery({ ...plansQuery(portfolioId ?? 0), enabled: portfolioId !== null });
}

export function usePlan(planId: number | null) {
  return useQuery({ ...planQuery(planId ?? 0), enabled: planId !== null });
}

export function usePlanMonths(planId: number) {
  return useQuery(planMonthsQuery(planId));
}

export function usePlanSeries(planId: number) {
  return useQuery(planSeriesQuery(planId));
}

/** The portfolio a plan route belongs to: `/piani/:planId…` and `/portafogli/:id/pian…`. */
export function planRoute(pathname: string): { planId: number } | { portfolioId: number } | null {
  const plan = /^\/piani\/(\d+)(\/|$)/.exec(pathname);
  if (plan) return { planId: Number(plan[1]) };
  const portfolio = /^\/portafogli\/(\d+)\/pian/.exec(pathname);
  return portfolio ? { portfolioId: Number(portfolio[1]) } : null;
}
