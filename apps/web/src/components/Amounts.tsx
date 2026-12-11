import { useTranslation } from "react-i18next";
import { formatSignedEuro, formatSignedPercent, isGain, splitEuro } from "../format.ts";
import { Icon } from "../icons.tsx";

/** Headline value: integer part large, ",dd €" at half size (design.md typography). */
export function BigValue({ value }: { value: string }) {
  const { int, rest } = splitEuro(value);
  return (
    <span className="value-big num">
      {int}
      <span className="dec">{rest}</span>
    </span>
  );
}

/**
 * Signed amount with sign, arrow and colour: never colour alone (design.md). Without a percent
 * (none given, or null: it does not exist), the amount alone.
 */
export function Delta(props: { amount: string; percent?: string | null; suffix?: string }) {
  const { t } = useTranslation();
  const up = isGain(props.amount);
  return (
    <span className={`delta num ${up ? "gain" : "loss"}`}>
      <Icon name={up ? "up" : "down"} />
      <span className="visually-hidden">{up ? t("amounts.up") : t("amounts.down")}</span>
      {formatSignedEuro(props.amount)}
      {props.percent != null && ` (${formatSignedPercent(props.percent)})`}
      {props.suffix}
    </span>
  );
}
