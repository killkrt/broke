import type { ReactNode } from "react";

/** Text buttons, one selected (design.md "Components"). */
export function Segmented<T extends string>(props: {
  label: string;
  options: readonly T[];
  value: T;
  text: (option: T) => string;
  /** What an option shows, as the browser's tooltip on pointing at it. */
  hint?: (option: T) => string;
  onChange: (option: T) => void;
  children?: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would need a legend; the group is labelled.
    <div className="segmented" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={props.value === o}
          title={props.hint?.(o)}
          onClick={() => props.onChange(o)}
        >
          {props.text(o)}
        </button>
      ))}
      {props.children}
    </div>
  );
}
