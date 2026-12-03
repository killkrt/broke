import {
  DIRECTA,
  guessMapping,
  IMPORT_FIELDS,
  IMPORT_KINDS,
  type ImportField,
  type ImportMapping,
  importLabels,
  importMovements,
  labelKey,
  mappingFits,
  readCsv,
  TRADE_REPUBLIC,
} from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import {
  type ImportPreview,
  type ImportRequest,
  ImportTooLong,
  importer,
  MAX_ROWS,
} from "../import.ts";
import { AssetTypeEnum, MovementTypeEnum, TaxKindEnum } from "../movement-store.ts";
import type { Prices } from "../prices/index.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

/** Room for the file plus the choices made on it. */
const BODY_LIMIT = 8 * 1024 * 1024;
const Content = z.string().max(4_000_000).describe("Text of the file, decoded by the client");
/** Enough to understand what is wrong with a file. */
const MAX_ISSUES = 200;

const Kind = z.enum(IMPORT_KINDS).meta({ id: "ImportKind" });
const ColumnName = z.string().max(200);

const Mapping = z
  .object({
    columns: z
      .object(
        Object.fromEntries(IMPORT_FIELDS.map((f) => [f, ColumnName.optional()])) as Record<
          ImportField,
          z.ZodOptional<z.ZodString>
        >,
      )
      .describe("Header of the column each field is read from"),
    kinds: z.record(z.string().max(200), Kind).describe("Kind of each operation label, lower case"),
    dateOrder: z.enum(["dmy", "mdy", "ymd"]),
    decimalMark: z.enum([",", "."]),
    signed: z.boolean().describe("Amounts carry the sign of the money"),
    tickers: z.enum(["plain", "directa"]),
    onlyWith: ColumnName.optional().describe("Rows with this column empty are left out"),
    unitPrices: z
      .boolean()
      .optional()
      .describe(
        "Prices per unit, bonds included; the rest of a trade's amount is accrued interest",
      ),
  })
  .meta({ id: "ImportMapping" });

const Preset = z
  .object({
    id: z.number().int().nullable().describe("Null for a built-in preset"),
    name: z.string(),
    broker: z.string().nullable(),
    mapping: Mapping,
  })
  .meta({ id: "ImportPreset" });

const Issue = z
  .object({
    line: z.number().int(),
    code: z.string(),
    label: z.string(),
    text: z.string(),
  })
  .meta({ id: "ImportIssue" });

const LabelCount = z.object({ label: z.string(), count: z.number().int() });

const Analysis = z
  .object({
    columns: z.array(z.string()),
    rowCount: z.number().int(),
    headerLine: z.number().int(),
    sample: z.array(z.array(z.string())).describe("The first rows"),
    preset: Preset.nullable().describe("The preset recognised by its columns"),
    mapping: Mapping.describe("The one sent, else the preset's, else a guess"),
    labels: z.array(
      z.object({
        label: z.string(),
        key: z.string(),
        count: z.number().int(),
        kind: Kind.nullable(),
      }),
    ),
    movementCount: z.number().int(),
    issues: z.array(Issue),
    issueCount: z.number().int(),
  })
  .meta({ id: "ImportAnalysis" });

const RequestBody = z
  .object({
    content: Content,
    mapping: Mapping,
    portfolioId: z.number().int().positive(),
    broker: z.string().trim().max(60).nullable().default(null),
    securities: z
      .record(
        z.string().max(300),
        z.object({
          assetId: z.number().int().positive().nullable().optional(),
          portfolioId: z.number().int().positive().nullable().optional(),
          skip: z.boolean().optional(),
        }),
      )
      .default({})
      .describe("Choices on the securities of the file, by key"),
    include: z
      .array(z.string().max(1000))
      .max(MAX_ROWS)
      .nullable()
      .default(null)
      .describe("Keys of the movements to import; null: every new one"),
  })
  .meta({ id: "ImportRequest" });

const Conflict = z
  .object({
    portfolioId: z.number().int(),
    assetId: z.number().int(),
    code: z.enum(["negative_quantity", "nothing_held"]),
    date: CalendarDate,
    held: Decimal,
  })
  .meta({ id: "ImportConflict" });

const Preview = z
  .object({
    securities: z.array(
      z
        .object({
          key: z.string(),
          isin: z.string().nullable(),
          ticker: z.string().nullable(),
          name: z.string().nullable(),
          assetId: z.number().int().nullable(),
          assetName: z.string().nullable(),
          assetType: AssetTypeEnum.nullable(),
          matchedBy: z.enum(["isin", "ticker", "remembered", "chosen"]).nullable(),
          portfolioId: z.number().int(),
          skipped: z.boolean(),
          movementCount: z.number().int(),
        })
        .meta({ id: "ImportSecurity" }),
    ),
    movements: z.array(
      z
        .object({
          key: z.string(),
          lines: z.array(z.number().int()),
          state: z.enum(["new", "imported", "likely", "unresolved", "invalid"]),
          problem: z.string().nullable(),
          existing: z
            .object({ id: z.number().int(), date: CalendarDate, portfolioName: z.string() })
            .nullable(),
          differs: z.boolean().describe("Already imported, but not as the file says now"),
          selected: z.boolean(),
          type: MovementTypeEnum.describe("Of an unresolved receipt: dividend"),
          date: CalendarDate,
          securityKey: z.string().nullable(),
          portfolioId: z.number().int(),
          currency: z.string(),
          quantity: Decimal.nullable(),
          price: Decimal.nullable(),
          fees: Decimal.nullable(),
          taxWithheld: Decimal.nullable(),
          taxKind: TaxKindEnum.nullable(),
          cashEur: Decimal.nullable(),
        })
        .meta({ id: "ImportMovement" }),
    ),
    issues: z.array(Issue),
    issueCount: z.number().int(),
    ignored: z.array(LabelCount),
    conflicts: z.array(Conflict),
  })
  .meta({ id: "ImportPreview" });

export function importRoutes(deps: {
  db: Db;
  prices: Prices;
  now?: () => Date;
}): FastifyPluginAsyncZod {
  const { db } = deps;
  const imports = importer(deps);
  const builtIn = [
    { id: null, name: "Directa", broker: "Directa", mapping: DIRECTA },
    { id: null, name: "Trade Republic", broker: "Trade Republic", mapping: TRADE_REPUBLIC },
  ];

  async function presets(ownerId: number) {
    const rows = await db
      .selectFrom("import_presets")
      .selectAll()
      .where("owner_id", "=", ownerId)
      .orderBy("updated_at", "desc")
      .execute();
    const own = rows.map((r) => ({
      id: r.id,
      name: r.name,
      broker: r.broker,
      mapping: JSON.parse(r.mapping) as ImportMapping,
    }));
    return [...own, ...builtIn];
  }

  /** The absent optional columns zod leaves as undefined are dropped. */
  function clean(m: z.infer<typeof Mapping>): ImportMapping {
    const columns: Partial<Record<ImportField, string>> = {};
    for (const f of IMPORT_FIELDS) if (m.columns[f]) columns[f] = m.columns[f];
    const { onlyWith, unitPrices, ...rest } = m;
    return {
      ...rest,
      columns,
      ...(onlyWith ? { onlyWith } : {}),
      ...(unitPrices ? { unitPrices } : {}),
    };
  }

  function toRequest(b: z.infer<typeof RequestBody>): ImportRequest {
    return {
      ...b,
      broker: b.broker || null,
      mapping: clean(b.mapping),
      securities: b.securities as ImportRequest["securities"],
    };
  }

  async function ownsAll(ownerId: number, r: ImportRequest): Promise<boolean> {
    const ids = new Set([r.portfolioId]);
    for (const s of Object.values(r.securities)) if (s?.portfolioId) ids.add(s.portfolioId);
    const found = await owned(db, ownerId)
      .portfolios()
      .select("portfolios.id")
      .where("portfolios.id", "in", [...ids])
      .execute();
    return found.length === ids.size;
  }

  async function read(ownerId: number, r: ImportRequest) {
    try {
      return (await imports.preview(ownerId, r)) ?? { error: "import_not_a_table" };
    } catch (error) {
      if (!(error instanceof ImportTooLong)) throw error;
      return { error: "import_too_long", details: { max: MAX_ROWS } };
    }
  }

  function toApi(p: ImportPreview, r: ImportRequest): z.infer<typeof Preview> {
    const chosen = new Set(imports.chosen(p.items, r.include).map((i) => i.draft.key));
    const counts = new Map<string, number>();
    for (const { draft } of p.items) {
      if (draft.security) counts.set(draft.security, (counts.get(draft.security) ?? 0) + 1);
    }
    const portfolios = new Map(p.securities.map((s) => [s.key, s.portfolioId]));
    return {
      securities: p.securities.map((s) => ({
        key: s.key,
        isin: s.isin,
        ticker: s.ticker,
        name: s.name,
        assetId: s.asset?.id ?? null,
        assetName: s.asset?.name ?? null,
        assetType: s.asset?.type ?? null,
        matchedBy: s.matchedBy,
        portfolioId: s.portfolioId,
        skipped: s.skipped,
        movementCount: counts.get(s.key) ?? 0,
      })),
      movements: p.items.map((i) => ({
        key: i.draft.key,
        lines: [...i.draft.lines],
        state: i.state,
        problem: i.problem,
        existing: i.existing,
        differs: i.differs,
        selected: chosen.has(i.draft.key),
        type: i.body?.type ?? (i.draft.kind === "income" ? "dividend" : i.draft.kind),
        date: i.draft.date,
        securityKey: i.draft.security,
        portfolioId: portfolios.get(i.draft.security ?? "") ?? r.portfolioId,
        currency: i.draft.currency,
        quantity: i.draft.quantity,
        price: i.body && "price" in i.body ? i.body.price : i.draft.price,
        fees: i.draft.kind === "tax" || i.draft.kind === "income" ? null : i.draft.fees,
        taxWithheld: i.draft.kind === "income" ? i.draft.taxWithheld : null,
        taxKind: i.draft.taxKind,
        cashEur: i.cashEur,
      })),
      issues: p.result.issues.slice(0, MAX_ISSUES).map((i) => ({ ...i })),
      issueCount: p.result.issues.length,
      ignored: p.result.ignored.map((i) => ({ ...i })),
      conflicts: p.conflicts.map((c) => ({ ...c })),
    };
  }

  return async (app) => {
    app.get(
      "/import/presets",
      {
        schema: {
          operationId: "listImportPresets",
          tags: ["import"],
          response: { 200: z.array(Preset), 401: ApiError },
        },
      },
      async (request) => presets(request.auth.id),
    );

    app.put(
      "/import/presets",
      {
        schema: {
          operationId: "saveImportPreset",
          summary: "Save a mapping under a name, replacing the user's preset of that name",
          tags: ["import"],
          body: z.object({
            name: z.string().trim().min(1).max(60),
            broker: z.string().trim().max(60).nullable().default(null),
            mapping: Mapping,
          }),
          response: { 200: Preset, 400: ApiError, 401: ApiError },
        },
      },
      async (request) => {
        const { name, broker } = request.body;
        const mapping = clean(request.body.mapping);
        const values = {
          broker: broker || null,
          mapping: JSON.stringify(mapping),
          updated_at: new Date().toISOString(),
        };
        const row = await db
          .insertInto("import_presets")
          .values({ owner_id: request.auth.id, name, ...values })
          .onConflict((oc) => oc.columns(["owner_id", "name"]).doUpdateSet(values))
          .returning("id")
          .executeTakeFirstOrThrow();
        return { id: row.id, name, broker: values.broker, mapping };
      },
    );

    app.delete(
      "/import/presets/:id",
      {
        schema: {
          operationId: "deleteImportPreset",
          tags: ["import"],
          params: z.object({ id: Id }),
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const row = await db
          .deleteFrom("import_presets")
          .where("id", "=", request.params.id)
          .where("owner_id", "=", request.auth.id)
          .returning("id")
          .executeTakeFirst();
        if (!row) return reply.code(404).send({ error: "preset_not_found" });
        return reply.code(204).send(null);
      },
    );

    app.post(
      "/import/analyze",
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          operationId: "analyzeImport",
          summary: "Columns, operation labels and a mapping for a file",
          tags: ["import"],
          body: z.object({ content: Content, mapping: Mapping.nullable().default(null) }),
          response: { 200: Analysis, 400: ApiError, 401: ApiError },
        },
      },
      async (request, reply) => {
        const table = readCsv(request.body.content);
        if (!table) return reply.code(400).send({ error: "import_not_a_table" });
        if (table.rows.length > MAX_ROWS) {
          return reply.code(400).send({ error: "import_too_long", details: { max: MAX_ROWS } });
        }
        const sent = request.body.mapping;
        const preset =
          (await presets(request.auth.id)).find((p) => mappingFits(table, p.mapping)) ?? null;
        const guess = guessMapping(table);
        let mapping = sent ? clean(sent) : (preset?.mapping ?? guess);
        // Labels the preset does not know yet get a proposal.
        if (!sent && preset) mapping = { ...mapping, kinds: { ...guess.kinds, ...mapping.kinds } };
        const result = importMovements(table, mapping);
        return {
          columns: [...table.columns],
          rowCount: table.rows.length,
          headerLine: table.headerLine,
          sample: table.rows.slice(0, 5).map((r) => [...r.cells]),
          preset,
          mapping,
          labels: importLabels(table, mapping.columns.type ?? "", mapping.onlyWith).map((l) => {
            const key = labelKey(l.label);
            return {
              ...l,
              key,
              kind: Object.hasOwn(mapping.kinds, key) ? (mapping.kinds[key] ?? null) : null,
            };
          }),
          movementCount: result.drafts.length,
          issues: result.issues.slice(0, MAX_ISSUES).map((i) => ({ ...i })),
          issueCount: result.issues.length,
        };
      },
    );

    app.post(
      "/import/preview",
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          operationId: "previewImport",
          summary: "The movements a file would add; nothing is written",
          tags: ["import"],
          body: RequestBody,
          response: { 200: Preview, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const r = toRequest(request.body);
        if (!(await ownsAll(request.auth.id, r))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const p = await read(request.auth.id, r);
        if ("error" in p) return reply.code(400).send(p);
        return toApi(p, r);
      },
    );

    app.post(
      "/import/commit",
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          operationId: "commitImport",
          summary: "Import the chosen movements, all or none",
          tags: ["import"],
          body: RequestBody,
          response: {
            200: z.object({ created: z.number().int() }),
            400: ApiError,
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const r = toRequest(request.body);
        if (!(await ownsAll(request.auth.id, r))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const p = await read(request.auth.id, r);
        if ("error" in p) return reply.code(400).send(p);
        const out = await imports.commit(request.auth.id, r, p);
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        return { created: out.result };
      },
    );
  };
}
