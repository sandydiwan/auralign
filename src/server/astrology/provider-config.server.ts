export function getAstrologyProviderConfig() {
  const key = process.env["ASTROLOGY_API_KEY"]?.trim();
  const base = process.env["ASTROLOGY_API_BASE_URL"]?.trim().replace(/\/+$/, "");
  if (!key || base !== "https://json.freeastrologyapi.com") {
    throw new Error("Astrology provider is not configured.");
  }
  return { key, base };
}
