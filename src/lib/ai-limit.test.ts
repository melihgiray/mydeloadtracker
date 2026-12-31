import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiDailyLimit, consumeAiRequest } from "@/lib/ai-limit";

type Client = Parameters<typeof consumeAiRequest>[0];
const clientWith = (rpc: unknown) => ({ rpc }) as unknown as Client;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("daily AI limits", () => {
  it("asks the database to count against the surface's limit", async () => {
    vi.stubEnv("AI_DAILY_LIMIT_SCAN", "7");
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });

    expect(await consumeAiRequest(clientWith(rpc), "scan")).toBe(true);
    expect(rpc).toHaveBeenCalledWith("consume_ai_request", { p_surface: "scan", p_limit: 7 });
  });

  it("blocks when the database says the limit is reached", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    expect(await consumeAiRequest(clientWith(rpc), "coach")).toBe(false);
  });

  it("lets the request through and logs when the count cannot be taken", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await consumeAiRequest(clientWith(rpc), "plan")).toBe(true);
    expect(console.error).toHaveBeenCalled();
  });

  it("treats 0 as off and ignores an unreadable override", () => {
    vi.stubEnv("AI_DAILY_LIMIT_COACH", "0");
    expect(aiDailyLimit("coach")).toBe(0);
    vi.stubEnv("AI_DAILY_LIMIT_COACH", "lots");
    expect(aiDailyLimit("coach")).toBe(60);
  });
});
