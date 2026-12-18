export type BirthLocation = {
  label: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
};

export function isBirthLocation(value: unknown): value is BirthLocation {
  if (!value || typeof value !== "object") return false;
  const { label, city, country, latitude, longitude, timezone } = value as Partial<BirthLocation>;
  const validText = (text: unknown, max: number) =>
    typeof text === "string" && text.trim().length > 0 && text.length <= max;
  return (
    validText(label, 200) &&
    validText(city, 160) &&
    validText(country, 100) &&
    typeof latitude === "number" &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    longitude >= -180 &&
    longitude <= 180 &&
    validText(timezone, 100)
  );
}
