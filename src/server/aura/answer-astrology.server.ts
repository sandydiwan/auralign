import { supabaseAdmin as db } from "../../integrations/supabase/client.server";

export async function loadAuraAnswerAstrology(userId: string, now = new Date()) {
  const signal = AbortSignal.timeout(10_000);
  const { data: birth, error } = await db
    .from("birth_details")
    .select("id")
    .eq("user_id", userId)
    .eq("is_current", true)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw new Error("Aura birth details could not be loaded.");
  if (!birth) return { birth_chart_placements: [], sookshma_dashas: [] };

  const end = new Date(now);
  const month = end.getUTCMonth();
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  if (end.getUTCMonth() !== month) end.setUTCDate(0);
  const [chart, dashas] = await Promise.all([
    db
      .from("astrology_charts")
      .select("placements")
      .eq("birth_detail_id", birth.id)
      .eq("chart_type", "D1")
      .order("created_at", { ascending: false })
      .limit(1)
      .abortSignal(signal)
      .maybeSingle(),
    db
      .from("user_dashas_aura")
      .select(
        "maha_dasa,maha_start_at,maha_end_at,antar_dasa,antar_start_at,antar_end_at,pratyantar_dasa,pratyantar_start_at,pratyantar_end_at,sookshma_antar_dasa,sookshma_start_at,sookshma_end_at",
      )
      .eq("birth_detail_id", birth.id)
      .gt("sookshma_end_at", now.toISOString())
      .lt("sookshma_start_at", end.toISOString())
      .order("sookshma_start_at", { ascending: true })
      .abortSignal(signal),
  ]);
  if (chart.error || dashas.error) throw new Error("Aura astrology data could not be loaded.");
  return {
    birth_chart_placements: chart.data?.placements ?? [],
    sookshma_dashas: dashas.data ?? [],
  };
}
