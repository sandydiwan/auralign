import { useEffect, useId, useRef, useState } from "react";
import { EntryGate } from "../entry/EntryGate";
import type { EntryAccount } from "../entry/decision";
import { signOutCurrentBrowser } from "../integrations/supabase/sign-out";
import { ScreenView } from "./ScreenView";
import type { Screen } from "./registry";

export function WelcomeEntry({ screen }: { screen: Screen }) {
  const [notice, setNotice] = useState<string | null>(null);
  const signedInScreen = {
    ...screen,
    html: screen.html.replace(
      'class="welcome-sign-in"',
      'class="welcome-sign-in" aria-hidden="true" tabindex="-1"',
    ),
  };
  return (
    <EntryGate atRoot>
      {(account, refresh) =>
        account ? (
          <div className="welcome-account-page">
            <ScreenView screen={signedInScreen} />
            <AccountMenu
              account={account}
              onBrowserSignOut={(message) => {
                setNotice(message);
                refresh();
              }}
            />
          </div>
        ) : (
          <>
            <ScreenView screen={screen} />
            {notice && (
              <p className="welcome-sign-out-notice" role="alert">
                {notice}
              </p>
            )}
          </>
        )
      }
    </EntryGate>
  );
}

function AccountMenu({
  account,
  onBrowserSignOut,
}: {
  account: EntryAccount;
  onBrowserSignOut: (message: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const container = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const title = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target))
        setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    action.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const signOut = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await signOutCurrentBrowser();
      if (result.browserSignedOut) onBrowserSignOut(result.message);
      else setError(result.message);
    } catch {
      setError("Sign-out could not be confirmed. Check your connection and try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="welcome-account" ref={container}>
      <button
        className="welcome-account-toggle"
        type="button"
        ref={toggle}
        aria-label="My Account"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 21v-2a7 7 0 0 1 14 0v2" strokeLinecap="round" />
        </svg>
      </button>
      <div
        className="welcome-account-panel"
        id={panel}
        hidden={!open}
        role="group"
        aria-labelledby={title}
      >
        <h2 id={title}>My Account</h2>
        {account.email && <p className="welcome-account-email">{account.email}</p>}
        <hr />
        <button
          className="welcome-account-sign-out"
          type="button"
          ref={action}
          disabled={busy}
          onClick={() => void signOut()}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10 17l5-5-5-5m5 5H3m0 0v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3" />
          </svg>
          {busy ? "Signing out…" : "Sign Out"}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
