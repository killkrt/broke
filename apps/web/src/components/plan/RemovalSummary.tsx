import { useTranslation } from "react-i18next";

/**
 * The body of the confirmation before saving a plan that takes securities or classes out
 * (design.md "Plan form"): which are retired (they have linked movements: kept at 0% with their
 * purchases and history) and which are removed.
 */
export function RemovalSummary(props: {
  retired: readonly string[];
  removed: readonly string[];
  retiredClasses: readonly string[];
  removedClasses: readonly string[];
}) {
  const { t } = useTranslation();
  const block = (title: string, text: string, names: readonly string[], kind: string) =>
    names.length === 0 ? null : (
      <div className={`plan-removal plan-removal-${kind}`}>
        <h3>{title}</h3>
        <p className="muted">{text}</p>
        <ul>
          {names.map((n, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, the list is static
            <li key={i}>{n}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="stack" style={{ gap: 12 }}>
      {block(
        t("planForm.confirm.retiredTitle", { count: props.retired.length }),
        t("planForm.confirm.retiredText"),
        props.retired,
        "retired",
      )}
      {block(
        t("planForm.confirm.removedTitle", { count: props.removed.length }),
        t("planForm.confirm.removedText"),
        props.removed,
        "removed",
      )}
      {block(
        t("planForm.confirm.retiredClassesTitle", { count: props.retiredClasses.length }),
        t("planForm.confirm.retiredClassesText"),
        props.retiredClasses,
        "retired-classes",
      )}
      {block(
        t("planForm.confirm.removedClassesTitle", { count: props.removedClasses.length }),
        t("planForm.confirm.removedClassesText"),
        props.removedClasses,
        "removed-classes",
      )}
    </div>
  );
}
