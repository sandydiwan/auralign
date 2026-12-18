import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import type { Screen } from "./registry";
import { MOUNTS } from "./mounts";
import { getAuraLinkContext, type AuraContext } from "./aura";
import { hasNavigationPackage } from "../entry/entry.functions";
import { supabase } from "../integrations/supabase/client";
import "./prototype.css";

export function ScreenView({ screen }: { screen: Screen }) {
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLElement>(null);
  // Screen mounts populate this markup directly. Keep React from replacing it on unrelated renders.
  const markup = useMemo(() => ({ __html: screen.html }), [screen.html]);
  const auraContext = useLocation({
    select: ({ state }) =>
      screen.id === "aura" ? (state as { auraContext?: AuraContext }).auraContext : undefined,
  });

  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
  }, [screen.id]);

  useEffect(() => {
    const links = sectionRef.current?.querySelectorAll<HTMLAnchorElement>("[data-package-href]");
    if (!links?.length) return;
    let active = true;
    let revision = 0;
    const update = (enabled: boolean) =>
      links.forEach((link) => {
        if (enabled) {
          link.href = link.dataset["packageHref"]!;
          link.removeAttribute("aria-disabled");
        } else {
          link.removeAttribute("href");
          link.setAttribute("aria-disabled", "true");
        }
      });
    const refresh = async () => {
      const request = ++revision;
      const enabled = await hasNavigationPackage().catch(() => false);
      if (active && request === revision) update(enabled);
    };
    void refresh();
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") {
          revision++;
          update(false);
        } else if (event === "SIGNED_IN") {
          setTimeout(() => {
            if (active) void refresh();
          }, 0);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      update(false);
    }
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [markup]);

  // Screens that need behaviour beyond markup (e.g. form validation) wire it up here.
  useEffect(() => {
    const root = sectionRef.current;
    const mount = MOUNTS[screen.id];
    if (!root || !mount) return;
    return mount(root, (path) => navigate({ to: path }), auraContext);
  }, [screen.id, navigate, auraContext, markup]);

  // Client-side navigation for links inside the prototype markup.
  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    const href = a?.getAttribute("href");
    if (!a || !href || !href.startsWith("/") || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (href === "/aura") {
      const context = getAuraLinkContext(screen.id, a, sectionRef.current);
      navigate({
        to: "/$screen",
        params: { screen: "aura" },
        state: (previous) => ({ ...previous, auraContext: context }),
      });
      return;
    }
    navigate({ to: href });
  };

  return (
    <main
      onClick={onClick}
      onMouseDown={(event) => {
        // Keep highlighted reading text selected until the Ask Aura click can read it.
        if (
          event.button === 0 &&
          (event.target as Element).closest("a[data-ask-aura]") &&
          window.getSelection()?.type === "Range"
        ) {
          event.preventDefault();
        }
      }}
    >
      <section
        className="screen"
        id={screen.id}
        aria-label={screen.title}
        ref={sectionRef}
        dangerouslySetInnerHTML={markup}
      />
    </main>
  );
}
