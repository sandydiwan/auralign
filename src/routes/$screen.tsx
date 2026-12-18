import { createFileRoute, notFound } from "@tanstack/react-router";
import { findScreen, screenHead } from "@/screens/registry";
import { ScreenView } from "@/screens/ScreenView";
import { EntryGate } from "@/entry/EntryGate";
import { WelcomeEntry } from "@/screens/WelcomeEntry";
import type { EntryDestination } from "@/entry/decision";

export const Route = createFileRoute("/$screen")({
  loader: ({ params }) => {
    const s = findScreen(params.screen);
    if (!s || (s.id === "index" && !import.meta.env.DEV)) throw notFound();
    // Only plain data may cross into loader state: it is serialized for hydration,
    // and a function here (e.g. a behaviour hook) makes the whole render fail.
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      html: s.id === "today" ? "" : s.html,
    };
  },
  head: ({ loaderData }) => (loaderData ? screenHead(loaderData) : {}),
  component: ScreenRoute,
});

function ScreenRoute() {
  const screen = Route.useLoaderData();
  if (screen.id === "welcome") return <WelcomeEntry screen={screen} />;
  if (screen.id === "today") {
    const today = findScreen("today");
    if (!today) throw notFound();
    return (
      <EntryGate atRoot={false} renderUnavailable={renderUnavailableToday}>
        <ScreenView screen={today} />
      </EntryGate>
    );
  }
  return <ScreenView screen={screen} />;
}

function renderUnavailableToday(destination: EntryDestination) {
  const today = findScreen("today");
  if (!today) throw notFound();
  const needsBirth = destination === "/birth-details";
  const message = needsBirth
    ? "Add your birth details to get a daily prediction."
    : "Daily predictions are included with Aura Pro.";
  const href = needsBirth ? "/birth-details" : "/aura-pro";
  const action = needsBirth ? "Add birth details" : "View Aura packages";
  const html = today.html.replace(
    /<div class="today-content"[\s\S]*?(?=<nav class="primary-nav")/,
    `<div class="today-content"><div class="palm-intro" style="position: relative; padding: 22px 24px">
      <h1 style="margin: 0; font-family: 'Cormorant Garamond', serif; font-size: 38px">Today</h1>
      <p>${message}</p>
      <a href="${href}">${action}</a>
    </div></div>`,
  );
  return <ScreenView key="unavailable-today" screen={{ ...today, html }} />;
}
