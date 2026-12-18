import { describe, expect, it } from "vitest";
import screenHtml from "@/screens/sign-in.html?raw";

function renderScreen(): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = screenHtml;
  return host;
}

function socialButton(root: HTMLElement, variant: string): HTMLButtonElement {
  const link = root.querySelector<HTMLButtonElement>(`.social-${variant}`);
  if (!link) throw new Error(`Missing ${variant} sign-in button`);
  return link;
}

describe("Sign-in options", () => {
  it("offers no email sign-in, log-in link or terms line", () => {
    const root = renderScreen();
    expect(screenHtml).not.toContain("Continue with email");
    expect(screenHtml).not.toContain("Already have an account");
    expect(screenHtml).not.toContain("Privacy Policy");
    expect(root.querySelectorAll("button.social-btn").length).toBe(3);
  });

  it("keeps Google, Microsoft and Facebook", () => {
    const root = renderScreen();
    const labels = Array.from(root.querySelectorAll("button.social-btn")).map((a) =>
      a.textContent?.trim(),
    );
    expect(labels).toEqual([
      "Continue with Google",
      "Continue with Facebook",
      "Continue with Microsoft",
    ]);
  });

  it("colors each provider with its own brand colors", () => {
    const root = renderScreen();
    const google = socialButton(root, "google");
    const outlook = socialButton(root, "outlook");
    const facebook = socialButton(root, "facebook");

    // jsdom normalizes hex to rgb() when reading inline styles.
    expect(google.style.background).toBe("rgb(255, 255, 255)");
    expect(google.querySelector('path[fill="#4285F4"]')).not.toBeNull(); // Google blue in the G
    expect(google.querySelector('path[fill="#EA4335"]')).not.toBeNull(); // Google red in the G
    expect(outlook.style.background).toBe("rgb(255, 255, 255)");
    expect(outlook.querySelector('path[fill="#F25022"]')).not.toBeNull();
    expect(facebook.style.background).toBe("rgb(24, 119, 242)");
    expect(facebook.style.color).toBe("rgb(255, 255, 255)");
  });

  it("uses buttons that cannot navigate around authentication", () => {
    const root = renderScreen();
    for (const variant of ["google", "outlook", "facebook"]) {
      expect(socialButton(root, variant).getAttribute("type")).toBe("button");
    }
  });
});
