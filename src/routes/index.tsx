import { createFileRoute } from "@tanstack/react-router";
import { findScreen, screenHead } from "@/screens/registry";
import { WelcomeEntry } from "@/screens/WelcomeEntry";

const screen = findScreen("welcome");
if (!screen) throw new Error("Missing Welcome screen");

export const Route = createFileRoute("/")({
  head: () => screenHead(screen),
  component: () => <WelcomeEntry screen={screen} />,
});
