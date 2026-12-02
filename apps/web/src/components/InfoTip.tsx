import { useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Icon } from "../icons.tsx";

const WIDTH = 320;
const MARGIN = 12;
const GAP = 8;

/**
 * The (i) next to a figure: press it to read what the figure means. The browser closes it (press
 * elsewhere, Esc, another one opened) and keeps it above everything.
 */
export function InfoTip(props: { label: string; text: string }) {
  const { t } = useTranslation();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  /** The text is there before the popover shows; it appears once it is in place. */
  const [filled, setFilled] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = tip.current;
    const b = button.current;
    if (!open || !el || !b) return;
    const at = b.getBoundingClientRect();
    const width = Math.min(WIDTH, window.innerWidth - 2 * MARGIN);
    el.style.width = `${width}px`;
    const left = at.left + at.width / 2 - width / 2;
    el.style.left = `${Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN))}px`;
    // Below the button, or above when there is no room.
    const below = at.bottom + GAP;
    const fits = below + el.offsetHeight + MARGIN <= window.innerHeight;
    el.style.top = `${fits ? below : Math.max(MARGIN, at.top - GAP - el.offsetHeight)}px`;
    el.style.visibility = "visible";
    // It would stay behind while the page moves under it.
    const close = () => el.hidePopover();
    window.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="info-btn"
        aria-label={t("overview.about", { name: props.label })}
        aria-expanded={open}
        popoverTarget={id}
      >
        <Icon name="info" />
      </button>
      <div
        ref={tip}
        id={id}
        popover="auto"
        role="note"
        className="info-tip"
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          e.currentTarget.style.visibility = "hidden";
          flushSync(() => setFilled(true));
        }}
        onToggle={(e) => {
          const isOpen = e.newState === "open";
          setOpen(isOpen);
          if (!isOpen) setFilled(false);
        }}
      >
        {filled && (
          <>
            <strong>{props.label}</strong>
            {props.text.split("\n").map((line) => (
              <p key={line}>{line}</p>
            ))}
          </>
        )}
      </div>
    </>
  );
}
