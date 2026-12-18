import { afterEach, expect, it, vi } from "vitest";
import { answerAura, clarifyAura } from "./clarification.server";

const mock = vi.hoisted(() => ({
  from: vi.fn(),
  checkEntitlement: vi.fn(),
  rateLimit: vi.fn(),
  appendFile: vi.fn(),
  mkdir: vi.fn(),
}));
vi.mock("../../integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mock.from },
}));
vi.mock("../phase2/operations.server", () => ({ phase2: mock }));
vi.mock("node:fs/promises", () => ({ appendFile: mock.appendFile, mkdir: mock.mkdir }));

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  [{ question: "What matters most?" }, "clarified"],
  [{ questions: ["What matters most?", "When do you need to decide?"] }, "unavailable"],
  [{ question: "Here is my advice." }, "unavailable"],
] as const)("validates the clarification %j before returning %s", async (output, status) => {
  mock.checkEntitlement.mockResolvedValue([
    { eligible: true, questions_used: 0, questions_reserved: 0, question_limit: 10 },
  ]);
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        model: "configured-model",
        system_prompt:
          "Stored prompt. Ask exactly two relevant questions to better understand the user.",
        user_prompt_template: "Clarify {{question}}.",
      },
      error: null,
    }),
  };
  mock.from.mockReturnValue(query);
  vi.stubEnv("PALM_VISION_API_KEY", "test");
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv(
    "SUPABASE_URL",
    status === "clarified" ? "http://127.0.0.1:54321" : "https://example.com",
  );
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(output) } }],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const result = await clarifyAura("user", { question: "Should I change jobs?" });
  expect(result).toEqual(
    status === "clarified" ? { status, questions: [output.question] } : { status },
  );
  expect(query.eq).toHaveBeenCalledWith("prompt_code", "aura_clarification");
  const payload = JSON.parse(fetchMock.mock.calls[0]?.[1].body);
  if (status === "clarified") {
    const [path, line] = mock.appendFile.mock.calls[0]!;
    expect(path).toBe("logs/ask-aura-prompts.log");
    expect(line).toBe(fetchMock.mock.calls[0]?.[1].body + "\n");
  } else {
    expect(mock.appendFile).not.toHaveBeenCalled();
  }
  expect(payload.model).toBe("configured-model");
  expect(payload.messages[0].content).toContain("Stored prompt.");
  expect(payload.messages[0].content).not.toContain("Ask exactly two");
  expect(payload.response_format.json_schema.schema.required).toEqual(["question"]);
  expect(payload.messages[0].content).toContain(
    "Never request, confirm, or ask the user to correct birth details",
  );
  expect(payload.messages[1].content).toContain('Clarify "Should I change jobs?".');
});

it("checks the package allowance before calling the model", async () => {
  mock.checkEntitlement.mockResolvedValue([
    { eligible: true, questions_used: 9, questions_reserved: 1, question_limit: 10 },
  ]);
  await expect(clarifyAura("user", { question: "Should I change jobs?" })).resolves.toEqual({
    status: "quota_exceeded",
    limit: 10,
  });
  expect(mock.from).not.toHaveBeenCalled();
});

it("adds the current birth chart and one year of Sookshma periods to the answer prompt", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T08:00:00Z"));
  mock.checkEntitlement.mockResolvedValue([
    { eligible: true, questions_used: 0, questions_reserved: 0, question_limit: 10 },
  ]);
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        model: "configured-model",
        system_prompt: "Use the supplied context.",
        user_prompt_template: "{{aura_answer_json}}",
      },
      error: null,
    }),
  };
  const placements = [{ name: "Moon", zodiac_sign_name: "Pisces", house_number: 5 }];
  const periods = [{ sookshma_antar_dasa: "Mercury" }];
  const birthQuery = {
    ...query,
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "current-birth" }, error: null }),
  };
  const chartQuery = {
    ...query,
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { placements }, error: null }),
  };
  const dashaQuery = {
    ...query,
    eq: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockResolvedValue({ data: periods, error: null }),
  };
  mock.from.mockImplementation(
    (table: string) =>
      ({
        birth_details: birthQuery,
        astrology_charts: chartQuery,
        user_dashas_aura: dashaQuery,
      })[table] ?? query,
  );
  vi.stubEnv("PALM_VISION_API_KEY", "test");
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: '{"answer":"Focus on interview practice."}' },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const input = {
    question: "What should I focus on?",
    clarification: {
      questions: ["Where are you in the hiring process?"],
      reply: "I have interviews.",
    },
    followUps: [],
  };
  await expect(answerAura("user", input)).resolves.toEqual({
    status: "answered",
    answer: "Focus on interview practice.",
  });
  expect(query.eq).toHaveBeenCalledWith("prompt_code", "aura_answer");
  const payload = JSON.parse(fetchMock.mock.calls[0]?.[1].body);
  expect(JSON.parse(payload.messages[1].content)).toEqual({
    ...input,
    birth_chart_placements: placements,
    sookshma_dashas: periods,
  });
  expect(birthQuery.eq.mock.calls).toEqual([
    ["user_id", "user"],
    ["is_current", true],
  ]);
  expect(chartQuery.eq).toHaveBeenCalledWith("birth_detail_id", "current-birth");
  expect(dashaQuery.eq).toHaveBeenCalledWith("birth_detail_id", "current-birth");
  expect(dashaQuery.gt).toHaveBeenCalledWith("sookshma_end_at", "2026-12-01T08:00:00.000Z");
  expect(dashaQuery.lt).toHaveBeenCalledWith("sookshma_start_at", "2027-12-01T08:00:00.000Z");
  expect(payload.response_format.json_schema.schema.required).toEqual(["answer"]);
});
