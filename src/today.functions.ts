import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";
import { z } from "zod";

export const getTodayPrediction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { timezone: string; retry: boolean; statusOnly?: boolean }) =>
    z
      .object({
        timezone: z.string().min(1).max(100),
        retry: z.boolean(),
        statusOnly: z.boolean().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { currentAstrologyTime } = await import("./server/today/prediction");
    let timezone;
    try {
      timezone = currentAstrologyTime(new Date(), data.timezone).timezone;
    } catch {
      return { status: "invalid_timezone" } as const;
    }
    const { loadToday } = await import("./server/today/today.server");
    try {
      return await loadToday(
        context.userId,
        context.appSession!.session_id,
        timezone,
        data.retry,
        data.statusOnly,
      );
    } catch {
      return { status: "unavailable" } as const;
    }
  });
