import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Schemas, unwrap } from "./api/client.ts";
import { saveFile } from "./export.ts";
import { useOffline } from "./offline/connection.ts";
import { type ActivePlans, matchesPlanFilter, type PlanFilter } from "./planLink.ts";

export type Portfolio = Schemas["Portfolio"];
export type Asset = Schemas["Asset"];
export type AssetCandidate = Schemas["AssetCandidate"];
export type AssetCreateBody = Schemas["AssetCreateBody"];
export type AssetUpdateBody = Schemas["AssetUpdateBody"];
export type Movement = Schemas["Movement"];
export type MovementBody = Schemas["MovementBody"];
export type Overview = Schemas["Overview"];
export type PositionView = Schemas["PositionView"];
export type Performance = NonNullable<Schemas["Performance"]>;
export type Allocation = Schemas["Allocation"];
export type AssetComposition = Schemas["AssetComposition"];
export type Benchmark = Schemas["Benchmark"];
export type BenchmarkCandidate = Schemas["BenchmarkCandidate"];
export type BenchmarkBody = Schemas["BenchmarkBody"];
export type Calendar = Schemas["Calendar"];
export type CalendarEvent = Schemas["CalendarEvent"];
export type TaxRow = Schemas["TaxRow"];
export type Statistics = NonNullable<Schemas["Statistics"]>;
export type PriceChart = Schemas["PriceChart"];

export const keys = {
  portfolios: ["portfolios"] as const,
  assets: ["assets"] as const,
  assetSearch: (q: string) => ["asset-search", q] as const,
  movements: ["movements"] as const,
  movement: (id: number) => ["movement", id] as const,
  brokers: ["brokers"] as const,
  fx: (currency: string, date: string) => ["fx", currency, date] as const,
  overview: (portfolioId: number | null) => ["overview", portfolioId ?? "total"] as const,
};

/*
 * The answers the installed app keeps on the device (offline/keep.ts) are described apart from the
 * hooks, so it can also ask for the ones of pages not opened.
 */

const ofPortfolio = (portfolioId: number | null) => ({
  params: { query: portfolioId ? { portfolioId } : {} },
});

export const portfoliosQuery = queryOptions({
  queryKey: keys.portfolios,
  queryFn: (): Promise<Portfolio[]> => unwrap(api.GET("/api/portfolios")),
});

export const assetsQuery = queryOptions({
  queryKey: keys.assets,
  queryFn: (): Promise<Asset[]> => unwrap(api.GET("/api/assets")),
});

export const movementsQuery = queryOptions({
  queryKey: keys.movements,
  queryFn: (): Promise<Movement[]> => unwrap(api.GET("/api/movements", { params: { query: {} } })),
});

export const brokersQuery = queryOptions({
  queryKey: keys.brokers,
  queryFn: (): Promise<string[]> => unwrap(api.GET("/api/movements/brokers")),
});

export const overviewQuery = (portfolioId: number | null) =>
  queryOptions({
    queryKey: keys.overview(portfolioId),
    queryFn: (): Promise<Overview> => unwrap(api.GET("/api/overview", ofPortfolio(portfolioId))),
  });

export const performanceQuery = (portfolioId: number | null, horizon: HorizonState) => {
  const query = {
    ...(portfolioId === null ? {} : { portfolioId }),
    horizon: horizon.kind,
    ...(horizon.kind === "custom" ? { from: horizon.from, to: horizon.to } : {}),
  };
  return queryOptions({
    queryKey: ["performance", portfolioId ?? "total", horizon] as const,
    queryFn: () => unwrap(api.GET("/api/performance", { params: { query } })),
  });
};

export const STATS_HORIZONS = ["1m", "ytd", "1y", "max"] as const;

export type StatsHorizon =
  | { readonly kind: (typeof STATS_HORIZONS)[number] }
  | { readonly kind: "custom"; readonly from: string; readonly to: string };

export const statisticsQuery = (portfolioId: number | null, horizon: StatsHorizon) => {
  const query = {
    ...(portfolioId === null ? {} : { portfolioId }),
    horizon: horizon.kind,
    ...(horizon.kind === "custom" ? { from: horizon.from, to: horizon.to } : {}),
  };
  return queryOptions({
    queryKey: ["statistics", portfolioId ?? "total", horizon] as const,
    queryFn: () => unwrap(api.GET("/api/statistics", { params: { query } })),
  });
};

/** Weight and return of every security held, over one of the chart horizons. */
export const positionsMapQuery = (portfolioId: number | null, horizon: (typeof HORIZONS)[number]) =>
  queryOptions({
    queryKey: ["positions-map", portfolioId ?? "total", horizon] as const,
    queryFn: () =>
      unwrap(
        api.GET("/api/positions/map", {
          params: { query: { ...(portfolioId === null ? {} : { portfolioId }), horizon } },
        }),
      ),
  });

/** Price, average cost and trades of a security, in a portfolio or in all (the position page). */
export const positionChartQuery = (
  assetId: number,
  portfolioId: number | null,
  horizon: StatsHorizon,
) => {
  const query = {
    assetId,
    ...(portfolioId === null ? {} : { portfolioId }),
    horizon: horizon.kind,
    ...(horizon.kind === "custom" ? { from: horizon.from, to: horizon.to } : {}),
  };
  return queryOptions({
    queryKey: ["position-chart", portfolioId ?? "total", horizon, assetId] as const,
    queryFn: () => unwrap(api.GET("/api/positions/chart", { params: { query } })),
  });
};

export const allocationQuery = (portfolioId: number | null) =>
  queryOptions({
    queryKey: ["allocation", portfolioId ?? "total"] as const,
    queryFn: (): Promise<Allocation> =>
      unwrap(api.GET("/api/allocation", ofPortfolio(portfolioId))),
  });

export const calendarQuery = (portfolioId: number | null) =>
  queryOptions({
    queryKey: ["calendar", portfolioId ?? "total"] as const,
    queryFn: (): Promise<Calendar> => unwrap(api.GET("/api/calendar", ofPortfolio(portfolioId))),
  });

export const benchmarkQuery = (portfolioId: number | null) =>
  queryOptions({
    queryKey: ["benchmark", portfolioId ?? "total"] as const,
    queryFn: () => unwrap(api.GET("/api/benchmark", ofPortfolio(portfolioId))),
  });

export const taxesQuery = (portfolioId?: number) =>
  queryOptions({
    queryKey: ["taxes", portfolioId ?? "all"] as const,
    queryFn: (): Promise<TaxRow[]> =>
      unwrap(api.GET("/api/taxes", ofPortfolio(portfolioId ?? null))),
  });

export function usePortfolios() {
  return useQuery(portfoliosQuery);
}

/**
 * After any change to user data, everything derived from it is refetched in the background.
 * Not awaited: the caller's onSuccess (closing a dialog, navigating) must not wait for refetches.
 */
export function useInvalidateAll() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  };
}

export function useCreatePortfolio() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (name: string) => unwrap(api.POST("/api/portfolios", { body: { name } })),
    onSuccess: invalidate,
  });
}

export function useRenamePortfolio() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number; name: string }) =>
      unwrap(
        api.PATCH("/api/portfolios/{id}", {
          params: { path: { id: v.id } },
          body: { name: v.name },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeletePortfolio() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE("/api/portfolios/{id}", { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

/**
 * Saves a new order of the portfolios. The list changes at once (a drop must not jump back while
 * the server answers); if the server refuses, the previous order comes back and the list reloads.
 */
const reorderKey = ["reorderPortfolios"] as const;

export function useReorderPortfolios() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: reorderKey,
    // One at a time and in the order made: the server keeps the last order the user chose.
    scope: { id: "portfolio-order" },
    mutationFn: (ids: number[]) => unwrap(api.PUT("/api/portfolios/order", { body: { ids } })),
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: keys.portfolios });
      const previous = client.getQueryData<Portfolio[]>(keys.portfolios);
      if (previous) {
        const byId = new Map(previous.map((p) => [p.id, p]));
        const next = ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
        if (next.length === previous.length) client.setQueryData(keys.portfolios, next);
      }
      return { previous };
    },
    onError: (_error, _ids, context) => {
      if (context?.previous) client.setQueryData(keys.portfolios, context.previous);
    },
    onSettled: () => {
      // A reload while another move waits would bring back an order the user already changed.
      if (client.isMutating({ mutationKey: reorderKey }) > 1) return;
      void client.invalidateQueries({ queryKey: keys.portfolios });
      // The Total lists its portfolios in this order too.
      void client.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export function useAssets() {
  return useQuery(assetsQuery);
}

/** Provider search; hits the network on the server, so callers debounce the query. */
export function useAssetSearch(q: string) {
  return useQuery({
    queryKey: keys.assetSearch(q),
    queryFn: (): Promise<AssetCandidate[]> =>
      unwrap(api.GET("/api/assets/search", { params: { query: { q } } })),
    enabled: q.trim().length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function resolveAsset(isin: string): Promise<AssetCandidate> {
  return unwrap(api.POST("/api/assets/resolve", { body: { isin } }));
}

export function getAsset(id: number): Promise<Asset> {
  return unwrap(api.GET("/api/assets/{id}", { params: { path: { id } } }));
}

export function useCreateAsset() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (body: AssetCreateBody) => unwrap(api.POST("/api/assets", { body })),
    onSuccess: invalidate,
  });
}

export function useUpdateAsset() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number; body: AssetUpdateBody }) =>
      unwrap(api.PATCH("/api/assets/{id}", { params: { path: { id: v.id } }, body: v.body })),
    onSuccess: invalidate,
  });
}

/** Each list keeps the movements with one of its values; empty or missing keeps them all. */
export interface MovementFilter extends PlanFilter {
  portfolioIds?: readonly number[] | undefined;
  assetId?: number | undefined;
  types?: readonly Movement["type"][] | undefined;
  brokers?: readonly string[] | undefined;
  /** "2025" */
  years?: readonly string[] | undefined;
}

/**
 * The whole list is asked for once and filtered here, so every filter also works offline. `plans`:
 * the active plan of each portfolio, for the filter on links.
 */
export function useMovements(filter: MovementFilter = {}, plans: ActivePlans = new Map()) {
  return useQuery({
    ...movementsQuery,
    select: (list) => list.filter((m) => matches(m, filter, plans)),
  });
}

function oneOf<T>(list: readonly T[] | undefined, value: T | null): boolean {
  return !list?.length || (value !== null && list.includes(value));
}

export function matches(m: Movement, f: MovementFilter, plans: ActivePlans = new Map()): boolean {
  return (
    matchesPlanFilter(m, f, plans) &&
    (!f.assetId || m.assetId === f.assetId) &&
    oneOf(f.portfolioIds, m.portfolioId) &&
    oneOf(f.types, m.type) &&
    oneOf(f.brokers, m.broker) &&
    oneOf(f.years, m.date.slice(0, 4))
  );
}

export function isFiltered(f: MovementFilter): boolean {
  return (
    f.assetId !== undefined ||
    [f.portfolioIds, f.types, f.brokers, f.years, f.links, f.months, f.assetIds].some(
      (list) => (list?.length ?? 0) > 0,
    )
  );
}

/** Without a connection, the one in the list on the device (`stored`): to be read, not edited. */
export function useMovement(id: number | null) {
  const offline = useOffline();
  const q = useQuery({
    queryKey: keys.movement(id ?? 0),
    queryFn: (): Promise<Movement> =>
      unwrap(api.GET("/api/movements/{id}", { params: { path: { id: id ?? 0 } } })),
    enabled: id !== null,
    // The form must start from the server's movement, never from one seen before.
    gcTime: 0,
  });
  const list = useQuery({ ...movementsQuery, enabled: false });
  const stored = offline && !q.data ? list.data?.find((m) => m.id === id) : undefined;
  return { data: q.data ?? stored, error: q.error, stored: stored !== undefined };
}

export function useAsset(id: number | null) {
  const offline = useOffline();
  const q = useQuery({
    queryKey: ["asset", id ?? 0],
    queryFn: () => getAsset(id ?? 0),
    enabled: id !== null,
  });
  const list = useQuery({ ...assetsQuery, enabled: false });
  const stored = offline ? list.data?.find((a) => a.id === id) : undefined;
  return { data: q.data ?? stored, error: q.error };
}

const compositionQuery = (id: number) =>
  queryOptions({
    queryKey: ["composition", id] as const,
    queryFn: () => unwrap(api.GET("/api/assets/{id}/composition", { params: { path: { id } } })),
  });

/** What a security holds; the source is asked in the background, so it is polled now and then. */
export function useAssetComposition(id: number) {
  return useQuery({ ...compositionQuery(id), refetchInterval: 5 * 60_000 });
}

/** The class this user gives a security, or null for automatic: every allocation follows it. */
export function useSetAssetClass(id: number) {
  const client = useQueryClient();
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (cls: AssetComposition["choice"]) =>
      unwrap(api.PUT("/api/assets/{id}/class", { params: { path: { id } }, body: { class: cls } })),
    onSuccess: (data) => {
      client.setQueryData(compositionQuery(id).queryKey, data);
      invalidate();
    },
  });
}

export function useBrokers() {
  return useQuery(brokersQuery);
}

/** ECB rate on the date (or the last day before); null when not available. */
export function useFxRate(currency: string, date: string) {
  return useQuery({
    queryKey: keys.fx(currency, date),
    queryFn: async () => {
      try {
        return await unwrap(
          api.GET("/api/fx/{currency}", { params: { path: { currency }, query: { date } } }),
        );
      } catch {
        return null;
      }
    },
    enabled: /^[A-Z]{3}$/.test(currency) && currency !== "EUR" && /^\d{4}-\d{2}-\d{2}$/.test(date),
    staleTime: 60 * 60_000,
  });
}

/** Quantity and cost held at the end of the day before `date` (split and coupon suggestions). */
export function useHolding(
  q: { portfolioId: number; assetId: number; date: string; excludeId: number | null } | null,
) {
  return useQuery({
    queryKey: ["holding", q?.portfolioId, q?.assetId, q?.date, q?.excludeId],
    queryFn: async () => {
      if (!q) return null;
      try {
        return await unwrap(
          api.GET("/api/movements/holding", {
            params: {
              query: {
                portfolioId: q.portfolioId,
                assetId: q.assetId,
                date: q.date,
                ...(q.excludeId === null ? {} : { excludeId: q.excludeId }),
              },
            },
          }),
        );
      } catch {
        return null;
      }
    },
    enabled: q !== null && /^\d{4}-\d{2}-\d{2}$/.test(q.date),
  });
}

export function useSaveMovement() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number | null; body: MovementBody }) =>
      v.id === null
        ? unwrap(api.POST("/api/movements", { body: v.body }))
        : unwrap(api.PUT("/api/movements/{id}", { params: { path: { id: v.id } }, body: v.body })),
    onSuccess: invalidate,
  });
}

export function useDeleteMovement() {
  const invalidate = useInvalidateAll();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE("/api/movements/{id}", { params: { path: { id } } })),
    onSuccess: (_data, id) => {
      // The deleted movement must not be refetched.
      client.removeQueries({ queryKey: keys.movement(id) });
      invalidate();
    },
  });
}

/** Polled every minute while the page is open: the server refreshes prices only while polled. */
export function useOverview(portfolioId: number | null) {
  return useQuery({ ...overviewQuery(portfolioId), refetchInterval: 60_000 });
}

export const HORIZONS = ["1d", "1w", "1m", "ytd", "1y", "max"] as const;

export type HorizonState =
  | { readonly kind: (typeof HORIZONS)[number] }
  | { readonly kind: "custom"; readonly from: string; readonly to: string };

/** Returns and charts over a horizon; polled like the overview. */
export function usePerformance(portfolioId: number | null, horizon: HorizonState, enabled = true) {
  return useQuery({
    ...performanceQuery(portfolioId, horizon),
    refetchInterval: 60_000,
    enabled,
    // Changing horizon keeps the previous chart until the new one arrives, never another portfolio's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (portfolioId ?? "total") ? previous : undefined,
  });
}

export function useRefreshPrices() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/prices/refresh")),
    onSuccess: invalidate,
  });
}

export function useAllocation(portfolioId: number | null) {
  return useQuery({ ...allocationQuery(portfolioId), refetchInterval: 60_000 });
}

/** Changing horizon keeps the previous answer until the new one arrives, never another portfolio's. */
export function useStatistics(portfolioId: number | null, horizon: StatsHorizon) {
  return useQuery({
    ...statisticsQuery(portfolioId, horizon),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (portfolioId ?? "total") ? previous : undefined,
  });
}

export function usePositionsMap(
  portfolioId: number | null,
  horizon: (typeof HORIZONS)[number],
  enabled = true,
) {
  return useQuery({
    ...positionsMapQuery(portfolioId, horizon),
    enabled,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (portfolioId ?? "total") ? previous : undefined,
  });
}

export function usePositionChart(
  assetId: number,
  portfolioId: number | null,
  horizon: StatsHorizon,
) {
  return useQuery({
    ...positionChartQuery(assetId, portfolioId, horizon),
    enabled: Number.isInteger(assetId) && assetId > 0,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[3] === assetId ? previous : undefined,
  });
}

export function useCalendar(portfolioId: number | null) {
  return useQuery(calendarQuery(portfolioId));
}

export function useBenchmark(portfolioId: number | null) {
  return useQuery({ ...benchmarkQuery(portfolioId), staleTime: 5 * 60_000 });
}

export function useBenchmarkSearch(q: string) {
  return useQuery({
    queryKey: ["benchmark-search", q],
    queryFn: (): Promise<BenchmarkCandidate[]> =>
      unwrap(api.GET("/api/benchmark/search", { params: { query: { q } } })),
    enabled: q.trim().length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Null removes the benchmark. */
export function useSetBenchmark(portfolioId: number | null) {
  const client = useQueryClient();
  const params = { query: portfolioId ? { portfolioId } : {} };
  return useMutation({
    mutationFn: async (body: BenchmarkBody | null): Promise<void> => {
      if (body === null) await unwrap(api.DELETE("/api/benchmark", { params }));
      else await unwrap(api.PUT("/api/benchmark", { params, body }));
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["benchmark"] });
      void client.invalidateQueries({ queryKey: ["performance"] });
    },
  });
}

export function useTaxes(portfolioId?: number) {
  return useQuery(taxesQuery(portfolioId));
}

export type ManualPrice = Schemas["ManualPrice"];

export const manualPricesQuery = (assetId: number) =>
  queryOptions({
    queryKey: ["manual-prices", assetId] as const,
    queryFn: (): Promise<ManualPrice[]> =>
      unwrap(api.GET("/api/assets/{id}/prices", { params: { path: { id: assetId } } })),
  });

export function useManualPrices(assetId: number | null) {
  return useQuery({ ...manualPricesQuery(assetId ?? 0), enabled: assetId !== null });
}

export function useSetManualPrice() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { assetId: number; date: string; price: string }) =>
      unwrap(
        api.PUT("/api/assets/{id}/prices/{date}", {
          params: { path: { id: v.assetId, date: v.date } },
          body: { price: v.price },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteManualPrice() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { assetId: number; date: string }) =>
      unwrap(
        api.DELETE("/api/assets/{id}/prices/{date}", {
          params: { path: { id: v.assetId, date: v.date } },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useMoveMovements() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (body: { ids: number[]; portfolioId: number }) =>
      unwrap(api.POST("/api/movements/move", { body })),
    onSuccess: invalidate,
  });
}

export function useDeleteMovements() {
  const invalidate = useInvalidateAll();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => unwrap(api.POST("/api/movements/delete", { body: { ids } })),
    onSuccess: (_data, ids) => {
      for (const id of ids) client.removeQueries({ queryKey: keys.movement(id) });
      invalidate();
    },
  });
}

export type ImportMapping = Schemas["ImportMapping"];
export type ImportKind = Schemas["ImportKind"];
export type ImportAnalysis = Schemas["ImportAnalysis"];
export type ImportPreview = Schemas["ImportPreview"];
export type ImportRequest = Schemas["ImportRequest"];
export type ImportSecurity = Schemas["ImportSecurity"];
export type ImportMovement = Schemas["ImportMovement"];

export function useAnalyzeImport() {
  return useMutation({
    mutationFn: (body: { content: string; mapping: ImportMapping | null }) =>
      unwrap(api.POST("/api/import/analyze", { body })),
  });
}

/** `file` stands for the content in the key: the text itself is too long for it. */
export function useImportPreview(file: number, body: ImportRequest, enabled: boolean) {
  const { content: _, ...choices } = body;
  return useQuery({
    queryKey: ["import-preview", file, choices] as const,
    queryFn: (): Promise<ImportPreview> => unwrap(api.POST("/api/import/preview", { body })),
    enabled,
    retry: false,
    gcTime: 60_000,
    placeholderData: (previous, query) => (query?.queryKey[1] === file ? previous : undefined),
  });
}

export function useCommitImport() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (body: ImportRequest) => unwrap(api.POST("/api/import/commit", { body })),
    onSuccess: invalidate,
  });
}

export function useSaveImportPreset() {
  return useMutation({
    mutationFn: (body: { name: string; broker: string | null; mapping: ImportMapping }) =>
      unwrap(api.PUT("/api/import/presets", { body })),
  });
}

export function resolveAssets(
  isins: string[],
  tickers: string[] = [],
): Promise<{ isin: string | null; ticker: string | null; candidate: AssetCandidate | null }[]> {
  return unwrap(api.POST("/api/assets/resolve-many", { body: { isins, tickers } }));
}

/** Without refreshing anything else: many are created in a row, then the caller refreshes once. */
export function createAssetQuietly(body: AssetCreateBody): Promise<Asset> {
  return unwrap(api.POST("/api/assets", { body }));
}

export type Backup = Schemas["Backup"];

const BACKUPS = ["backups"] as const;

function useBackupMutation<V, R>(mutationFn: (v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => void client.invalidateQueries({ queryKey: BACKUPS }),
  });
}

export function useBackups() {
  return useQuery({
    queryKey: BACKUPS,
    queryFn: (): Promise<Backup[]> => unwrap(api.GET("/api/admin/backups")),
  });
}

export function useCreateBackup() {
  return useBackupMutation((_: undefined) => unwrap(api.POST("/api/admin/backups")));
}

/** The file goes as it is, not as JSON. */
export function useUploadBackup() {
  return useBackupMutation((file: File) =>
    unwrap(
      fetch("/api/admin/backups/upload", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: file,
        credentials: "same-origin",
      }).then(async (response) => {
        const body: unknown = await response.json().catch(() => undefined);
        return response.ok ? { data: body, response } : { error: body, response };
      }),
    ),
  );
}

/** For the installed app; a browser downloads the file by its link. */
export function useSaveBackup() {
  return useMutation({
    mutationFn: async (name: string) => {
      const blob = await unwrap(
        fetch(backupUrl(name), { credentials: "same-origin" }).then(async (response) =>
          response.ok
            ? { data: await response.blob(), response }
            : { error: await response.json().catch(() => undefined), response },
        ),
      );
      await saveFile(name, blob);
    },
  });
}

export const backupUrl = (name: string) => `/api/admin/backups/${encodeURIComponent(name)}/file`;

export function useDeleteBackup() {
  return useBackupMutation((name: string) =>
    unwrap(api.DELETE("/api/admin/backups/{name}", { params: { path: { name } } })),
  );
}

/** The server restarts on the restored data: wait for it, then start from the login. */
async function startAgain(): Promise<void> {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await pause(1500);
  for (;;) {
    const up = await fetch("/api/system/status").then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    await pause(1000);
  }
  window.location.assign("/");
}

export function useRestoreBackup() {
  return useMutation({
    mutationFn: (name: string) =>
      unwrap(api.POST("/api/admin/backups/{name}/restore", { params: { path: { name } } })),
    onSuccess: () => void startAgain(),
  });
}

export type Account = Schemas["Account"];

const ACCOUNTS = ["accounts"] as const;

export function useAccounts() {
  return useQuery({
    queryKey: ACCOUNTS,
    queryFn: (): Promise<Account[]> => unwrap(api.GET("/api/admin/users")),
  });
}

/** Also refreshes the signed-in user: an administrator can give up being one. */
function useAccountMutation<V, R>(mutationFn: (v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ACCOUNTS });
      void client.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useCreateAccount() {
  return useAccountMutation(
    (body: { username: string; displayName: string; password: string; isAdmin: boolean }) =>
      unwrap(api.POST("/api/admin/users", { body })),
  );
}

export function useUpdateAccount() {
  return useAccountMutation((v: { id: number; body: { isAdmin: boolean } }) =>
    unwrap(api.PATCH("/api/admin/users/{id}", { params: { path: { id: v.id } }, body: v.body })),
  );
}

export function useResetPassword() {
  return useAccountMutation((v: { id: number; password: string }) =>
    unwrap(
      api.POST("/api/admin/users/{id}/password", {
        params: { path: { id: v.id } },
        body: { password: v.password },
      }),
    ),
  );
}

export function useDeleteAccount() {
  return useAccountMutation((id: number) =>
    unwrap(api.DELETE("/api/admin/users/{id}", { params: { path: { id } } })),
  );
}

export function useSystemStatus() {
  return useQuery({
    queryKey: ["system"],
    queryFn: (): Promise<Schemas["SystemStatus"]> => unwrap(api.GET("/api/system/status")),
    staleTime: 5 * 60_000,
  });
}
