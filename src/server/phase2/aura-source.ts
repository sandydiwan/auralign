import { AppError } from "./errors";

export type AuraSourceScreen = "today" | "aura" | "cosmic";

/** Apply only when a new conversation is reserved. Resuming an existing row must preserve its stored source. */
export function auraSourceForNewConversation(source: string): AuraSourceScreen {
  if (source === "history") return "aura";
  if (source === "today" || source === "aura" || source === "cosmic") return source;
  throw new AppError("validation_error", "This conversation source is not supported.");
}
