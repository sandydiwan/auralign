// Local-only MediaPipe image gate. No photograph is sent to the asset CDN.
type Point = { x: number; y: number; z: number };
type Detector = {
  detect(image: ImageBitmap): {
    landmarks: Point[][];
    handedness: { categoryName: string; score: number }[][];
  };
  close(): void;
};
const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
export async function preparePalm(file: File): Promise<{ image: string; hand: "left" | "right" }> {
  const bitmap = await createImageBitmap(file);
  let detector: Detector | undefined;
  try {
    if (Math.min(bitmap.width, bitmap.height) < 640)
      throw Error("Use a photo at least 640 pixels on each side.");
    const url = base + "/vision_bundle.mjs";
    const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ url);
    detector = (await HandLandmarker.createFromOptions(
      await FilesetResolver.forVisionTasks(base + "/wasm"),
      {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
      },
    )) as Detector;
    const { landmarks: hands, handedness } = detector.detect(bitmap);
    if (hands.length !== 1 || hands[0]?.length !== 21)
      throw Error("Show exactly one open hand, with the entire hand visible.");
    const points = hands[0];
    if (points.some((p) => p.x < 0.015 || p.y < 0.015 || p.x > 0.985 || p.y > 0.985))
      throw Error("Move your hand away from the image edges.");
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    if (Math.max(...xs) - Math.min(...xs) < 0.25 || Math.max(...ys) - Math.min(...ys) < 0.25)
      throw Error("Move closer so your palm fills more of the photograph.");
    const side = handedness?.[0]?.[0];
    if (
      !side ||
      (side.categoryName !== "Left" && side.categoryName !== "Right") ||
      !Number.isFinite(side.score) ||
      side.score < 0.7
    ) {
      throw Error(
        "We couldn’t tell which hand is shown. Retake the photo with your palm and thumb fully visible.",
      );
    }
    // Preserve full palm and fingers; strip metadata and reduce oversized photos.
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Photo preparation unavailable.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return {
      image: canvas.toDataURL("image/jpeg", 0.94),
      hand: side.categoryName === "Left" ? "left" : "right",
    };
  } finally {
    detector?.close();
    bitmap.close();
  }
}
