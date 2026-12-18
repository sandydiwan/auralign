import { describe, expect, it } from "vitest";
import { auraSourceForNewConversation } from "./aura-source";
import {
  applicationSessionCookieOptions,
  applicationSessionCookieName,
  isInvalidApplicationSession,
} from "./session.server";
import { AppError } from "./errors";

describe("phase 2 security primitives", () => {
  it("maps a new History conversation to Aura and rejects unknown sources", () => {
    expect(auraSourceForNewConversation("history")).toBe("aura");
    expect(auraSourceForNewConversation("cosmic")).toBe("cosmic");
    expect(() => auraSourceForNewConversation("untrusted")).toThrow();
  });

  it("uses a host-only HttpOnly cookie and requires Secure in production", () => {
    const options = applicationSessionCookieOptions(3600, true);
    expect(options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
    expect(options).not.toHaveProperty("domain");
    expect(applicationSessionCookieName()).toMatch(/auralign_app_session/);
  });

  it("treats a missing or expired cookie session as replaceable during account/session transitions", () => {
    expect(isInvalidApplicationSession(new AppError("unauthorized", "invalid"))).toBe(true);
    expect(isInvalidApplicationSession(new AppError("expired_session", "expired"))).toBe(true);
    expect(isInvalidApplicationSession(new AppError("internal_error", "backend"))).toBe(false);
  });
});
