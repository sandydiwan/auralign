import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";

const userText = z.string().trim().min(1).max(4000);
const readingContext = z
  .object({
    source: z.enum(["Today", "Cosmic"]),
    summary: z.string().trim().min(1).max(12000),
  })
  .optional();
const clarificationInput = z.object({ question: userText, context: readingContext }).strict();
const answerInput = clarificationInput
  .extend({
    conversationId: z.string().uuid(),
    clarification: z
      .object({
        questions: z.array(z.string().trim().min(1).max(500)).length(1),
        reply: userText,
      })
      .strict(),
    answer: z.string().trim().min(1).max(6000).optional(),
    followUps: z
      .array(
        z
          .object({
            question: userText,
            answer: z.string().trim().min(1).max(6000),
          })
          .strict(),
      )
      .max(1),
    followUp: userText.optional(),
  })
  .refine(
    ({ answer, followUps, followUp }) =>
      Boolean(answer) === Boolean(followUp) && (Boolean(followUp) || followUps.length === 0),
  );

export const askAuraClarification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: z.input<typeof clarificationInput>) => clarificationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { clarifyAura } = await import("./server/aura/clarification.server");
    const input = {
      question: data.question,
      ...(data.context ? { context: data.context } : {}),
    };
    const result = await clarifyAura(context.userId, input);
    if (result.status !== "clarified") return result;
    const { startAuraHistory } = await import("./server/aura/history.server");
    const conversationId = await startAuraHistory(
      context.userId,
      input.question,
      result.questions[0]!,
    );
    return { ...result, conversationId };
  });

export const askAuraAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: z.input<typeof answerInput>) => answerInput.parse(input))
  .handler(async ({ data, context }) => {
    const { answerAura } = await import("./server/aura/clarification.server");
    const { readAuraHistoryTurn, appendAuraHistory } = await import("./server/aura/history.server");
    const { conversationId, context: reading, followUp } = data;
    const turn = await readAuraHistoryTurn(context.userId, conversationId);
    const version = followUp ? 2 + data.followUps.length : 1;
    const question = followUp ?? data.clarification.reply;
    if (!turn) return { status: "unavailable" } as const;
    if (turn.version === version + 1 && turn.messages[version * 2]?.text === question)
      return { status: "answered", answer: turn.messages[version * 2 + 1]!.text } as const;
    if (turn.version !== version) return { status: "unavailable" } as const;
    const result = await answerAura(context.userId, {
      question: turn.messages[0]!.text,
      clarification: {
        questions: [turn.messages[1]!.text],
        reply: turn.messages[2]?.text ?? question,
      },
      ...(followUp ? { answer: turn.messages[3]!.text, followUp } : {}),
      followUps:
        version === 3 ? [{ question: turn.messages[4]!.text, answer: turn.messages[5]!.text }] : [],
      ...(reading ? { context: reading } : {}),
    });
    if (result.status === "answered")
      await appendAuraHistory(context.userId, conversationId, turn, question, result.answer);
    return result;
  });

export const getAuraHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadAuraHistory } = await import("./server/aura/history.server");
    const { loadCurrentPackage } = await import("./server/phase2/profile.server");
    const [conversations, currentPackage] = await Promise.all([
      loadAuraHistory(context.userId).catch(() => null),
      loadCurrentPackage(context.userId).catch(() => null),
    ]);
    return { conversations, packageName: currentPackage?.name ?? null };
  });
