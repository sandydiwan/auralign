export type EntryDestination = "/" | "/today" | "/birth-details" | "/cosmic";
export type EntryAccount = { email: string | null };
export type EntryResolution = { destination: EntryDestination; account: EntryAccount | null };

export type EntryState = {
  hasBirthDetails: boolean;
  hasDailyEntitlement: boolean;
};

export function decideEntry(state: EntryState | null): EntryDestination {
  if (!state) return "/";
  if (!state.hasBirthDetails) return "/birth-details";
  return state.hasDailyEntitlement ? "/today" : "/cosmic";
}
