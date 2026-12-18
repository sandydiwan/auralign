import { getAstrologyProviderConfig } from "./astrology/provider-config.server";
import { isBirthLocation, type BirthLocation } from "../birth-location";
import { reserveAstrologyQuota } from "./astrology/quota.server";
const results = new Map<string, { expires: number; locations: BirthLocation[] }>();
const pending = new Map<string, Promise<BirthLocation[]>>();
const requestTimes: number[] = [];

async function fetchCities(
  query: string,
  { key, base }: ReturnType<typeof getAstrologyProviderConfig>,
) {
  if (!(await reserveAstrologyQuota())) throw new Error("City lookup temporarily unavailable.");
  const response = await fetch(`${base}/geo-details`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({ location: query }),
    signal: AbortSignal.timeout(5_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("City lookup unavailable.");

  const places: unknown = await response.json();
  if (!Array.isArray(places)) throw new Error("City lookup unavailable.");
  const locations = new Map<string, BirthLocation>();
  for (const place of places) {
    const location = {
      label: place?.complete_name,
      city: place?.location_name,
      country: place?.country,
      latitude: place?.latitude,
      longitude: place?.longitude,
      timezone: place?.timezone,
    };
    if (isBirthLocation(location) && !locations.has(location.label)) {
      locations.set(location.label, location);
      if (locations.size === 8) break;
    }
  }
  return [...locations.values()];
}

export async function findBirthCities(query: string) {
  const config = getAstrologyProviderConfig();

  const key = query.toLowerCase();
  const now = Date.now();
  const cached = results.get(key);
  if (cached && cached.expires > now) return cached.locations;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  // Each uncached provider request uses a credit. Bound the rate per server instance.
  while (requestTimes.length && requestTimes[0]! <= now - 60_000) requestTimes.shift();
  if (requestTimes.length >= 30) throw new Error("City lookup unavailable.");
  requestTimes.push(now);

  const request = fetchCities(query, config)
    .then((locations) => {
      results.delete(key);
      if (results.size >= 200) results.delete(results.keys().next().value!);
      results.set(key, { locations, expires: Date.now() + 10 * 60_000 });
      return locations;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
