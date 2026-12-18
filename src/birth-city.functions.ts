import { createServerFn } from "@tanstack/react-start";

export const searchBirthCities = createServerFn({ method: "POST" })
  .validator((input: string) => {
    const query = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
    if (query.length < 3 || query.length > 100) throw new Error("Enter a city or town.");
    return query;
  })
  .handler(async ({ data }) => {
    const { findBirthCities } = await import("./server/birth-city.server");
    return findBirthCities(data);
  });
