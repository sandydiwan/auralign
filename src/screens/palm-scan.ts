import { preparePalm } from "../palm/hand-check";
import { supabase } from "../integrations/supabase/client";
import { startGuestPalmSession, submitGuestPalm, submitPalm } from "../palm/palm.functions";
import { type AppErrorCode } from "../lib/app-error";

const PENDING_PALM_KEY = "auralign_pending_palm_attachment";

export function openPalmCamera(root: HTMLElement): boolean {
  const input = root.querySelector<HTMLInputElement>("[data-palm-camera]");
  if (!input) return false;
  input.click();
  return true;
}

export async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : null;
}

type PendingPalm = { id: string; analysisHash: string };

export function readPendingPalm(includeExpired = false): PendingPalm | null {
  try {
    const raw = sessionStorage.getItem(PENDING_PALM_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingPalm> & { expiresAt?: number };
    if (!includeExpired && typeof value.expiresAt === "number" && value.expiresAt <= Date.now()) {
      sessionStorage.removeItem(PENDING_PALM_KEY);
      return null;
    }
    return typeof value.id === "string" && typeof value.analysisHash === "string"
      ? { id: value.id, analysisHash: value.analysisHash }
      : null;
  } catch {
    return null;
  }
}

export function wirePalmScan(root: HTMLElement, navigate: (path: string) => void = () => {}) {
  const frame = root.querySelector<HTMLElement>(".palm-frame");
  const button = root.querySelector<HTMLButtonElement>("[data-palm-submit]");
  const status = root.querySelector<HTMLElement>("[data-palm-status]");
  if (!frame || !button || !status) return () => {};
  const existing = root.querySelector<HTMLAnchorElement>("[data-palm-existing]");
  if (existing && readPendingPalm()) existing.hidden = false;
  const inputs = [...root.querySelectorAll<HTMLInputElement>("input[type=file]")];
  let file: File | undefined;
  let disposed = false;
  const abort = new AbortController();
  const opts = { signal: abort.signal };

  const showFailure = ({ code, message }: { code: AppErrorCode; message?: string }) => {
    if (disposed) return;
    if (message && (code === "validation_error" || code === "internal_error")) {
      status.textContent = message;
      return;
    }
    switch (code) {
      case "rate_limited":
        status.textContent = "Palm vision is busy. Try again shortly.";
        break;
      case "validation_error":
        status.textContent = message ?? "The photo could not be analyzed. Try a different image.";
        break;
      case "unauthorized":
      case "expired_session":
        status.textContent = "Your scan session expired. Reload this page and try again.";
        break;
      case "conflict":
        status.textContent = "Another scan may still be processing. Wait a moment and try again.";
        break;
      default:
        status.textContent =
          "The scan service could not complete your reading. Try again in a moment.";
    }
  };
  if (readPendingPalm() && !disposed) navigate("/palm-analysis");

  frame.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof HTMLInputElement) return;
      openPalmCamera(root);
    },
    opts,
  );
  frame.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openPalmCamera(root);
      }
    },
    opts,
  );
  for (const input of inputs)
    input.addEventListener(
      "change",
      () => {
        file = input.files?.[0];
        status.textContent = file ? `Selected: ${file.name}` : "Select a photo.";
      },
      opts,
    );

  button.addEventListener(
    "click",
    async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        const headers = await authHeaders();
        if (
          !file ||
          !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
          file.size > 10 * 1024 * 1024 ||
          !file.size
        ) {
          status.textContent = "Select a JPEG, PNG or WebP image under 10 MB.";
          return;
        }
        if (!root.querySelector<HTMLInputElement>("[data-palm-consent]")?.checked) {
          status.textContent = "Please confirm consent to photo processing.";
          return;
        }

        status.textContent = "Checking hand positioning locally…";
        let photo: Awaited<ReturnType<typeof preparePalm>>;
        try {
          photo = await preparePalm(file);
        } catch (error) {
          if (!disposed)
            status.textContent =
              error instanceof Error ? error.message : "Hand detection unavailable. Please retry.";
          return;
        }
        if (disposed) return;
        status.textContent = "Analysing your palm…";
        if (headers) {
          const result = await submitPalm({ headers, data: { ...photo, consent: true } });
          if (!result.ok) return showFailure(result);
          sessionStorage.setItem(
            PENDING_PALM_KEY,
            JSON.stringify({ ...result.data, expiresAt: Date.now() + 24 * 60 * 60 * 1000 }),
          );
        } else {
          const session = await startGuestPalmSession();
          if (disposed) return;
          if (!session.ok) return showFailure(session);
          const result = await submitGuestPalm({ data: { ...photo, consent: true } });
          if (!result.ok) return showFailure(result);
          sessionStorage.setItem(
            PENDING_PALM_KEY,
            JSON.stringify({ ...result.data, expiresAt: Date.now() + 24 * 60 * 60 * 1000 }),
          );
        }
        if (!disposed) navigate("/palm-analysis");
      } catch {
        if (!disposed)
          status.textContent =
            "Couldn’t reach the scan service. Check your connection and try again.";
      } finally {
        button.disabled = false;
      }
    },
    opts,
  );

  return () => {
    disposed = true;
    abort.abort();
  };
}
