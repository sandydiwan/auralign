import { describe, expect, it } from "vitest";
import { decideEntry } from "./decision";

describe("entry routing priority", () => {
  it("shows Welcome to a signed-out visitor", () => {
    expect(decideEntry(null)).toBe("/");
  });

  it.each([
    [false, false, "/birth-details"],
    [false, true, "/birth-details"],
    [true, false, "/cosmic"],
    [true, true, "/today"],
  ] as const)("routes birth=%s entitled=%s to %s", (birth, entitled, destination) => {
    expect(decideEntry({ hasBirthDetails: birth, hasDailyEntitlement: entitled })).toBe(
      destination,
    );
  });
});
