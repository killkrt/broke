import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { api, type Schemas, unwrap } from "./api/client.ts";
import { type StatsHorizon, useInvalidateAll } from "./queries.ts";

/** Cash accounts and goals (concept "Cash accounts and goals"). Every key starts with "cash". */

export type Cash = Schemas["Cash"];
export type CashAccount = Schemas["CashAccount"];
export type Goal = Schemas["Goal"];
export type CashMovement = Schemas["CashMovement"];
export type CorrectionResult = Schemas["CorrectionResult"];

export const cashQuery = queryOptions({
  queryKey: ["cash"] as const,
  queryFn: (): Promise<Cash> => unwrap(api.GET("/api/cash")),
});

export const cashSeriesQuery = (accountId: number | null, horizon: StatsHorizon) => {
  const query = {
    ...(accountId === null ? {} : { accountId }),
    horizon: horizon.kind,
    ...(horizon.kind === "custom" ? { from: horizon.from, to: horizon.to } : {}),
  };
  return queryOptions({
    queryKey: ["cash", "series", accountId ?? "total", horizon] as const,
    queryFn: () => unwrap(api.GET("/api/cash/series", { params: { query } })),
  });
};

/** Net worth day by day; its key is a cash one, so it follows the same rules on the device. */
export const netWorthSeriesQuery = (horizon: StatsHorizon) => {
  const query = {
    horizon: horizon.kind,
    ...(horizon.kind === "custom" ? { from: horizon.from, to: horizon.to } : {}),
  };
  return queryOptions({
    queryKey: ["cash", "net-worth", "total", horizon] as const,
    queryFn: () => unwrap(api.GET("/api/net-worth/series", { params: { query } })),
  });
};

export const cashMovementsQuery = (accountId: number) =>
  queryOptions({
    queryKey: ["cash", "movements", accountId] as const,
    queryFn: (): Promise<CashMovement[]> =>
      unwrap(api.GET("/api/cash/accounts/{id}/movements", { params: { path: { id: accountId } } })),
  });

export function useCash() {
  return useQuery(cashQuery);
}

export function useCashSeries(accountId: number | null, horizon: StatsHorizon, enabled = true) {
  return useQuery({
    ...cashSeriesQuery(accountId, horizon),
    enabled,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === (accountId ?? "total") ? previous : undefined,
  });
}

export function useNetWorthSeries(horizon: StatsHorizon) {
  return useQuery({ ...netWorthSeriesQuery(horizon), placeholderData: (previous) => previous });
}

export function useCashMovements(accountId: number | null, enabled = true) {
  return useQuery({
    ...cashMovementsQuery(accountId ?? 0),
    enabled: accountId !== null && enabled,
  });
}

export function useCreateCashAccount() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (body: Schemas["CashAccountBody"]) =>
      unwrap(api.POST("/api/cash/accounts", { body })),
    onSuccess: invalidate,
  });
}

export function useRenameCashAccount() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number; name: string }) =>
      unwrap(
        api.PATCH("/api/cash/accounts/{id}", {
          params: { path: { id: v.id } },
          body: { name: v.name },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteCashAccount() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE("/api/cash/accounts/{id}", { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

/** A new correction, or a change to one (`id`). */
export function useSaveCorrection() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: {
      id: number | null;
      body: Schemas["CorrectionBody"];
    }): Promise<CorrectionResult> =>
      v.id === null
        ? unwrap(api.POST("/api/cash/corrections", { body: v.body }))
        : unwrap(
            api.PATCH("/api/cash/corrections/{id}", {
              params: { path: { id: v.id } },
              body: { date: v.body.date, balance: v.body.balance, note: v.body.note ?? null },
            }),
          ),
    onSuccess: invalidate,
  });
}

/** A new transfer, or a change to one (`id`). */
export function useSaveTransfer() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number | null; body: Schemas["TransferBody"] }) =>
      v.id === null
        ? unwrap(api.POST("/api/cash/transfers", { body: v.body }))
        : unwrap(
            api.PATCH("/api/cash/transfers/{id}", {
              params: { path: { id: v.id } },
              body: v.body,
            }),
          ),
    onSuccess: invalidate,
  });
}

export function useDeleteCashMovement() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE("/api/cash/movements/{id}", { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

export function useSaveGoal() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number | null; body: Schemas["GoalBody"] }) =>
      v.id === null
        ? unwrap(api.POST("/api/cash/goals", { body: v.body }))
        : unwrap(
            api.PATCH("/api/cash/goals/{id}", { params: { path: { id: v.id } }, body: v.body }),
          ),
    onSuccess: invalidate,
  });
}

export function useSetGoalLocks() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number; locks: { accountId: number; amount: string }[] }) =>
      unwrap(
        api.PUT("/api/cash/goals/{id}/locks", {
          params: { path: { id: v.id } },
          body: { locks: v.locks },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteGoal() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE("/api/cash/goals/{id}", { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}
