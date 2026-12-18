import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";

export const getCosmic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((type: "D1" | "D9" | "D10" | "D7" | "report") => {
    if (type !== "D1" && type !== "D9" && type !== "D10" && type !== "D7" && type !== "report")
      throw new Error("Invalid Cosmic request.");
    return type;
  })
  .handler(async ({ data, context }) => {
    const { loadCosmic } = await import("./server/astrology/cosmic.server");
    try {
      return await loadCosmic(context.userId, context.appSession!.session_id, data);
    } catch {
      return { status: "error" } as const;
    }
  });
