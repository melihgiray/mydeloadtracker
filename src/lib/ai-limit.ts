// Daily per-athlete caps on the routes that call a paid model. The count is
// kept in Postgres by consume_ai_request (migration 0022).

import type { createClient } from "@/lib/supabase/server";

export type AiSurface = "scan" | "coach" | "plan";

/** Requests per athlete per UTC day. Each can be overridden by env. */
const DEFAULT_LIMITS: Record<AiSurface, number> = {
  scan: 60,
  // Shared by the coach, the plan coach and the plan intake chat.
  coach: 60,
  // Shared by plan generation and the weekly review.
  plan: 10,
};

export const AI_LIMIT_MESSAGES: Record<AiSurface, string> = {
  scan: "You have reached today's scan limit. Log this set by hand.",
  coach: "You have reached today's coach limit. It resets at midnight UTC.",
  plan: "You have reached today's plan limit. It resets at midnight UTC.",
};

export function aiDailyLimit(surface: AiSurface): number {
  const raw = process.env[`AI_DAILY_LIMIT_${surface.toUpperCase()}`]?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : DEFAULT_LIMITS[surface];
}

/**
 * Count one request. False means the athlete is at the limit and the model
 * must not be called.
 *
 * Fails open: if the count cannot be taken (migration 0022 not applied yet, or
 * a database error) the request goes through and the error is logged, so a
 * deploy that lands before the migration does not take the coach down. Until
 * 0022 is applied there is therefore no limit.
 */
export async function consumeAiRequest(
  supabase: ReturnType<typeof createClient>,
  surface: AiSurface,
): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("consume_ai_request", {
      p_surface: surface,
      p_limit: aiDailyLimit(surface),
    });
    if (error) throw error;
    return data !== false;
  } catch (error) {
    console.error(`AI limit not enforced for ${surface}:`, error);
    return true;
  }
}
