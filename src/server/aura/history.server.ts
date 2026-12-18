import { z } from "zod";
import { supabaseAdmin as db } from "../../integrations/supabase/client.server";

const transcript = z.array(z.object({ role: z.enum(["You", "AURA"]), text: z.string() }));
const timeout = () => AbortSignal.timeout(10_000);

export async function startAuraHistory(userId: string, question: string, clarification: string) {
  const { data, error } = await db
    .from("aura_chat_history")
    .insert({
      user_id: userId,
      messages: [
        { role: "You", text: question },
        { role: "AURA", text: clarification },
      ],
    })
    .select("id")
    .abortSignal(timeout())
    .single();
  if (error) throw new Error("Aura conversation could not be saved.");
  return data.id;
}

export async function readAuraHistoryTurn(userId: string, id: string) {
  const { data, error } = await db
    .from("aura_chat_history")
    .select("messages,version")
    .eq("user_id", userId)
    .eq("id", id)
    .abortSignal(timeout())
    .maybeSingle();
  if (error) throw new Error("Aura conversation could not be loaded.");
  return data ? { version: data.version, messages: transcript.parse(data.messages) } : null;
}

export async function appendAuraHistory(
  userId: string,
  id: string,
  turn: NonNullable<Awaited<ReturnType<typeof readAuraHistoryTurn>>>,
  question: string,
  answer: string,
) {
  const { data, error } = await db
    .from("aura_chat_history")
    .update({
      version: turn.version + 1,
      messages: [...turn.messages, { role: "You", text: question }, { role: "AURA", text: answer }],
    })
    .eq("user_id", userId)
    .eq("id", id)
    .eq("version", turn.version)
    .select("id")
    .abortSignal(timeout())
    .maybeSingle();
  if (error || !data) throw new Error("Aura conversation could not be updated.");
}

export async function loadAuraHistory(userId: string) {
  const now = new Date();
  const cutoff = new Date(now);
  // Clamp to the last day of the target month when the current day doesn't exist there.
  cutoff.setUTCMonth(now.getUTCMonth() - 2, 0);
  cutoff.setUTCDate(Math.min(now.getUTCDate(), cutoff.getUTCDate()));
  const since = cutoff.toISOString();
  const [current, previous] = await Promise.all([
    db
      .from("aura_chat_history")
      .select("id,created_at,messages")
      .eq("user_id", userId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .abortSignal(timeout()),
    db
      .from("aura_conversations")
      .select("id,title,created_at,aura_messages(role,content,sequence_number)")
      .eq("user_id", userId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .abortSignal(timeout()),
  ]);
  if (current.error || previous.error) throw new Error("Aura history could not be loaded.");
  return [
    ...current.data.map((row) => {
      const messages = transcript.parse(row.messages);
      return {
        id: row.id,
        date: row.created_at,
        subject: messages[0]?.text ?? "Aura conversation",
        messages,
      };
    }),
    ...previous.data
      .filter((row) => row.aura_messages.length > 0)
      .map((row) => ({
        id: row.id,
        date: row.created_at,
        subject: row.title || "Aura conversation",
        messages: [...row.aura_messages]
          .sort((a, b) => a.sequence_number - b.sequence_number)
          .map((message) => ({
            role: message.role === "user" ? ("You" as const) : ("AURA" as const),
            text: message.content,
          })),
      })),
  ];
}
