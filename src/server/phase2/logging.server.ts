import { callPhase2Function } from "./database.server";

const allowedMetadataKeys = new Set([
  "route",
  "operation",
  "provider",
  "result",
  "reason_code",
  "http_status",
  "feature",
]);
function safeMetadata(metadata: Record<string, unknown> | null | undefined) {
  if (!metadata) return {};
  return Object.fromEntries(
    Object.entries(metadata)
      .filter(
        ([key, value]) =>
          allowedMetadataKeys.has(key) && ["string", "number", "boolean"].includes(typeof value),
      )
      .map(([key, value]) => [key, typeof value === "string" ? value.slice(0, 120) : value]),
  );
}

export async function logSecurityEvent(input: {
  userId?: string | null;
  sessionId?: string | null;
  eventType: string;
  severity: string;
  route?: string | null;
  ipHash?: string | null;
  metadata?: Record<string, unknown>;
}) {
  return callPhase2Function<string>("log_security_event", {
    p_user_id: input.userId ?? null,
    p_session_id: input.sessionId ?? null,
    p_event_type: input.eventType.slice(0, 80),
    p_severity: input.severity.slice(0, 20),
    p_request_path: input.route?.slice(0, 300) ?? null,
    p_ip_hash: input.ipHash ?? null,
    p_metadata: safeMetadata(input.metadata),
  });
}

export async function logApiUsage(input: {
  userId?: string | null;
  sessionId?: string | null;
  provider: string;
  operation: string;
  model: string;
  requestId?: string | null;
  status: string;
  httpStatus?: number | null;
  durationMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  estimatedCostUsd?: number | null;
  errorCode?: string | null;
}) {
  return callPhase2Function<string>("log_api_usage", {
    p_user_id: input.userId ?? null,
    p_session_id: input.sessionId ?? null,
    p_provider: input.provider.slice(0, 80),
    p_operation: input.operation.slice(0, 120),
    p_model: input.model.slice(0, 120),
    p_request_id: input.requestId?.slice(0, 160) ?? null,
    p_input_tokens: input.inputTokens ?? null,
    p_output_tokens: input.outputTokens ?? null,
    p_estimated_cost_usd: input.estimatedCostUsd ?? null,
    p_duration_ms: input.durationMs ?? null,
    p_http_status: input.httpStatus ?? null,
    p_status: input.status.slice(0, 40),
    p_error_code: input.errorCode?.slice(0, 120) ?? null,
  });
}
