import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "../integrations/supabase/client";
import type { EntryAccount, EntryResolution } from "./decision";
import { getEntryDestination } from "./entry.functions";

async function resolveEntry(atRoot: boolean): Promise<EntryResolution> {
  const callbackError = [window.location.search, window.location.hash.slice(1)].some((value) =>
    new URLSearchParams(value).has("error"),
  );
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    if (
      ["session_not_found", "refresh_token_not_found", "refresh_token_already_used"].includes(
        error.code ?? "",
      )
    ) {
      return { destination: "/", account: null };
    }
    throw error;
  }
  if (!data.session && callbackError) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
    throw new Error("Sign-in could not be completed.");
  }
  if (!data.session) return { destination: "/", account: null };

  return atRoot ? getEntryDestination() : getEntryDestination({ data: "today" });
}

export function EntryGate({
  atRoot,
  children,
  renderUnavailable,
}: {
  atRoot: boolean;
  children: ReactNode | ((account: EntryAccount | null, refresh: () => void) => ReactNode);
  renderUnavailable?: (destination: EntryResolution["destination"]) => ReactNode;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<"loading" | "error" | EntryResolution>("loading");
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<Promise<EntryResolution> | null>(null);

  const retry = useCallback(() => {
    pending.current = null;
    setState("loading");
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let previousUser: string | null | undefined;
    try {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        const user = session?.user.id ?? null;
        if (
          previousUser !== undefined &&
          user !== previousUser &&
          (event === "SIGNED_IN" || event === "SIGNED_OUT")
        ) {
          retry();
        }
        previousUser = user;
      });
      return () => data.subscription.unsubscribe();
    } catch {
      // The entry request handles unavailable client configuration.
      return undefined;
    }
  }, [retry]);

  useEffect(() => {
    let active = true;
    if (!pending.current) {
      pending.current = resolveEntry(atRoot);
    }
    const request = pending.current;
    void request
      .then(async (resolution) => {
        if (!active || pending.current !== request) return;
        const { destination } = resolution;
        if (destination === (atRoot ? "/" : "/today")) {
          setState(resolution);
          return;
        }
        if (renderUnavailable && (destination !== "/" || resolution.account)) {
          setState(resolution);
          return;
        }
        if (destination === "/") {
          await navigate({ to: "/", replace: true });
          return;
        }
        await navigate({
          to: "/$screen",
          params: { screen: destination.slice(1) },
          replace: true,
        });
      })
      .catch(() => {
        if (active && pending.current === request) setState("error");
      });
    return () => {
      active = false;
    };
  }, [atRoot, attempt, navigate, renderUnavailable]);

  if (typeof state === "object") {
    if (renderUnavailable && state.destination !== "/today") {
      return renderUnavailable(state.destination);
    }
    return typeof children === "function" ? children(state.account, retry) : children;
  }
  return (
    <main className="entry-status" aria-busy={state === "loading"}>
      <h1>AURALIGN</h1>
      {state === "error" ? (
        <>
          <p role="alert">We couldn’t load your account. Check your connection and try again.</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </>
      ) : (
        <p role="status">Getting your account ready…</p>
      )}
    </main>
  );
}
