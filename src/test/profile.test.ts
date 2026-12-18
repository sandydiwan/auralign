import { describe, expect, it, vi } from "vitest";
import screenHtml from "@/screens/profile.html?raw";
import { selectReason, wireProfile } from "@/screens/profile";
import { cancelCurrentPackage, getPersonalDetails } from "@/profile.functions";

const activePackage = {
  id: "88a792cb-f3db-4066-abf3-050eb3e2d456",
  name: "Aura Pro",
  periodEnd: "2026-12-10T12:00:00Z",
  renews: true,
};

const mockSignOut = vi.hoisted(() => ({ server: vi.fn(), browser: vi.fn() }));
vi.mock("@/auth.functions", () => ({ signOutApplicationSession: mockSignOut.server }));
vi.mock("@/profile.functions", () => ({
  cancelCurrentPackage: vi.fn(),
  getPersonalDetails: vi.fn().mockResolvedValue({
    name: null,
    provider: null,
    birth: null,
    palm: null,
    signs: null,
    currentPackage: null,
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: mockSignOut.browser } },
}));

it("shows saved personal details and links to a completed palm scan", async () => {
  vi.mocked(getPersonalDetails).mockResolvedValueOnce({
    name: "Test User",
    currentPackage: activePackage,
    signs: { rising: "Aries", moon: "Gemini" },
    provider: "google",
    birth: { date: "1990-04-05", time: null, place: "Ubon Ratchathani, Thailand" },
  });
  const root = renderScreen();
  const cleanup = wireProfile(root);
  const field = (name: string) => root.querySelector<HTMLElement>(`[data-profile-${name}]`)!;
  await vi.waitFor(() => expect(field("name").textContent).toBe("Test User"));
  expect(field("first-name").textContent).toBe("Test");
  expect(field("initial").textContent).toBe("T");
  expect(field("signs").textContent).toBe("Aries rising · Gemini Moon");
  expect(field("provider").textContent).toBe("Google");
  expect(field("package-name").textContent).toBe("Aura Pro");
  expect(field("renewal-date").getAttribute("datetime")).toBe("2026-12-10T12:00:00Z");
  expect(field("date").textContent).toBe("5 April 1990");
  expect(field("time").textContent).toBe("Unknown");
  expect(field("place").textContent).toBe("Ubon Ratchathani, Thailand");
  expect(field("palm").hidden).toBe(true);
  expect(field("palm-link").hidden).toBe(false);
  cleanup();
});

it("returns to the landing page when signing out again after the session has ended", async () => {
  mockSignOut.server.mockResolvedValueOnce({
    application: "missing_credentials",
    auth: "missing_credentials",
  });
  mockSignOut.browser.mockResolvedValueOnce({ error: null });
  const root = renderScreen();
  const navigate = vi.fn();
  const cleanup = wireProfile(root, navigate);
  const signOut = root.querySelector<HTMLButtonElement>(".palm-intro button[data-sign-out]")!;
  expect(signOut.getAttribute("aria-label")).toBe("Sign out");
  expect(root.querySelector("a[data-sign-out]")).toBeNull();
  signOut.click();
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith("/"));
  expect(root.querySelector<HTMLElement>("[data-sign-out-status]")?.hidden).toBe(true);
  cleanup();
});

function renderScreen(): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = screenHtml;
  return host;
}

function reasonButtons(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("[data-reasons] button"));
}

function pressedReasons(root: HTMLElement): string[] {
  return reasonButtons(root)
    .filter((btn) => btn.getAttribute("aria-pressed") === "true")
    .map((btn) => btn.textContent?.trim() ?? "");
}

describe("Profile cancel package card", () => {
  it("starts collapsed with no reason selected", () => {
    const root = renderScreen();
    const toggle = root.querySelector<HTMLButtonElement>(".cancel-toggle");
    const panel = root.querySelector<HTMLElement>(".cancel-panel");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.hidden).toBe(true);
    expect(reasonButtons(root)).toHaveLength(5);
    expect(pressedReasons(root)).toEqual([]);
  });

  it("expands and collapses the panel on toggle tap", () => {
    const root = renderScreen();
    const cleanup = wireProfile(root);
    const toggle = root.querySelector<HTMLButtonElement>(".cancel-toggle");
    const panel = root.querySelector<HTMLElement>(".cancel-panel");
    if (!toggle || !panel) throw new Error("Missing cancel toggle or panel");

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    cleanup();
  });

  it("moves the highlight to the tapped reason only", () => {
    const root = renderScreen();
    const cleanup = wireProfile(root);

    reasonButtons(root)[0]!.click(); // Too expensive
    expect(pressedReasons(root)).toEqual(["Too expensive"]);

    reasonButtons(root)[3]!.click(); // Found another app
    expect(pressedReasons(root)).toEqual(["Found another app"]);

    cleanup();
  });

  it("selectReason leaves every other chip unpressed", () => {
    const root = renderScreen();
    selectReason(root, "Missing features I need");
    expect(pressedReasons(root)).toEqual(["Missing features I need"]);
  });

  it("updates the package only after cancellation succeeds and allows a failed request to be retried", async () => {
    vi.mocked(getPersonalDetails).mockResolvedValueOnce({
      name: null,
      provider: null,
      birth: null,
      signs: null,
      currentPackage: activePackage,
    });
    const cancel = vi
      .mocked(cancelCurrentPackage)
      .mockReset()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({ ...activePackage, renews: false });
    const root = renderScreen();
    const cleanup = wireProfile(root);
    const toggle = root.querySelector<HTMLButtonElement>(".cancel-toggle");
    const confirm = root.querySelector<HTMLButtonElement>(".cancel-confirm");
    const panel = root.querySelector<HTMLElement>(".cancel-panel");
    const done = root.querySelector<HTMLElement>(".cancel-done");
    if (!toggle || !confirm || !panel || !done) throw new Error("Missing cancel elements");

    await vi.waitFor(() => expect(confirm.disabled).toBe(false));
    toggle.click();
    reasonButtons(root)[0]!.click();
    root.querySelector<HTMLTextAreaElement>("[data-cancel-feedback]")!.value =
      "  I would come back at a lower price.  ";
    confirm.click();
    expect(confirm.disabled).toBe(true);
    expect(done.hidden).toBe(true);
    await vi.waitFor(() => expect(confirm.disabled).toBe(false));
    expect(panel.hidden).toBe(false);
    expect(root.querySelector("[data-cancel-status]")?.textContent).toContain("Please try again");
    confirm.click();
    await vi.waitFor(() => expect(done.hidden).toBe(false));
    expect(panel.hidden).toBe(true);
    expect(root.querySelector("[data-profile-renewal-label]")?.textContent).toBe("Ends on");
    expect(done.querySelector("time")?.dateTime).toBe(activePackage.periodEnd);
    expect(cancel).toHaveBeenLastCalledWith({
      data: {
        subscriptionId: activePackage.id,
        reason: "Too expensive",
        feedback: "I would come back at a lower price.",
      },
    });
    cleanup();
  });

  it("keep my package collapses the panel without the closing note", () => {
    const root = renderScreen();
    const cleanup = wireProfile(root);
    const toggle = root.querySelector<HTMLButtonElement>(".cancel-toggle");
    const keep = root.querySelector<HTMLButtonElement>(".cancel-keep");
    const panel = root.querySelector<HTMLElement>(".cancel-panel");
    const done = root.querySelector<HTMLElement>(".cancel-done");
    if (!toggle || !keep || !panel || !done) throw new Error("Missing cancel elements");

    toggle.click();
    keep.click();
    expect(panel.hidden).toBe(true);
    expect(done.hidden).toBe(true);
    cleanup();
  });
});
