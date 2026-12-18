import { wireBirthDetails } from "./birth-details";
import { wireHelp } from "./help";
import { wirePalmAnalysis } from "./palm-analysis";
import { wirePalmScan } from "./palm-scan";
import { wireSignIn } from "./sign-in";
import { wireProfile } from "./profile";
import { wirePay } from "./pay";
import { wireAura, type AuraContext } from "./aura";
import { wireCosmic } from "./cosmic";
import { wireToday } from "./today";
import { wireHistory } from "./history";

export type ScreenMount = (
  root: HTMLElement,
  navigate: (path: string) => void,
  context?: AuraContext,
) => void | (() => void);

// Behaviour hooks keyed by screen id. Kept separate from the screen data because
// route loader data is serialized for hydration and cannot carry functions.
export const MOUNTS: Record<string, ScreenMount> = {
  aura: wireAura,
  "birth-details": wireBirthDetails,
  cosmic: wireCosmic,
  today: wireToday,
  help: wireHelp,
  history: wireHistory,
  "palm-analysis": wirePalmAnalysis,
  "palm-scan": wirePalmScan,
  "sign-in": wireSignIn,
  profile: wireProfile,
  pay: wirePay,
};
