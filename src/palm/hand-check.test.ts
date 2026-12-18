import { afterEach, describe, expect, it, vi } from "vitest";
import { preparePalm } from "./hand-check";

describe("local palm photo gate", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects low-resolution photos before loading MediaPipe or sending anything", async () => {
    const bitmap = { width: 500, height: 900, close: vi.fn() } as unknown as ImageBitmap;
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));

    await expect(
      preparePalm(new File(["photo"], "palm.jpg", { type: "image/jpeg" })),
    ).rejects.toThrow("Use a photo at least 640 pixels on each side.");
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
