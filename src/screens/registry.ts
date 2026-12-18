import index from "./index.html?raw";
import welcome from "./welcome.html?raw";
import palmAnalysis from "./palm-analysis.html?raw";
import palmScan from "./palm-scan.html?raw";
import signIn from "./sign-in.html?raw";
import birthDetails from "./birth-details.html?raw";
import today from "./today.html?raw";
import cosmic from "./cosmic.html?raw";
import aura from "./aura.html?raw";
import profile from "./profile.html?raw";
import help from "./help.html?raw";
import history from "./history.html?raw";
import auraPro from "./aura-pro.html?raw";
import pay from "./pay.html?raw";
import termsOfService from "./terms-of-service.html?raw";
import privacyPolicy from "./privacy-policy.html?raw";

export type Screen = { id: string; title: string; description: string; html: string };

export const SCREENS: Screen[] = [
  {
    id: "index",
    title: "Screen index",
    description: "All ten AURA PRO screens in the Solar Veil system.",
    html: index,
  },
  {
    id: "welcome",
    title: "01 · Welcome",
    description: "Vedic astrology, palmistry and an AI guide. Read the patterns.",
    html: welcome,
  },
  {
    id: "palm-scan",
    title: "02 · Palm Scan",
    description: "Photograph your palm for a reflective Gemini reading.",
    html: palmScan,
  },
  {
    id: "palm-analysis",
    title: "03 · Palm Reading",
    description: "Readings, lines and mounts, decade themes, and supported age highlights.",
    html: palmAnalysis,
  },
  {
    id: "sign-in",
    title: "04 · Sign in",
    description: "Create your AURALIGN account.",
    html: signIn,
  },
  {
    id: "birth-details",
    title: "05 · Birth details",
    description: "Three questions to draw your Vedic chart.",
    html: birthDetails,
  },
  {
    id: "today",
    title: "06 · Today",
    description: "Today's three priorities from your chart.",
    html: today,
  },
  {
    id: "cosmic",
    title: "07 · Cosmic",
    description: "Your natal chart and planetary placements.",
    html: cosmic,
  },
  { id: "aura", title: "08 · AURA", description: "Ask AURA, your astrology guide.", html: aura },
  {
    id: "profile",
    title: "09 · Profile: Information",
    description: "Your AURALIGN profile information.",
    html: profile,
  },
  {
    id: "help",
    title: "10 · Go Deeper, FAQ and Feedback",
    description: "Go deeper, read the FAQ and send feedback.",
    html: help,
  },
  {
    id: "history",
    title: "Aura History",
    description:
      "Revisit your AURA conversations by date and explore the guidance behind each question.",
    html: history,
  },
  {
    id: "aura-pro",
    title: "11 · Aura Packages",
    description: "Subscribe to Aura Pro for USD $19.99 per month with a 30-day free trial.",
    html: auraPro,
  },
  {
    id: "pay",
    title: "12 · Payment",
    description: "Pick a payment method and start your Aura Pro free trial.",
    html: pay,
  },
  {
    id: "terms-of-service",
    title: "Terms of Service",
    description: "Terms governing use of AURALIGN services and subscriptions.",
    html: termsOfService,
  },
  {
    id: "privacy-policy",
    title: "Privacy Policy",
    description: "How Auralign PTE Ltd collects, uses, and protects personal data.",
    html: privacyPolicy,
  },
];

const navItems = [
  {
    id: "cosmic",
    label: "Cosmic",
    icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3.5V9M12 15v5.5M3.5 12H9M15 12h5.5"/>',
  },
  {
    id: "aura-pro",
    label: "Subscribe",
    icon: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M3.5 10h17M7 14h4"/>',
  },
  {
    id: "today",
    requiresPackage: true,
    label: "Today",
    icon: '<circle cx="12" cy="13" r="4"/><path d="M3 20h18M12 4v2.5M5.3 7.3l1.7 1.7M18.7 7.3 17 9"/>',
  },
  {
    id: "aura",
    requiresPackage: true,
    label: "AURA",
    icon: '<path d="M3.5 17a8.5 8.5 0 0 1 17 0M7.5 17a4.5 4.5 0 0 1 9 0"/><circle cx="12" cy="17" r="1"/>',
  },
  {
    id: "history",
    requiresPackage: true,
    label: "History",
    icon: '<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/>',
  },
  {
    id: "profile",
    label: "Profile",
    icon: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5"/>',
  },
];

// Keep every prototype's bottom menu consistent without changing imported markup.
for (const screen of SCREENS) {
  const active = screen.id === "help" ? "profile" : screen.id === "pay" ? "aura-pro" : screen.id;
  screen.html = screen.html.replace(
    /<nav aria-label="Primary"[^>]*>[\s\S]*?<\/nav>/,
    `<nav class="primary-nav" aria-label="Primary">${navItems.map((item) => `<a ${item.requiresPackage ? `role="link" aria-disabled="true" data-package-href="/${item.id}"` : `href="/${item.id}"`}${active === item.id ? ' aria-current="page"' : ""}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg><span>${item.label}</span></a>`).join("")}</nav>`,
  );
}

export const pathFor = (id: string) => (id === "index" ? "/" : `/${id}`);
export const findScreen = (id: string) => SCREENS.find((s) => s.id === id);

export const screenHead = (s: Screen) => ({
  meta: [
    { title: `${s.title} · AURALIGN AURA PRO` },
    { name: "description", content: s.description },
    { property: "og:title", content: `${s.title} · AURALIGN AURA PRO` },
    { property: "og:description", content: s.description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ],
});
