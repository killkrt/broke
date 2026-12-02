import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { startOver } from "../worker.ts";

function Broken() {
  const { t } = useTranslation();
  return (
    <div className="splash">
      <div className="empty" style={{ justifyItems: "center" }}>
        <p>{t("errors.page")}</p>
        <button type="button" className="btn btn-primary" onClick={() => void startOver()}>
          {t("errors.reload")}
        </button>
      </div>
    </div>
  );
}

/** A page that fails to draw says so instead of leaving an empty window. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <Broken /> : this.props.children;
  }
}
