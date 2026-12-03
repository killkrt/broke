import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./i18n/index.ts";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/plan.css";
import { App } from "./App.tsx";
import { ApiFailure } from "./api/client.ts";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { installed } from "./installed.ts";
import { applyLanguage, deviceLanguage } from "./language.ts";
import { keepOffline } from "./offline/keep.ts";
import { reloadIfReachable, startWorker } from "./worker.ts";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

// A part of the app asked for late, after the server has moved to another version.
window.addEventListener("vite:preloadError", () => void reloadIfReachable());
void startWorker();
document.documentElement.classList.toggle("installed", installed);
applyLanguage(deviceLanguage());

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      // No answer at all: the next refresh will tell.
      retry: (count, error) => count < 1 && !(error instanceof ApiFailure && error.status === 0),
      // The browser's idea of being connected says nothing about the server (offline/connection.ts).
      networkMode: "always",
    },
    mutations: { networkMode: "always" },
  },
});

await keepOffline(queryClient);

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
