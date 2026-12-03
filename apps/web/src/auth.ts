import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiFailure, api, type Schemas, unwrap } from "./api/client.ts";
import { languageChosenHere } from "./language.ts";
import { isOffline } from "./offline/connection.ts";

export const ME_KEY = ["me"] as const;

/**
 * Signed out without the server knowing. The browser still has the cookie, which only the server
 * can remove: until then whoever opens the app is not signed in.
 */
const PENDING = "broke.signed-out";
const WAIT = 10_000;

export const signedOutHere = {
  get: () => {
    try {
      return localStorage.getItem(PENDING) !== null;
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(PENDING, "1");
      else localStorage.removeItem(PENDING);
    } catch {
      // Storage may be unavailable (private browsing).
    }
  },
};

let signingOut: Promise<void> | null = null;

/** Ends the session on the server; only one request at a time. */
function signOut(): Promise<void> {
  signingOut ??= unwrap(api.POST("/api/auth/logout", { signal: AbortSignal.timeout(WAIT) }))
    .catch((e) => {
      // No session: already signed out.
      if (!(e instanceof ApiFailure && e.status === 401)) throw e;
    })
    .then(() => {
      signedOutHere.set(false);
      // Filters and selections of this user's lists (useSessionState).
      try {
        sessionStorage.clear();
      } catch {
        // Storage unavailable: nothing was kept.
      }
    })
    .finally(() => {
      signingOut = null;
    });
  return signingOut;
}

/** The signed-in user, or null when there is no valid session. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<Schemas["CurrentUser"] | null> => {
      try {
        if (signedOutHere.get()) {
          await signOut();
          return null;
        }
        return await unwrap(api.GET("/api/auth/me", { signal: AbortSignal.timeout(WAIT) }));
      } catch (e) {
        if (signedOutHere.get()) return null;
        if (e instanceof ApiFailure && e.code === "unauthenticated") return null;
        throw e;
      }
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { username: string; password: string }) => {
      // Its answer removes the cookie: it must not come after the new one.
      await signingOut?.catch(() => {});
      return unwrap(api.POST("/api/auth/login", { body: { ...body, client: "web" } }));
    },
    onSuccess: async (data) => {
      // An answer of before signing in would sign out.
      await client.cancelQueries({ queryKey: ME_KEY });
      signedOutHere.set(false);
      // Drop another user's cached data, but keep the "me" query: its observer must see the update.
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
      client.setQueryData(ME_KEY, data.user);
    },
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    // Here and now, whatever happens to the request: the app may be closed before it is answered.
    onMutate: async () => {
      signedOutHere.set(true);
      await client.cancelQueries({ queryKey: ME_KEY });
      client.setQueryData(ME_KEY, null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
    },
    mutationFn: async () => {
      if (!isOffline()) await signOut();
    },
  });
}

export function useUpdateMe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { displayName?: string; language?: Schemas["CurrentUser"]["language"] }) =>
      unwrap(api.PATCH("/api/auth/me", { body })),
    onSuccess: (user, body) => {
      if (body.language !== undefined) languageChosenHere(body.language);
      client.setQueryData(ME_KEY, user);
      void client.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current: string; password: string }) =>
      unwrap(api.POST("/api/auth/password", { body })),
  });
}

export function useLogoutOthers() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/auth/logout-others")) });
}
