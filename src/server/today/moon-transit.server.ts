import { z } from "zod";
import { supabaseAdmin as db } from "../../integrations/supabase/client.server";
import { callPhase2Function } from "../phase2/database.server";

const twelveHours = 12 * 60 * 60 * 1000;
const zodiacSystem = "sidereal_lahiri";
const responseSchema = z.object({
  metadata: z.object({ ayanamsha: z.literal("lahiri") }),
  planets: z.array(z.object({ name: z.string() }).passthrough()),
});
const moonSchema = z.object({
  sign: z.enum([
    "Aries",
    "Taurus",
    "Gemini",
    "Cancer",
    "Leo",
    "Virgo",
    "Libra",
    "Scorpio",
    "Sagittarius",
    "Capricorn",
    "Aquarius",
    "Pisces",
  ]),
});

export async function loadMoonTransit() {
  const date = new Date().toISOString().slice(0, 10);
  const readFresh = async () => {
    const cutoff = new Date(Date.now() - twelveHours).toISOString();
    const { data, error } = await db
      .from("moon_transit")
      .select("*")
      .eq("date", date)
      .eq("zodiac_system", zodiacSystem)
      .gt("timestamp", cutoff)
      .order("timestamp", { ascending: false })
      .limit(1)
      .abortSignal(AbortSignal.timeout(5_000))
      .maybeSingle();
    if (error) throw error;
    return data;
  };

  const cached = await readFresh();
  if (cached) return cached;

  const key = process.env["FREEASTRO_API_KEY"]?.trim();
  if (!key) throw new Error("FreeAstroAPI key is missing.");

  const workKey = `moon_transit:${zodiacSystem}:${date}`;
  const lease = await callPhase2Function<string | null>("claim_cosmic_generation", {
    p_key: workKey,
  });
  if (!lease) {
    const deadline = Date.now() + 9_000;
    do {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const refreshed = await readFresh();
      if (refreshed) return refreshed;
    } while (Date.now() < deadline);
    throw new Error("Moon transit refresh unavailable.");
  }

  let done = false;
  try {
    const refreshed = await readFresh();
    if (refreshed) {
      done = true;
      return refreshed;
    }

    const instant = new Date();
    const timestamp = instant.toISOString();
    if (timestamp.slice(0, 10) !== date) return await loadMoonTransit();
    const response = await fetch("https://api.freeastroapi.com/api/v2/vedic/chart", {
      method: "POST",
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        year: instant.getUTCFullYear(),
        month: instant.getUTCMonth() + 1,
        day: instant.getUTCDate(),
        hour: instant.getUTCHours(),
        minute: instant.getUTCMinutes(),
        // The chart endpoint requires coordinates. Only the geocentric Moon sign is used.
        lat: 0,
        lng: 0,
        tz_str: "UTC",
        ayanamsha: "lahiri",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Moon transit provider request failed.");
    const { planets } = responseSchema.parse(await response.json());
    const moon = moonSchema.parse(planets.find(({ name }) => name === "Moon"));
    const transit = { date, moon_zodiac: moon.sign, timestamp, zodiac_system: zodiacSystem };
    const { error } = await db
      .from("moon_transit")
      .insert(transit)
      .abortSignal(AbortSignal.timeout(5_000));
    if (error) throw error;
    done = true;
    return transit;
  } finally {
    await callPhase2Function("finish_cosmic_generation", {
      p_key: workKey,
      p_lease: lease,
      p_done: done,
    }).catch(() => undefined);
  }
}
