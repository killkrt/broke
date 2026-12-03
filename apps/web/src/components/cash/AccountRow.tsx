import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CashAccount } from "../../cashQueries.ts";
import { formatEuro } from "../../format.ts";
import { Icon } from "../../icons.tsx";

/** The locked part of a bar of locked and available; nothing available when the locks exceed the balance. */
export function lockedShare(locked: string, available: string): number {
  const l = Math.max(Number(locked), 0);
  const a = Math.max(Number(available), 0);
  return l + a === 0 ? 0 : (l / (l + a)) * 100;
}

/** Locked and available side by side, each in its own colour (design.md "Cash account row"). */
export function LockedBar(props: { locked: string; available: string; big?: boolean }) {
  const l = lockedShare(props.locked, props.available);
  const empty = Number(props.locked) <= 0 && Number(props.available) <= 0;
  return (
    <div className={props.big ? "cash-bar cash-bar-big" : "cash-bar"} aria-hidden="true">
      {!empty && l > 0 && <span className="locked" style={{ width: `${l}%` }} />}
      {!empty && l < 100 && <span className="free" style={{ width: `${100 - l}%` }} />}
    </div>
  );
}

/** The colour of a part of the bar, before its label. */
export function Swatch({ part }: { part: "locked" | "free" }) {
  return <i className={`swatch ${part}`} aria-hidden="true" />;
}

/** "Scoperto di 600,00 €": the part of the locks the balance does not cover (design.md). */
export function ShortNote({ amount }: { amount: string }) {
  const { t } = useTranslation();
  return (
    <span className="loss short-note">
      <Icon name="warn" />
      {t("cash.short", { amount: formatEuro(amount) })}
    </span>
  );
}

/** Cash account row (design.md "Components"): balance, and a bar split into locked and available. */
export function AccountRow({ account }: { account: CashAccount }) {
  const { t } = useTranslation();
  const locked = Number(account.locked) > 0;
  return (
    <Link className="cash-row" to={`/liquidita/conti/${account.id}`}>
      <div className="cash-row-head">
        <span className="asset-name">{account.name}</span>
        <span className="num">{formatEuro(account.balance)}</span>
      </div>
      <LockedBar locked={account.locked} available={account.available} />
      <div className="cash-row-foot">
        <span className="faint">
          {locked && (
            <>
              <Swatch part="locked" />
              {t("cash.lockedAmount", { amount: formatEuro(account.locked) })}
            </>
          )}
        </span>
        {account.short ? (
          <ShortNote amount={account.short} />
        ) : (
          <span className="faint">
            <Swatch part="free" />
            {t("cash.availableAmount", { amount: formatEuro(account.available) })}
          </span>
        )}
      </div>
    </Link>
  );
}
