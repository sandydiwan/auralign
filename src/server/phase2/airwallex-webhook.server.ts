import { z } from "zod";
import { reconcileAirwallexEvent } from "./airwallex.server";

const eventSchema = z.object({
  name: z.string(),
  data: z.object({ id: z.string(), subscription_id: z.string().nullish() }),
});

export async function handleAirwallexWebhook(request: Request) {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const secret = process.env["AIRWALLEX_WEBHOOK_SECRET"]?.trim();
  if (!secret) return new Response(null, { status: 503 });

  const timestamp = request.headers.get("x-timestamp") ?? "";
  const signature = request.headers.get("x-signature") ?? "";
  if (
    !/^\d{13}$/.test(timestamp) ||
    Math.abs(Date.now() - Number(timestamp)) > 300_000 ||
    !/^[a-f0-9]{64}$/i.test(signature)
  )
    return new Response(null, { status: 401 });

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 256 * 1024) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    chunks.push(value);
  }

  const encoder = new TextEncoder();
  const prefix = encoder.encode(timestamp);
  const signedBody = new Uint8Array(prefix.length + length);
  signedBody.set(prefix);
  let offset = prefix.length;
  for (const chunk of chunks) {
    signedBody.set(chunk, offset);
    offset += chunk.length;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const digest = Uint8Array.from(signature.match(/../g) ?? [], (hex) => parseInt(hex, 16));
  if (!(await crypto.subtle.verify("HMAC", key, digest, signedBody)))
    return new Response(null, { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(signedBody.subarray(prefix.length)));
  } catch {
    return new Response(null, { status: 400 });
  }
  const event = eventSchema.safeParse(payload);
  if (!event.success) return new Response(null, { status: 400 });

  try {
    const { name, data } = event.data;
    if (
      name.startsWith("subscription.") ||
      ["billing_checkout.completed", "billing_checkout.cancelled", "invoice.payment.paid"].includes(
        name,
      )
    )
      await reconcileAirwallexEvent(name, data);
    return new Response(null, { status: 204 });
  } catch {
    console.error("Airwallex webhook reconciliation failed");
    return new Response(null, { status: 502 });
  }
}
