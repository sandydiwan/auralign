import { cancelCurrentPackage, getPalmScanStatus, getPersonalDetails } from "../profile.functions";
import { signOutCurrentBrowser } from "../integrations/supabase/sign-out";
import { getTemporaryPalm } from "../palm/palm.functions";
import { authHeaders, readPendingPalm } from "./palm-scan";

const REASON_SELECTOR = "[data-reasons] button";
const TOGGLE_SELECTOR = ".cancel-toggle";
const PANEL_SELECTOR = ".cancel-panel";
const DONE_SELECTOR = ".cancel-done";
const CONFIRM_SELECTOR = ".cancel-confirm";
const KEEP_SELECTOR = ".cancel-keep";

const REASON_SELECTED = { border: "1px solid #D7B84A", color: "#E7D58B" };
const REASON_UNSELECTED = { border: "1px solid rgba(174, 183, 197, 0.32)", color: "#F4F0E5" };

/** Highlight exactly one cancellation reason chip; all others return to the outline style. */
export function selectReason(root: HTMLElement, reason: string): void {
  root.querySelectorAll<HTMLButtonElement>(REASON_SELECTOR).forEach((btn) => {
    const isSelected = btn.textContent?.trim() === reason;
    btn.setAttribute("aria-pressed", String(isSelected));
    const s = isSelected ? REASON_SELECTED : REASON_UNSELECTED;
    btn.style.border = s.border;
    btn.style.color = s.color;
  });
}

function setPanelOpen(root: HTMLElement, open: boolean): void {
  const toggle = root.querySelector<HTMLButtonElement>(TOGGLE_SELECTOR);
  const panel = root.querySelector<HTMLElement>(PANEL_SELECTOR);
  if (!toggle || !panel) return;
  toggle.setAttribute("aria-expanded", String(open));
  panel.hidden = !open;
}

export function wireProfile(
  root: HTMLElement,
  navigate: (path: string) => void = () => {},
): () => void {
  let mounted = true;
  let savingCancellation = false;
  let currentPackage: Awaited<ReturnType<typeof getPersonalDetails>>["currentPackage"];
  const cancelButton = root.querySelector<HTMLButtonElement>(CONFIRM_SELECTOR);
  const cancelStatus = root.querySelector<HTMLElement>("[data-cancel-status]");
  const showCancelStatus = (message: string) => {
    if (!cancelStatus) return;
    cancelStatus.textContent = message;
    cancelStatus.hidden = !message;
  };
  function renderPackage() {
    const name = root.querySelector<HTMLElement>("[data-profile-package-name]");
    if (name)
      name.textContent =
        currentPackage?.name ?? (currentPackage === null ? "No active package" : "Unavailable");
    const label = root.querySelector<HTMLElement>("[data-profile-renewal-label]");
    if (label) label.textContent = currentPackage?.renews === false ? "Ends on" : "Renewal date";
    const end = currentPackage?.periodEnd;
    const formatted = end
      ? new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(new Date(end))
      : "—";
    for (const date of root.querySelectorAll<HTMLTimeElement>(
      "[data-profile-renewal-date], [data-cancel-period-end], [data-cancel-done-date]",
    )) {
      date.textContent = formatted;
      if (end) date.dateTime = end;
      else date.removeAttribute("datetime");
    }
    const toggle = root.querySelector<HTMLButtonElement>(TOGGLE_SELECTOR);
    if (toggle) toggle.disabled = !currentPackage?.renews;
    if (cancelButton) cancelButton.disabled = !currentPackage?.renews;
    const done = root.querySelector<HTMLElement>(DONE_SELECTOR);
    if (done) done.hidden = currentPackage?.renews !== false;
    if (!currentPackage?.renews) setPanelOpen(root, false);
  }
  const status = root.querySelector<HTMLElement>("[data-profile-details-status]");
  const palmStatus = root.querySelector<HTMLElement>("[data-profile-palm-status]");
  const palmAction = root.querySelector<HTMLElement>("[data-profile-palm-action]");
  const palmLink = root.querySelector<HTMLAnchorElement>("[data-profile-palm-link]");
  const renderPalmStatus = (
    scan: { completed: boolean } | null | undefined,
    temporary = false,
  ) => {
    if (!palmStatus || !palmAction || !palmLink) return;
    if (scan?.completed) {
      palmStatus.textContent = temporary
        ? "Scan complete · temporary for up to 24 hours"
        : "Palm scan completed";
      palmAction.textContent = "View reading";
      palmLink.href = "/palm-analysis";
    } else if (scan) {
      palmStatus.textContent = "No completed palm scan";
      palmAction.textContent = "Scan now";
      palmLink.href = "/palm-scan";
    } else {
      palmStatus.textContent = "Palm scan status unavailable";
      palmAction.textContent = "Try again";
      palmLink.href = "/profile";
    }
  };
  const checkTemporaryPalmStatus = async () => {
    const pending = readPendingPalm();
    if (!pending) return false;
    const headers = await authHeaders();
    const reading = await getTemporaryPalm({ data: pending, ...(headers ? { headers } : {}) });
    const valid =
      reading && typeof reading === "object" && !Array.isArray(reading) &&
      reading["engineVersion"] === "gemini-palm-v1" && Boolean(reading["presentation"]);
    if (valid && mounted) renderPalmStatus({ completed: true }, true);
    return Boolean(valid);
  };
  const checkPalmStatus = () => {
    if (!palmStatus) return;
    if (typeof getPalmScanStatus !== "function") {
      renderPalmStatus(null);
      return;
    }
    void getPalmScanStatus()
      .then((scan) => {
        if (!mounted) return;
        if (scan.completed) renderPalmStatus(scan);
        else void checkTemporaryPalmStatus().then((found) => {
          if (mounted && !found) renderPalmStatus(scan);
        }).catch(() => {
          if (mounted) renderPalmStatus(scan);
        });
      })
      .catch(() => {
        void checkTemporaryPalmStatus().then((found) => {
          if (mounted && !found) renderPalmStatus(null);
        }).catch(() => {
          if (mounted) renderPalmStatus(null);
        });
      });
  };
  if (status) {
    status.hidden = false;
    status.textContent = "Loading personal details…";
    void getPersonalDetails()
      .then(({ name, provider, birth, signs, currentPackage: subscription }) => {
        if (!mounted) return;
        currentPackage = subscription;
        checkPalmStatus();
        renderPackage();
        const formatDate = new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        });
        const providers: Record<string, string> = {
          apple: "Apple",
          azure: "Microsoft",
          email: "Email",
          facebook: "Facebook",
          google: "Google",
          phone: "Phone",
        };
        const safeName = typeof name === "string" ? name : null;
        const values = {
          name: safeName ?? "Not provided",
          "first-name": safeName?.trim().split(/\s+/)[0] || "Profile",
          initial: Array.from(name?.trim() ?? "")[0]?.toLocaleUpperCase() ?? "—",
          signs: signs ? `${signs.rising} rising · ${signs.moon} Moon` : "",
          provider: provider ? (providers[provider] ?? provider) : "Unavailable",
          date: birth ? formatDate.format(new Date(`${birth.date}T00:00:00Z`)) : "Not provided",
          place: birth?.place || "Not provided",
          time: birth ? (birth.time ?? "Unknown") : "Not provided",
        };
        for (const [field, value] of Object.entries(values)) {
          const node = root.querySelector<HTMLElement>(`[data-profile-${field}]`);
          if (node) node.textContent = value;
        }
        status.hidden = true;
        status.textContent = "";
      })
      .catch(() => {
        if (mounted) status.textContent = "Personal details could not be loaded.";
      });
  }
  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;

    const signOut = target.closest<HTMLButtonElement>("[data-sign-out]");
    if (signOut && root.contains(signOut)) {
      event.preventDefault();
      event.stopPropagation();
      if (signOut.getAttribute("aria-busy") === "true") return;
      signOut.setAttribute("aria-busy", "true");
      void (async () => {
        const result = await signOutCurrentBrowser();
        signOut.removeAttribute("aria-busy");
        if (result.browserSignedOut) {
          navigate("/");
          return;
        }
        const status = root.querySelector<HTMLElement>("[data-sign-out-status]");
        if (!status) return;
        status.hidden = false;
        status.textContent = result.message;
      })();
      return;
    }

    const toggle = target.closest<HTMLButtonElement>(TOGGLE_SELECTOR);
    if (toggle && root.contains(toggle)) {
      if (savingCancellation) return;
      setPanelOpen(root, toggle.getAttribute("aria-expanded") !== "true");
      return;
    }

    const reasonBtn = target.closest<HTMLButtonElement>(REASON_SELECTOR);
    if (reasonBtn && root.contains(reasonBtn)) {
      selectReason(root, reasonBtn.textContent?.trim() ?? "");
      return;
    }

    const confirm = target.closest<HTMLButtonElement>(CONFIRM_SELECTOR);
    if (confirm && root.contains(confirm)) {
      if (savingCancellation || !currentPackage?.renews) return;
      const subscriptionId = currentPackage.id;
      savingCancellation = true;
      confirm.disabled = true;
      showCancelStatus("Scheduling cancellation…");
      const reason = root.querySelector(`${REASON_SELECTOR}[aria-pressed="true"]`);
      const feedback = root.querySelector<HTMLTextAreaElement>("[data-cancel-feedback]");
      void cancelCurrentPackage({
        data: {
          subscriptionId,
          reason: reason?.textContent?.trim() || null,
          feedback: feedback?.value.trim() ?? "",
        },
      })
        .then((result) => {
          if (!mounted) return;
          if (!result) {
            showCancelStatus("The package changed. Reopen Profile and try again.");
            return;
          }
          currentPackage = result;
          renderPackage();
          showCancelStatus("");
        })
        .catch(() => {
          if (mounted) showCancelStatus("Cancellation could not be saved. Please try again.");
        })
        .finally(() => {
          savingCancellation = false;
          if (mounted) confirm.disabled = !currentPackage?.renews;
        });
      return;
    }

    const keep = target.closest<HTMLButtonElement>(KEEP_SELECTOR);
    if (keep && root.contains(keep)) {
      if (savingCancellation) return;
      showCancelStatus("");
      setPanelOpen(root, false);
    }
  };
  root.addEventListener("click", onClick);
  return () => {
    mounted = false;
    root.removeEventListener("click", onClick);
  };
}
