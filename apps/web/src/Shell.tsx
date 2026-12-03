import { type ReactNode, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from "react-router";
import { ConnectionNotice } from "./components/ConnectionNotice.tsx";
import { EditLink } from "./components/Editing.tsx";
import { UpdateNotice } from "./components/UpdateNotice.tsx";
import { useGoBack } from "./components/useGoBack.ts";
import { Icon, type IconName } from "./icons.tsx";
import { useOffline } from "./offline/connection.ts";
import { usePortfolios } from "./queries.ts";

function NavItem(props: {
  to: string;
  icon?: IconName;
  end?: boolean;
  sub?: boolean;
  children: ReactNode;
}) {
  return (
    <NavLink
      to={props.to}
      end={props.end ?? false}
      className={`nav-item${props.sub ? " nav-sub" : ""}`}
    >
      {props.icon && <Icon name={props.icon} />}
      <span>{props.children}</span>
    </NavLink>
  );
}

/** App frame: sidebar on desktop and iPad, tab bar and floating add button on phone (design.md, Navigation). */
export function Shell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const portfolios = usePortfolios();
  const offline = useOffline();
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  // A new page starts from its top; going back, the browser finds the place it left.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page changes
  useEffect(() => {
    if (navigation === "PUSH") window.scrollTo(0, 0);
  }, [pathname, navigation]);
  // The add button would cover the fields; Liquidità has its own actions (design.md).
  const inForm =
    pathname.startsWith("/movimenti/") ||
    pathname === "/importa" ||
    pathname.startsWith("/liquidita");
  const inAnalysis = ["/analisi", "/allocazione", "/statistiche", "/calendario", "/tasse"].includes(
    pathname,
  );

  return (
    <div className="shell">
      <nav className="sidebar" aria-label={t("nav.label")}>
        <div className="logo">{t("app.name")}</div>
        <NavItem to="/" icon="overview" end>
          {t("nav.total")}
        </NavItem>
        <div className="nav-section">{t("nav.portfolios")}</div>
        {portfolios.data?.map((p) => (
          <NavItem key={p.id} to={`/portafogli/${p.id}`} sub>
            {p.name}
          </NavItem>
        ))}
        <NavItem to="/portafogli" icon="wallet" end>
          {t("nav.managePortfolios")}
        </NavItem>
        <div className="nav-section" />
        <NavItem to="/liquidita" icon="cash">
          {t("nav.cash")}
        </NavItem>
        <NavItem to="/movimenti" icon="list">
          {t("nav.movements")}
        </NavItem>
        <NavItem to="/allocazione" icon="pie">
          {t("nav.allocation")}
        </NavItem>
        <NavItem to="/statistiche" icon="stats">
          {t("nav.statistics")}
        </NavItem>
        <NavItem to="/calendario" icon="calendar">
          {t("nav.calendar")}
        </NavItem>
        <NavItem to="/tasse" icon="receipt">
          {t("nav.taxes")}
        </NavItem>
        <NavItem to="/importa" icon="upload">
          {t("nav.import")}
        </NavItem>
        <div className="sidebar-foot">
          <NavItem to="/impostazioni" icon="settings">
            {t("nav.settings")}
          </NavItem>
        </div>
      </nav>
      <main className="main">
        <ConnectionNotice />
        <UpdateNotice />
        <Outlet />
      </main>
      {!inForm && (
        <button
          type="button"
          className="fab"
          aria-label={t("movement.new")}
          title={offline ? t("connection.readOnly") : undefined}
          disabled={offline}
          onClick={() => navigate("/movimenti/nuovo")}
        >
          <Icon name="plus" />
        </button>
      )}
      <nav className="tabbar" aria-label={t("nav.label")}>
        <NavLink to="/" end>
          <Icon name="wallet" />
          {t("nav.portfoliosShort")}
        </NavLink>
        <NavLink to="/liquidita">
          <Icon name="cash" />
          {t("nav.cash")}
        </NavLink>
        <NavLink to="/movimenti">
          <Icon name="list" />
          {t("nav.movements")}
        </NavLink>
        <Link to="/analisi" aria-current={inAnalysis ? "page" : undefined}>
          <Icon name="pie" />
          {t("nav.analysis")}
        </Link>
        <NavLink to="/impostazioni">
          <Icon name="settings" />
          {t("nav.settings")}
        </NavLink>
      </nav>
    </div>
  );
}

/** Pages reached from another one, and those that are so only where there is no sidebar. */
function backClass(pathname: string): string | null {
  if (
    pathname.startsWith("/posizioni/") ||
    pathname.startsWith("/movimenti/") ||
    pathname.startsWith("/liquidita/")
  ) {
    return "";
  }
  return [
    "/portafogli",
    "/allocazione",
    "/statistiche",
    "/calendario",
    "/tasse",
    "/importa",
  ].includes(pathname)
    ? " show-phone"
    : null;
}

/** Page title row with the primary "Movimento" button (design.md, top bar). */
export function TopBar(props: { title: string; children?: ReactNode; hideNew?: boolean }) {
  const { t } = useTranslation();
  const goBack = useGoBack();
  const back = backClass(useLocation().pathname);
  return (
    <header className="topbar">
      {back !== null && (
        <button
          type="button"
          className={`icon-btn back-btn${back}`}
          aria-label={t("nav.back")}
          onClick={goBack}
        >
          <Icon name="back" />
        </button>
      )}
      <h1>{props.title}</h1>
      <div className="spacer" />
      {props.children}
      {!props.hideNew && (
        <EditLink to="/movimenti/nuovo" className="btn btn-primary hide-phone">
          <Icon name="plus" />
          {t("movement.newShort")}
        </EditLink>
      )}
    </header>
  );
}
