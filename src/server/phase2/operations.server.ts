import { AppError } from "./errors";
import { callPhase2Function } from "./database.server";
import { validateBirthDateTime, type BirthDateTimeInput } from "./birth-details";
import { auraSourceForNewConversation } from "./aura-source";

/** Callers must pass identity from requireSupabaseAuth claims, never form data. */
export const phase2 = {
  saveBirthDetails: (
    userId: string,
    input: BirthDateTimeInput & {
      city: string;
      country: string;
      latitude: number;
      longitude: number;
    },
  ) => {
    const valid = validateBirthDateTime(input);
    if (
      !Number.isFinite(input.latitude) ||
      input.latitude < -90 ||
      input.latitude > 90 ||
      !Number.isFinite(input.longitude) ||
      input.longitude < -180 ||
      input.longitude > 180
    ) {
      throw new AppError("validation_error", "Enter a valid birth location.");
    }
    return callPhase2Function<string>("save_birth_details", {
      p_user_id: userId,
      p_birth_date: valid.date,
      p_birth_time: valid.time,
      p_birth_time_known: valid.timeKnown,
      p_birth_city: input.city,
      p_birth_country: input.country,
      p_latitude: input.latitude,
      p_longitude: input.longitude,
      p_birth_timezone: valid.timezone,
      p_utc_offset_minutes: valid.utcOffsetMinutes,
    });
  },
  completeOnboarding: (userId: string) =>
    callPhase2Function<string>("complete_onboarding", { p_user_id: userId }),
  checkEntitlement: (userId: string) =>
    callPhase2Function<
      {
        eligible: boolean;
        subscription_id: string | null;
        period_start: string | null;
        period_end: string | null;
        question_limit: number;
        questions_used: number;
        questions_reserved: number;
      }[]
    >("check_subscription_entitlement", { p_user_id: userId }),
  /** Call only from a handler that has already verified the Stripe event signature. */
  activateFreeTrial: (input: {
    userId: string;
    planPriceId: string;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    trialStart: string;
    trialEnd: string;
  }) =>
    callPhase2Function<string>("activate_free_trial", {
      p_user_id: input.userId,
      p_plan_price_id: input.planPriceId,
      p_stripe_customer_id: input.stripeCustomerId,
      p_stripe_subscription_id: input.stripeSubscriptionId,
      p_trial_start: input.trialStart,
      p_trial_end: input.trialEnd,
    }),
  reserveAuraQuestion: (input: {
    userId: string;
    idempotencyKey: string;
    birthDetailId: string;
    sourceScreen: string;
    sourceSection: string;
    message: string;
    dailyPredictionId?: string;
    cosmicReportId?: string;
  }) =>
    callPhase2Function("reserve_aura_question", {
      p_user_id: input.userId,
      p_idempotency_key: input.idempotencyKey,
      p_birth_detail_id: input.birthDetailId,
      p_source_screen: auraSourceForNewConversation(input.sourceScreen),
      p_source_section: input.sourceSection,
      p_user_message: input.message,
      p_daily_prediction_id: input.dailyPredictionId ?? null,
      p_cosmic_report_id: input.cosmicReportId ?? null,
    }),
  recordAuraClarification: (
    userId: string,
    conversationId: string,
    userMessage: string,
    assistantMessage: string,
  ) =>
    callPhase2Function<number>("record_aura_clarification", {
      p_user_id: userId,
      p_conversation_id: conversationId,
      p_user_message: userMessage,
      p_assistant_message: assistantMessage,
    }),
  renewAuraQuestionReservation: (userId: string, conversationId: string) =>
    callPhase2Function<string>("renew_aura_question_reservation", {
      p_user_id: userId,
      p_conversation_id: conversationId,
    }),
  completeAuraQuestion: (
    userId: string,
    conversationId: string,
    answer: string,
    model: string | null,
    inputTokens: number | null,
    outputTokens: number | null,
  ) =>
    callPhase2Function<boolean>("complete_aura_question", {
      p_user_id: userId,
      p_conversation_id: conversationId,
      p_final_answer: answer,
      p_model: model,
      p_input_tokens: inputTokens,
      p_output_tokens: outputTokens,
    }),
  releaseAuraQuestion: (userId: string, conversationId: string) =>
    callPhase2Function<boolean>("release_aura_question", {
      p_user_id: userId,
      p_conversation_id: conversationId,
    }),
  reserveDailyPrediction: (
    userId: string,
    birthDetailId: string,
    chartId: string,
    locale: string,
  ) =>
    callPhase2Function("reserve_daily_prediction", {
      p_user_id: userId,
      p_birth_detail_id: birthDetailId,
      p_natal_chart_id: chartId,
      p_locale: locale,
    }),
  rateLimit: async (
    operation: string,
    subjectHash: string,
    limit: number,
    windowSeconds: number,
  ) => {
    const [result] = await callPhase2Function<
      { allowed: boolean; hit_count: number; retry_after_seconds: number }[]
    >("consume_rate_limit", {
      p_operation: operation,
      p_subject_hash: subjectHash,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (!result?.allowed) throw new AppError("rate_limited", "Please wait before trying again.");
    return result;
  },
};
