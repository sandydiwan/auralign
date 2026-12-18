import { describe, expect, it, vi } from "vitest";
import screenHtml from "@/screens/palm-scan.html?raw";
import { openPalmCamera, wirePalmScan } from "@/screens/palm-scan";

function renderScreen(): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = screenHtml;
  return host;
}

function cameraInput(root: HTMLElement): HTMLInputElement {
  const input = root.querySelector<HTMLInputElement>('input[type="file"][data-palm-camera]');
  if (!input) throw new Error("Missing camera input");
  return input;
}

function frame(root: HTMLElement): HTMLElement {
  const el = root.querySelector<HTMLElement>(".palm-frame");
  if (!el) throw new Error("Missing palm frame");
  return el;
}

describe("Palm scan camera", () => {
  it("asks the phone for the rear camera, not the photo library", () => {
    const input = cameraInput(renderScreen());
    expect(input.getAttribute("capture")).toBe("environment");
    expect(input.getAttribute("accept")).toBe("image/*");
  });

  it("opens the camera when the centre frame is tapped", () => {
    const root = renderScreen();
    const cleanup = wirePalmScan(root);
    const click = vi.spyOn(cameraInput(root), "click").mockImplementation(() => {});

    frame(root).click();
    expect(click).toHaveBeenCalledTimes(1);

    cleanup();
  });

  it("opens the camera on Enter or Space for keyboard users", () => {
    const root = renderScreen();
    const cleanup = wirePalmScan(root);
    const click = vi.spyOn(cameraInput(root), "click").mockImplementation(() => {});

    frame(root).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    frame(root).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(click).toHaveBeenCalledTimes(2);

    cleanup();
  });

  it("does nothing without the hidden input", () => {
    const root = renderScreen();
    cameraInput(root).remove();
    expect(openPalmCamera(root)).toBe(false);
  });
});
