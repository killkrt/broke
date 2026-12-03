import { useLocation, useNavigate } from "react-router";

/** The page above, for when there is no history to go back to (the app was opened right here). */
function parentOf(pathname: string): string {
  if (pathname.startsWith("/movimenti/")) return "/movimenti";
  if (pathname.startsWith("/liquidita/")) return "/liquidita";
  if (["/allocazione", "/calendario", "/tasse"].includes(pathname)) return "/analisi";
  if (pathname === "/importa") return "/movimenti";
  const portfolio = /^\/portafogli\/\d+(?=\/)/.exec(pathname);
  if (portfolio) return portfolio[0];
  return "/";
}

export function useGoBack(): () => void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return () => {
    // React Router numbers its history entries.
    const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (index > 0) navigate(-1);
    else navigate(parentOf(pathname), { replace: true });
  };
}
