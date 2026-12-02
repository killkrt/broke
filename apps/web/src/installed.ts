/**
 * Whether this is the app on the Home Screen rather than a page in a browser (D27). iOS also says
 * so with `navigator.standalone`, from before the display modes existed.
 */
export const installed: boolean =
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true);
