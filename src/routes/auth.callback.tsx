import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { finishOAuthCallback, type OAuthOutcome } from "@/integrations/supabase/oauth-callback";
import "@/screens/prototype.css";

export const Route = createFileRoute("/auth/callback")({
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();
  const exchange = useRef<Promise<OAuthOutcome> | undefined>(undefined);
  useEffect(() => {
    let active = true;
    exchange.current ??= finishOAuthCallback();
    void exchange.current?.then((outcome) => {
      if (!active) return;
      if (outcome === "success") {
        void navigate({ to: "/", replace: true });
      } else {
        window.location.replace(`/sign-in?oauth=${outcome}`);
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);
  return (
    <main className="entry-status" aria-busy="true">
      <h1>AURALIGN</h1>
      <p role="status">Finishing sign-in…</p>
    </main>
  );
}
