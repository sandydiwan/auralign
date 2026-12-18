import { createServerFn } from "@tanstack/react-start";
import { isBirthLocation, type BirthLocation } from "./birth-location";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";
import { publicError } from "./lib/app-error";

type BirthDetailsSubmission = {
  date: string;
  time: string | null;
  timeKnown: boolean;
  location: BirthLocation;
};

export const getCurrentBirthDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("./integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("birth_details")
      .select(
        "birth_date,birth_time,birth_time_known,birth_city,birth_country,latitude,longitude,birth_timezone,profiles!birth_details_user_id_fkey!inner(id)",
      )
      .eq("user_id", context.userId)
      .eq("is_current", true)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle();
    if (error) throw new Error("Birth details could not be loaded.");
    if (!data) return null;
    const location: BirthLocation = {
      label: `${data.birth_city}, ${data.birth_country}`,
      city: data.birth_city,
      country: data.birth_country,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.birth_timezone,
    };
    return {
      date: data.birth_date,
      time: data.birth_time_known ? data.birth_time : null,
      location,
    };
  });

export const saveBirthDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: BirthDetailsSubmission) => input)
  .handler(async ({ data, context }) => {
    if (
      !data ||
      typeof data.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      typeof data.timeKnown !== "boolean" ||
      !isBirthLocation(data.location) ||
      (data.timeKnown && (typeof data.time !== "string" || !/^\d{2}:\d{2}:\d{2}$/.test(data.time)))
    )
      return { ok: false as const, message: "Check your birth date, time and city." };
    const { phase2 } = await import("./server/phase2/operations.server");
    const { ensureProfile } = await import("./server/phase2/profile.server");
    try {
      await ensureProfile(context.userId, context.displayName);
      await phase2.saveBirthDetails(context.userId, {
        ...data.location,
        date: data.date,
        time: data.timeKnown ? data.time : null,
        timeKnown: data.timeKnown,
      });
      return { ok: true as const };
    } catch (error) {
      const safe = publicError(error);
      return {
        ok: false as const,
        message:
          safe.code === "validation_error"
            ? safe.message
            : "Birth details could not be saved. Please try again.",
      };
    }
  });
