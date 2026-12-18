import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, expect, it, vi } from "vitest";
import { ScreenView } from "./ScreenView";
import { findScreen } from "./registry";
import { useState } from "react";

const packageStatus = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../entry/entry.functions", () => ({ hasNavigationPackage: packageStatus }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
}));

vi.mock("./mounts", async (importOriginal) => {
  const { MOUNTS } = await importOriginal<typeof import("./mounts")>();
  return {
    MOUNTS: {
      aura: MOUNTS["aura"],
      cosmic: (root: HTMLElement) => {
        root.querySelector("[data-cosmic-summary]")!.textContent =
          "Cosmic reading from the provider.";
        root.querySelector("[data-cosmic-placements]")!.innerHTML =
          '<div class="cosmic-placement"><strong>Saturn</strong><div>Pisces · House 5</div><p>Grow through patience.</p></div>';
        root.querySelector("[data-cosmic-report]")!.innerHTML =
          "<h3>Core personality</h3><p>A thoughtful and reflective temperament.</p>";
      },
      today: (root: HTMLElement) => {
        root.querySelector("[data-today-overview]")!.textContent =
          "Today overview from the provider.";
      },
    },
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const menu = ".primary-nav a[href='/aura']";
it.each([
  ["cosmic", menu, ""],
  ["today", menu, ""],
  ["cosmic", "[data-ask-aura='summary']", "Cosmic reading from the provider."],
  ["cosmic", "[data-ask-aura='placements']", "Saturn · Pisces · House 5 · Grow through patience."],
  ["cosmic", "[data-ask-aura='personality']", "A thoughtful and reflective temperament."],
])("carries %s context across the router from %s", async (from, link, text) => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/$screen",
    component: function TestScreen() {
      const [, refresh] = useState(0);
      return (
        <>
          <button onClick={() => refresh((value) => value + 1)}>Rerender screen</button>
          <ScreenView screen={findScreen(route.useParams().screen)!} />
        </>
      );
    },
  });
  const history = createMemoryHistory({ initialEntries: [`/${from}`] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  await router.load();
  const { container, getByText } = render(<RouterProvider router={router} />);
  fireEvent.click(getByText("Rerender screen"));
  await waitFor(() => expect(container.querySelector(`${link} svg path`)).not.toBeNull());
  fireEvent.click(container.querySelector(`${link} svg path`)!);
  await waitFor(() => {
    expect(history.location.pathname).toBe("/aura");
    const box = container.querySelector<HTMLElement>("[data-aura-context]")!;
    expect(box?.hidden).toBe(!text);
    if (text) expect(box?.textContent).toContain(text);
  });
  fireEvent.click(getByText("Rerender screen"));
  expect(container.querySelector("[data-aura-context-summary]")?.textContent).toContain(text);
});

it("shows Subscribe next to Cosmic and disables subscriber links without a package", async () => {
  packageStatus.mockResolvedValueOnce(false);
  const root = createRootRoute({ component: () => <ScreenView screen={findScreen("cosmic")!} /> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory() });
  await router.load();
  const { container } = render(<RouterProvider router={router} />);
  await waitFor(() => expect(packageStatus).toHaveBeenCalled());
  const links = [...container.querySelectorAll<HTMLAnchorElement>(".primary-nav a")];
  expect(links.map((link) => link.textContent)).toEqual([
    "Cosmic",
    "Subscribe",
    "Today",
    "AURA",
    "History",
    "Profile",
  ]);
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/cosmic",
    "/aura-pro",
    null,
    null,
    null,
    "/profile",
  ]);
  for (const link of links.slice(2, 5)) {
    expect(link.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(link);
  }
  expect(router.state.location.pathname).toBe("/");
});
