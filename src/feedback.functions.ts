import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";

const feedbackInput = z
  .object({
    score: z.number().int().min(1).max(5),
    section: z.enum(["Today", "Cosmic", "AURA", "Palm reading", "Something else"]),
    feedback: z.string().trim().max(2000),
  })
  .strict();

export const submitFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { score: number; section: string; feedback: string }) =>
    feedbackInput.parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("./integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("user_feedback")
      .insert({
        user_id: context.userId,
        score: data.score,
        section: data.section,
        feedback: data.feedback || null,
      })
      .abortSignal(AbortSignal.timeout(10_000));
    if (error) throw new Error("Feedback could not be saved.");
    return { ok: true };
  });
