// Every route that calls the paid model must stop at the limit, before the call.

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), stream: vi.fn(), rpc: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class AnthropicMock {
    messages = { create: mocks.create, stream: mocks.stream };
  },
}));
vi.mock("@/lib/ai-provider", () => ({
  LOCAL_MODELS: {},
  LOCAL_TIMEOUT_MS: {},
  cloudAvailable: () => true,
  localOptions: () => ({}),
  preferredProvider: () => "cloud",
}));
vi.mock("@/lib/scan-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/scan-log")>()),
  recordScanLogs: vi.fn().mockResolvedValue("recorded"),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-id" } } }) },
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/lib/data", () => ({
  getCheckins: async () => [],
  getExercises: async () => [],
  getPlanSessionContext: async () => null,
  getProfile: async () => null,
  getRecentPlanSessionContexts: async () => [],
  getRecentWorkoutNotes: async () => [],
  getSessionWithSets: async () => null,
  getTrainingSets: async () => [],
}));
vi.mock("@/lib/plans", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/plans")>()),
  getActivePlan: async () => ({ id: "plan", name: "Plan", equipment: [], weeks: [], days: [] }),
  getPlanDayForToday: async () => null,
}));
vi.mock("@/lib/athlete-lifts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/athlete-lifts")>()),
  getAthleteLifts: async () => [],
}));
vi.mock("@/lib/plan-review", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/plan-review")>()),
  buildPlanReview: () => ({}),
}));
vi.mock("@/lib/plan-chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/plan-chat")>()),
  buildPlanChatSystem: () => "",
}));

import { POST as coach } from "@/app/api/coach/route";
import { POST as planChat } from "@/app/api/plan/chat/route";
import { POST as planIntake } from "@/app/api/plan/intake/route";
import { POST as planReview } from "@/app/api/plan/review/route";
import { POST as scan } from "@/app/api/scan/route";

const post = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const chat = { messages: [{ role: "user", content: "Should I deload?" }] };

beforeEach(() => {
  mocks.create.mockReset();
  mocks.stream.mockReset();
  mocks.rpc.mockReset().mockResolvedValue({ data: false, error: null });
});

describe("AI routes at the daily limit", () => {
  it.each([
    ["scan", "scan", () => scan(post({ images: ["data:image/jpeg;base64,YWJj"] }))],
    ["coach", "coach", () => coach(post(chat))],
    ["plan chat", "coach", () => planChat(post(chat))],
    ["plan intake", "coach", () => planIntake(post(chat))],
    ["plan review", "plan", () => planReview()],
  ])("%s answers 429 without calling the model", async (_name, surface, call) => {
    const response = await call();

    expect(response.status).toBe(429);
    expect((await response.json()).error).toContain("limit");
    expect(mocks.rpc).toHaveBeenCalledWith(
      "consume_ai_request",
      expect.objectContaining({ p_surface: surface }),
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
  });
});
