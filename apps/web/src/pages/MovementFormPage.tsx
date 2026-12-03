import { couponAmount, couponDates, dec, round, toDecimalString } from "@broke/domain";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiFailure } from "../api/client.ts";
import { AssetPicker } from "../components/AssetPicker.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert, useErrorMessage } from "../components/ErrorText.tsx";
import { useGoBack } from "../components/useGoBack.ts";
import {
  formatEuro,
  formatNumber,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
  parseUserDecimal,
  toInputText,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import { canLink, dropsLinks } from "../planLink.ts";
import { useActivePlan, useLinkMovement } from "../planLinkQueries.ts";
import {
  type Asset,
  type Movement,
  type MovementBody,
  useAsset,
  useBrokers,
  useDeleteMovement,
  useFxRate,
  useHolding,
  useMovement,
  usePortfolios,
  useSaveMovement,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";

type MovementType = Movement["type"];
type TaxKind = NonNullable<Movement["taxKind"]>;

const PICKER: readonly MovementType[] = ["buy", "sell", "dividend", "coupon", "split", "tax"];
const TAX_KINDS: readonly TaxKind[] = ["capital_gain", "withholding", "stamp_duty", "other"];
const isTrade = (t: MovementType) => t === "buy" || t === "sell" || t === "redemption";
const isIncome = (t: MovementType) => t === "dividend" || t === "coupon";

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function typeFromSearch(value: string | null): MovementType {
  return PICKER.includes(value as MovementType) ? (value as MovementType) : "buy";
}

/** A quantity from the address ("77", "0.5"), as the field shows it. */
function quantityFromSearch(value: string | null): string {
  return value && /^\d{1,12}(\.\d{1,8})?$/.test(value) ? toInputText(value) : "";
}

/** A positive whole id from the address, or null. */
function idFromSearch(value: string | null): number | null {
  const n = Number(value);
  return value && Number.isInteger(n) && n > 0 ? n : null;
}

/** A link that failed after a new movement was saved, carried to the movement's own page. */
interface LinkFailure {
  status: number;
  error: string;
  details: Record<string, string | number>;
}

function isLinkFailure(v: unknown): v is { linkFailure: LinkFailure } {
  const f = (v as { linkFailure?: Partial<LinkFailure> } | null)?.linkFailure;
  return typeof f?.status === "number" && typeof f.error === "string";
}

interface FormState {
  type: MovementType;
  portfolioId: number | null;
  asset: Asset | null;
  date: string;
  quantity: string;
  price: string;
  fees: string;
  currency: string;
  fxRate: string;
  fxTouched: boolean;
  accrued: string;
  gross: string;
  withheld: string;
  /** The user typed gross or withholding: stop proposing them from the coupon schedule. */
  incomeTouched: boolean;
  splitNew: string;
  splitOld: string;
  taxKind: TaxKind;
  amount: string;
  broker: string;
  note: string;
}

function fromMovement(m: Movement, asset: Asset | null): FormState {
  return {
    type: m.type,
    portfolioId: m.portfolioId,
    asset,
    date: m.date,
    quantity: toInputText(m.quantity),
    price: toInputText(m.price),
    fees: toInputText(m.fees),
    currency: m.currency,
    fxRate: toInputText(m.fxRate),
    fxTouched: true,
    accrued: toInputText(m.accruedInterest),
    gross: toInputText(m.grossAmount),
    withheld: toInputText(m.taxWithheld),
    incomeTouched: true,
    splitNew: toInputText(m.splitNew),
    splitOld: toInputText(m.splitOld),
    taxKind: m.taxKind ?? "stamp_duty",
    amount: toInputText(m.amount),
    broker: m.broker ?? "",
    note: m.note ?? "",
  };
}

/** Withholding proposed on a coupon: 12.5% for government bonds, 26% otherwise (domain.md). */
function withholdingRate(asset: Asset): string {
  return asset.taxClass === "government" ? "0.125" : "0.26";
}

/** Movement form for every type (design.md "Transaction form"), with a live summary in euro. */
export function MovementFormPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const params = useParams();
  const [search] = useSearchParams();
  const editId = params.id ? Number(params.id) : null;
  const portfolios = usePortfolios();
  const brokers = useBrokers();
  const existing = useMovement(editId);
  const existingAsset = useAsset(existing.data?.assetId ?? null);
  const offline = useOffline();
  const save = useSaveMovement();
  const remove = useDeleteMovement();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const linkMovement = useLinkMovement();
  const errorMessage = useErrorMessage();
  const location = useLocation();
  // A purchase of the month (plan page): `titolo`, `quantita` and `piano` fill the form.
  const prefillAssetId = editId === null ? idFromSearch(search.get("titolo")) : null;
  const prefillPlanId = editId === null ? idFromSearch(search.get("piano")) : null;
  const prefillAsset = useAsset(prefillAssetId);

  const [f, setF] = useState<FormState>(() => ({
    type: typeFromSearch(search.get("tipo")),
    portfolioId: search.get("portafoglio") ? Number(search.get("portafoglio")) : null,
    asset: null,
    date: today(),
    quantity: editId === null ? quantityFromSearch(search.get("quantita")) : "",
    price: "",
    fees: "",
    currency: "EUR",
    fxRate: "1",
    fxTouched: false,
    accrued: "",
    gross: "",
    withheld: "",
    incomeTouched: false,
    splitNew: "",
    splitOld: "",
    taxKind: "stamp_duty",
    amount: "",
    broker: "",
    note: "",
  }));

  // Edit: load the movement (and its asset, if any) once from the server; the copy on the device
  // is only to be read.
  const [loaded, setLoaded] = useState<false | "stored" | "server">(false);
  useEffect(() => {
    if (loaded === "server" || !existing.data || (loaded && existing.stored)) return;
    if (existing.data.assetId !== null && !existingAsset.data) return;
    setF(fromMovement(existing.data, existingAsset.data ?? null));
    setLoaded(existing.stored ? "stored" : "server");
  }, [loaded, existing.data, existing.stored, existingAsset.data]);

  // Default portfolio: the only one, or the first.
  useEffect(() => {
    if (f.portfolioId === null && portfolios.data?.[0]) {
      setF((s) => ({ ...s, portfolioId: portfolios.data?.[0]?.id ?? null }));
    }
  }, [portfolios.data, f.portfolioId]);

  // The security of a purchase of the month, once, with its latest price; the rate follows from
  // the ECB as for any foreign security.
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    const a = prefillAsset.data;
    if (prefilled || !a) return;
    setPrefilled(true);
    setF((s) =>
      s.asset
        ? s
        : {
            ...s,
            asset: a,
            currency: a.currency,
            fxRate: a.currency === "EUR" ? "1" : "",
            fxTouched: false,
            price: s.price || toInputText(a.latestPrice?.price),
          },
    );
  }, [prefilled, prefillAsset.data]);

  // The switch "Collegato al piano di accumulo" (design.md "Linking movements"): for a buy or a
  // sell of a security of the portfolio's active plan. Untouched, it is on when the movement is
  // linked to that plan and keeps its portfolio and security, or when the form comes from the
  // plan's purchases of the month; off otherwise.
  const plan = useActivePlan(f.portfolioId);
  const linkable = canLink(f.type, f.asset?.id, plan.assets);
  const before = existing.data;
  const keepsLinks = !dropsLinks(before, {
    type: f.type,
    portfolioId: f.portfolioId,
    assetId: f.asset?.id ?? null,
  });
  const [linkChoice, setLinkChoice] = useState<{ key: string; on: boolean } | null>(null);
  const linkKey = `${f.portfolioId}:${f.asset?.id ?? ""}`;
  const linkedNow =
    plan.planId !== null &&
    (before ? keepsLinks && before.planIds.includes(plan.planId) : prefillPlanId === plan.planId);
  const linkOn = linkChoice?.key === linkKey ? linkChoice.on : linkedNow;
  // Carried from the new movement's save: its link did not go through.
  const [linkFailure] = useState(() =>
    isLinkFailure(location.state)
      ? new ApiFailure(location.state.linkFailure.status, {
          error: location.state.linkFailure.error,
          details: location.state.linkFailure.details,
        })
      : null,
  );

  const usesFx = isTrade(f.type) || isIncome(f.type);
  const fx = useFxRate(usesFx ? f.currency : "EUR", f.date);
  useEffect(() => {
    if (f.currency === "EUR") {
      if (f.fxRate !== "1") setF((s) => ({ ...s, fxRate: "1" }));
    } else if (!f.fxTouched && fx.data) {
      setF((s) => ({ ...s, fxRate: toInputText(fx.data?.rate) }));
    }
  }, [f.currency, f.fxTouched, f.fxRate, fx.data]);

  const needsHolding = f.type === "split" || f.type === "coupon";
  const holding = useHolding(
    needsHolding && f.asset && f.portfolioId !== null
      ? { portfolioId: f.portfolioId, assetId: f.asset.id, date: f.date, excludeId: editId }
      : null,
  );

  // Coupon on a coupon date: gross from the schedule on the nominal held, withholding by tax class.
  const scheduled = useMemo(() => {
    const a = f.asset;
    if (f.type !== "coupon" || !a || a.type !== "bond" || !holding.data) return null;
    if (!a.maturityDate || !a.couponRate || !a.couponFrequency) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return null;
    if (couponDates(a.maturityDate, a.couponFrequency, f.date, f.date).length === 0) return null;
    const nominal = holding.data.quantity;
    if (dec(nominal).isZero()) return null;
    const gross = round(couponAmount(nominal, a.couponRate, a.couponFrequency), 2);
    return {
      nominal,
      rate: a.couponRate,
      frequency: a.couponFrequency,
      gross,
      withheld: round(toDecimalString(dec(gross).times(dec(withholdingRate(a)))), 2),
    };
  }, [f.type, f.asset, f.date, holding.data]);
  useEffect(() => {
    if (scheduled && !f.incomeTouched) {
      setF((s) => ({
        ...s,
        gross: toInputText(scheduled.gross),
        withheld: toInputText(scheduled.withheld),
      }));
    }
  }, [scheduled, f.incomeTouched]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const isBond = f.asset?.type === "bond";
  const foreign = usesFx && f.currency !== "EUR";

  const parsed = {
    quantity: parseUserDecimal(f.quantity, { groupThousands: true }),
    price: parseUserDecimal(f.price),
    fees: f.fees.trim() === "" ? "0" : parseUserDecimal(f.fees),
    fxRate: foreign ? parseUserDecimal(f.fxRate) : "1",
    accrued: isBond && f.accrued.trim() !== "" ? parseUserDecimal(f.accrued) : null,
    gross: parseUserDecimal(f.gross),
    withheld: f.withheld.trim() === "" ? "0" : parseUserDecimal(f.withheld),
    splitNew: parseUserDecimal(f.splitNew),
    splitOld: parseUserDecimal(f.splitOld),
    amount: parseUserDecimal(f.amount),
  };
  const positive = (v: string | null) => v !== null && dec(v).greaterThan(0);
  const nonNegative = (v: string | null) => v !== null && !dec(v).isNegative();
  const trade = isTrade(f.type);
  const income = isIncome(f.type);
  const invalid = {
    asset: f.type !== "tax" && !f.asset,
    assetKind:
      !!f.asset &&
      ((f.type === "coupon" && !isBond) ||
        (f.type === "redemption" && !isBond) ||
        ((f.type === "dividend" || f.type === "split") && isBond)),
    portfolio: f.portfolioId === null,
    date: !f.date || f.date > today(),
    quantity: trade && !positive(parsed.quantity),
    price: trade && !nonNegative(parsed.price),
    fees: trade && !nonNegative(parsed.fees),
    fxRate: usesFx && !positive(parsed.fxRate),
    accrued: trade && isBond && f.accrued.trim() !== "" && !nonNegative(parsed.accrued),
    gross: income && !positive(parsed.gross),
    withheld:
      income &&
      (!nonNegative(parsed.withheld) ||
        (positive(parsed.gross) &&
          dec(parsed.withheld ?? "0").greaterThan(dec(parsed.gross ?? "0")))),
    splitNew: f.type === "split" && !positive(parsed.splitNew),
    splitOld:
      f.type === "split" &&
      (!positive(parsed.splitOld) ||
        (positive(parsed.splitNew) &&
          dec(parsed.splitNew ?? "0").equals(dec(parsed.splitOld ?? "0")))),
    amount: f.type === "tax" && (parsed.amount === null || dec(parsed.amount).isZero()),
  };
  const hasErrors = Object.values(invalid).some(Boolean);

  // Live summary of a trade (domain.md): gross = q × p × f / x; fees in EUR; accrued at the rate.
  const tradeSummary = useMemo(() => {
    if (!trade || !parsed.quantity || !parsed.price || !parsed.fxRate || invalid.fxRate) {
      return null;
    }
    const factor = dec(isBond ? "0.01" : "1");
    const grossCcy = dec(parsed.quantity).times(dec(parsed.price)).times(factor);
    const gross = grossCcy.div(dec(parsed.fxRate));
    const fees = dec(parsed.fees ?? "0");
    const accrued = parsed.accrued ? dec(parsed.accrued).div(dec(parsed.fxRate)) : dec("0");
    const total =
      f.type === "buy" ? gross.plus(fees).plus(accrued) : gross.minus(fees).plus(accrued);
    return {
      grossCcy: toDecimalString(grossCcy),
      gross: toDecimalString(gross),
      fees: toDecimalString(fees),
      accrued: toDecimalString(accrued),
      total: toDecimalString(total),
    };
  }, [
    trade,
    parsed.quantity,
    parsed.price,
    parsed.fxRate,
    parsed.fees,
    parsed.accrued,
    isBond,
    f.type,
    invalid.fxRate,
  ]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors || f.portfolioId === null) return;
    const common = {
      portfolioId: f.portfolioId,
      date: f.date,
      broker: f.broker.trim() || null,
      note: f.note.trim() || null,
    };
    let body: MovementBody;
    if (f.type === "tax") {
      body = {
        ...common,
        type: "tax",
        assetId: f.asset?.id ?? null,
        taxKind: f.taxKind,
        amount: parsed.amount as string,
      };
    } else if (!f.asset) {
      return;
    } else if (f.type === "split") {
      body = {
        ...common,
        type: "split",
        assetId: f.asset.id,
        splitNew: parsed.splitNew as string,
        splitOld: parsed.splitOld as string,
      };
    } else if (f.type === "dividend" || f.type === "coupon") {
      body = {
        ...common,
        type: f.type,
        assetId: f.asset.id,
        grossAmount: parsed.gross as string,
        taxWithheld: parsed.withheld as string,
        currency: f.currency,
        fxRate: parsed.fxRate as string,
      };
    } else {
      body = {
        ...common,
        type: f.type,
        assetId: f.asset.id,
        quantity: parsed.quantity as string,
        price: parsed.price as string,
        fees: parsed.fees as string,
        currency: f.currency,
        fxRate: parsed.fxRate as string,
        accruedInterest: parsed.accrued,
      };
    }
    // The link follows the save (the movement API takes no links): only when it must change.
    const planId = plan.planId;
    const want = linkable && linkOn;
    linkMovement.reset();
    save.mutate(
      { id: editId, body },
      {
        onSuccess: async (m) => {
          const done = () => navigate(`/portafogli/${m.portfolioId}`, { replace: true });
          if (planId === null || !linkable || m.planIds.includes(planId) === want) return done();
          try {
            await linkMovement.mutateAsync({ planId, movementId: m.id, linked: want });
            done();
          } catch (e) {
            // The movement is saved: a new one goes on as an edit, so saving again changes it.
            if (editId === null) {
              const failure: LinkFailure =
                e instanceof ApiFailure
                  ? { status: e.status, error: e.code, details: e.details }
                  : { status: 0, error: "request_failed", details: {} };
              navigate(`/movimenti/${m.id}`, { replace: true, state: { linkFailure: failure } });
            }
          }
        },
      },
    );
  };

  const locked = offline || loaded === "stored";
  const show = (k: keyof typeof invalid) => submitted && invalid[k];
  const typeLabel = t(`movement.types.${f.type}`);
  const title = editId
    ? t("movement.editTitle", { type: typeLabel })
    : t("movement.newTitle", { type: typeLabel });

  if (editId && existing.error && !existing.data && !loaded) {
    return (
      <>
        <TopBar title={t("movement.notFoundTitle")} hideNew />
        <section className="card empty">
          <ErrorAlert error={existing.error} />
          <button type="button" className="btn" onClick={() => navigate("/movimenti")}>
            {t("movements.backToList")}
          </button>
        </section>
      </>
    );
  }
  if (editId && !loaded) {
    return <TopBar title={t("movement.editTitle", { type: "" })} hideNew />;
  }
  if (portfolios.data && portfolios.data.length === 0) {
    return (
      <>
        <TopBar title={t("movement.new")} hideNew />
        <section className="card empty">
          <p style={{ margin: 0 }}>{t("movement.needPortfolio")}</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate("/portafogli")}>
            {t("portfolios.create")}
          </button>
        </section>
      </>
    );
  }

  const unit = (u: string) => <span className="unit">{u}</span>;
  const picker = f.type === "redemption" ? [...PICKER, "redemption" as const] : PICKER;

  /** A numeric input with an optional unit, hint and error. */
  const numberField = (o: {
    id: string;
    label: string;
    value: string;
    onChange: (v: string) => void;
    unit?: string;
    hint?: ReactNode;
    error?: keyof typeof invalid;
    errorText?: string;
    placeholder?: string;
  }) => (
    <div className="field">
      <label htmlFor={o.id}>{o.label}</label>
      <div className={o.unit ? "input-unit" : undefined}>
        <input
          id={o.id}
          className="input-field num"
          inputMode="decimal"
          value={o.value}
          placeholder={o.placeholder}
          aria-invalid={o.error ? show(o.error) : undefined}
          onChange={(e) => o.onChange(e.target.value)}
        />
        {o.unit && unit(o.unit)}
      </div>
      {o.hint && <span className="hint">{o.hint}</span>}
      {o.error && show(o.error) && (
        <span className="field-error">{o.errorText ?? t("movement.errors.number")}</span>
      )}
    </div>
  );

  const fxField = foreign && (
    <div className="field">
      <label htmlFor="fx">{t("movement.fxRate", { currency: f.currency })}</label>
      <input
        id="fx"
        className="input-field num"
        inputMode="decimal"
        value={f.fxRate}
        aria-invalid={show("fxRate")}
        onChange={(e) => setF((s) => ({ ...s, fxRate: e.target.value, fxTouched: true }))}
      />
      <span className="hint">
        {t("movement.fxHint", { currency: f.currency })}
        {fx.data && !f.fxTouched ? ` ${t("movement.fxFromEcb", { date: fx.data.date })}` : ""}
      </span>
      {show("fxRate") && <span className="field-error">{t("movement.errors.positive")}</span>}
    </div>
  );

  let fields: ReactNode = null;
  let summary: ReactNode = <div className="faint">{t("movement.summaryEmpty")}</div>;

  if (trade) {
    fields = (
      <>
        {numberField({
          id: "quantity",
          label: isBond ? t("movement.nominal") : t("movement.quantity"),
          value: f.quantity,
          onChange: (v) => set("quantity", v),
          ...(isBond ? { unit: f.currency } : {}),
          error: "quantity",
          errorText: t("movement.errors.positive"),
        })}
        {numberField({
          id: "price",
          label: isBond ? t("movement.price") : t("movement.unitPrice"),
          value: f.price,
          onChange: (v) => set("price", v),
          unit: isBond ? t("movement.percentOfNominal") : f.currency,
          error: "price",
        })}
        {fxField}
        {isBond &&
          numberField({
            id: "accrued",
            label: f.type === "buy" ? t("movement.accruedPaid") : t("movement.accruedReceived"),
            value: f.accrued,
            onChange: (v) => set("accrued", v),
            unit: f.currency,
            hint: t("movement.accruedHint"),
            error: "accrued",
          })}
        {numberField({
          id: "fees",
          label: t("movement.fees"),
          value: f.fees,
          onChange: (v) => set("fees", v),
          unit: "€",
          hint: t("movement.feesHint"),
          error: "fees",
          placeholder: "0",
        })}
      </>
    );
    if (tradeSummary) {
      summary = (
        <>
          <div className="summary-row">
            <span className="muted">{isBond ? t("movement.grossClean") : t("movement.gross")}</span>
            <span className="num">
              {foreign ? `${formatNumber(tradeSummary.grossCcy, 2, 2)} ${f.currency} → ` : ""}
              {formatEuro(tradeSummary.gross)}
            </span>
          </div>
          {isBond && (
            <div className="summary-row">
              <span className="muted">{t("movement.accrued")}</span>
              <span className="num">{formatEuro(tradeSummary.accrued)}</span>
            </div>
          )}
          <div className="summary-row">
            <span className="muted">{t("movement.fees")}</span>
            <span className="num">{formatEuro(tradeSummary.fees)}</span>
          </div>
          <div className="summary-row total">
            <span>{f.type === "buy" ? t("movement.totalPaid") : t("movement.totalReceived")}</span>
            <span className="num">{formatEuro(tradeSummary.total)}</span>
          </div>
        </>
      );
    }
  } else if (income) {
    fields = (
      <>
        {numberField({
          id: "gross",
          label: t("movement.grossAmount"),
          value: f.gross,
          onChange: (v) => setF((s) => ({ ...s, gross: v, incomeTouched: true })),
          unit: f.currency,
          hint: scheduled
            ? t("movement.couponFromSchedule", {
                nominal: formatQuantity(scheduled.nominal),
                rate: formatNumber(scheduled.rate, 0, 4),
                frequency: scheduled.frequency,
              })
            : undefined,
          error: "gross",
          errorText: t("movement.errors.positive"),
        })}
        {numberField({
          id: "withheld",
          label: t("movement.taxWithheld"),
          value: f.withheld,
          onChange: (v) => setF((s) => ({ ...s, withheld: v, incomeTouched: true })),
          unit: f.currency,
          hint:
            f.type === "coupon"
              ? t("movement.withheldHintCoupon")
              : t("movement.withheldHintDividend"),
          error: "withheld",
          errorText: t("movement.errors.withheld"),
          placeholder: "0",
        })}
        {fxField}
      </>
    );
    if (positive(parsed.gross) && parsed.withheld && positive(parsed.fxRate)) {
      const x = dec(parsed.fxRate ?? "1");
      const net = dec(parsed.gross ?? "0").minus(dec(parsed.withheld));
      summary = (
        <>
          {foreign && (
            <div className="summary-row">
              <span className="muted">{t("movement.netInCurrency")}</span>
              <span className="num">
                {formatNumber(toDecimalString(net), 2, 2)} {f.currency}
              </span>
            </div>
          )}
          <div className="summary-row total">
            <span>{t("movement.netReceived")}</span>
            <span className="num gain">{formatEuro(toDecimalString(net.div(x)))}</span>
          </div>
        </>
      );
    }
  } else if (f.type === "split") {
    fields = (
      <>
        {numberField({
          id: "splitNew",
          label: t("movement.splitNew"),
          value: f.splitNew,
          onChange: (v) => set("splitNew", v),
          error: "splitNew",
          errorText: t("movement.errors.positive"),
        })}
        {numberField({
          id: "splitOld",
          label: t("movement.splitOld"),
          value: f.splitOld,
          onChange: (v) => set("splitOld", v),
          hint: t("movement.splitHint"),
          error: "splitOld",
          errorText: t("movement.errors.splitRatio"),
        })}
      </>
    );
    const h = holding.data;
    if (h && dec(h.quantity).isZero()) {
      summary = <div className="faint">{t("movement.splitNothingHeld")}</div>;
    } else if (h && positive(parsed.splitNew) && positive(parsed.splitOld)) {
      const ratio = dec(parsed.splitNew ?? "1").div(dec(parsed.splitOld ?? "1"));
      const currency = "EUR";
      summary = (
        <>
          <div className="summary-row">
            <span className="muted">{t("movement.quantity")}</span>
            <span className="num">
              {formatQuantity(h.quantity)} →{" "}
              {formatQuantity(toDecimalString(dec(h.quantity).times(ratio)))}
            </span>
          </div>
          <div className="summary-row">
            <span className="muted">{t("movement.averagePrice")}</span>
            <span className="num">
              {formatPrice(h.averagePrice, currency)} →{" "}
              {formatPrice(toDecimalString(dec(h.averagePrice).div(ratio)), currency)}
            </span>
          </div>
          <div className="summary-row">
            <span className="muted">{t("movement.totalCost")}</span>
            <span className="num">{t("movement.unchanged")}</span>
          </div>
        </>
      );
    }
  } else {
    fields = (
      <>
        <div className="field">
          <label htmlFor="taxKind">{t("movement.taxKind")}</label>
          <select
            id="taxKind"
            className="input-field"
            value={f.taxKind}
            onChange={(e) => set("taxKind", e.target.value as TaxKind)}
          >
            {TAX_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`movement.taxKinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        {numberField({
          id: "amount",
          label: t("movement.amount"),
          value: f.amount,
          onChange: (v) => set("amount", v),
          unit: "€",
          hint: t("movement.amountHint"),
          error: "amount",
          errorText: t("movement.errors.nonZero"),
        })}
      </>
    );
    if (parsed.amount && !dec(parsed.amount).isZero()) {
      summary = (
        <div className="summary-row total">
          <span>{t("movement.taxRegister")}</span>
          <span className="num loss">
            {formatSignedEuro(toDecimalString(dec(parsed.amount).negated()))}
          </span>
        </div>
      );
    }
  }

  const assetKindError =
    f.type === "coupon" || f.type === "redemption"
      ? t("movement.errors.needsBond")
      : t("movement.errors.notBond");

  return (
    <>
      <TopBar title={title} hideNew />
      <form className="card form" onSubmit={submit} noValidate>
        <Editing disabled={loaded === "stored"}>
          <nav className="type-picker" aria-label={t("movement.typeLabel")}>
            {picker.map((ty) => (
              <button
                type="button"
                key={ty}
                className="btn"
                aria-current={f.type === ty}
                style={
                  f.type === ty
                    ? {
                        background: "var(--primary)",
                        color: "var(--on-primary)",
                        borderColor: "var(--primary)",
                      }
                    : undefined
                }
                onClick={() => set("type", ty)}
              >
                {t(`movement.types.${ty}`)}
              </button>
            ))}
          </nav>
          {existing.data?.generated && <p className="hint">{t("movement.generatedHint")}</p>}
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="asset">
                {f.type === "tax" ? t("movement.assetOptional") : t("movement.asset")}
              </label>
              <AssetPicker
                id="asset"
                value={f.asset}
                invalid={show("asset") || show("assetKind")}
                onChange={(asset) =>
                  setF((s) => ({
                    ...s,
                    asset,
                    currency: asset?.currency ?? "EUR",
                    // A foreign currency needs its own rate: empty until the ECB rate arrives or is typed.
                    fxRate: (asset?.currency ?? "EUR") === "EUR" ? "1" : "",
                    fxTouched: false,
                    incomeTouched: false,
                    accrued: asset?.type === "bond" ? s.accrued : "",
                  }))
                }
              />
              {f.type === "tax" && f.asset && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ alignSelf: "flex-start" }}
                  onClick={() => set("asset", null)}
                >
                  {t("movement.clearAsset")}
                </button>
              )}
              {f.type === "tax" && !f.asset && (
                <span className="hint">{t("movement.noAssetHint")}</span>
              )}
              {show("asset") && <span className="field-error">{t("movement.errors.asset")}</span>}
              {show("assetKind") && <span className="field-error">{assetKindError}</span>}
            </div>
            <div className="field">
              <label htmlFor="date">{t("movement.date")}</label>
              <input
                id="date"
                type="date"
                className="input-field"
                value={f.date}
                max={today()}
                aria-invalid={show("date")}
                onChange={(e) => set("date", e.target.value)}
              />
              {show("date") && <span className="field-error">{t("movement.errors.date")}</span>}
            </div>
            <div className="field">
              <label htmlFor="portfolio">{t("movement.portfolio")}</label>
              <select
                id="portfolio"
                className="input-field"
                value={f.portfolioId ?? ""}
                onChange={(e) => set("portfolioId", Number(e.target.value))}
              >
                {portfolios.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {fields}
            <div className="field">
              <label htmlFor="broker">{t("movement.broker")}</label>
              <input
                id="broker"
                className="input-field"
                list="brokers"
                value={f.broker}
                maxLength={60}
                onChange={(e) => set("broker", e.target.value)}
              />
              <datalist id="brokers">
                {brokers.data?.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
              <span className="hint">{t("movement.brokerHint")}</span>
            </div>
            {linkable && (
              <div className="field full">
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={linkOn}
                    checked={linkOn}
                    onChange={(e) => setLinkChoice({ key: linkKey, on: e.target.checked })}
                  />
                  {t("planLink.switch")}
                </label>
                <span className="hint">{t("planLink.switchHint")}</span>
              </div>
            )}
            <div className="field full">
              <label htmlFor="note">{t("movement.note")}</label>
              <input
                id="note"
                className="input-field"
                value={f.note}
                maxLength={500}
                onChange={(e) => set("note", e.target.value)}
              />
            </div>
          </div>
          <div className="summary" aria-live="polite">
            {summary}
            {!keepsLinks && <div className="hint">{t("planLink.dropped")}</div>}
          </div>
        </Editing>
        {loaded === "stored" && !offline && <ErrorAlert error={existing.error} />}
        <ErrorAlert error={save.error} />
        {(linkMovement.error || (linkFailure && !save.isSuccess)) && (
          <div className="alert" role="alert">
            {t("planLink.linkFailed", { reason: errorMessage(linkMovement.error ?? linkFailure) })}
          </div>
        )}
        <div className="form-actions">
          {editId && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ marginRight: "auto" }}
              disabled={locked}
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="trash" />
              {t("common.delete")}
            </button>
          )}
          <button type="button" className="btn" onClick={goBack}>
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={locked || save.isPending || linkMovement.isPending}
          >
            {t("common.save")}
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={confirmDelete}
        title={t("movement.deleteTitle")}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending}
        onCancel={() => {
          setConfirmDelete(false);
          remove.reset();
        }}
        onConfirm={() =>
          editId !== null &&
          remove.mutate(editId, {
            onSuccess: () => {
              setConfirmDelete(false);
              navigate(`/portafogli/${f.portfolioId ?? ""}`, { replace: true });
            },
          })
        }
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {existing.data?.generated
              ? t("movement.deleteGeneratedBody")
              : t("movement.deleteBody")}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
