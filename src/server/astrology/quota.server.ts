import { callPhase2Function } from "../phase2/database.server";

export async function reserveAstrologyQuota() {
  const limit = Number(process.env["ASTROLOGY_API_DAILY_LIMIT"] ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 10000) {
    throw new Error("Invalid astrology quota configuration.");
  }
  return callPhase2Function<boolean>("reserve_astrology_request", { p_daily_limit: limit });
}
