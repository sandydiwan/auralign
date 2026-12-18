import { askAuraAnswer, askAuraClarification } from "../aura.functions";

export type AuraContext = { source: "Cosmic" | "Today"; summary: string };

export function getAuraLinkContext(
  screen: string,
  link: Element,
  root: HTMLElement | null,
): AuraContext | undefined {
  if (!link.hasAttribute("data-ask-aura") || (screen !== "today" && screen !== "cosmic")) return;
  const selection = root?.ownerDocument.getSelection();
  if (root && selection?.rangeCount) {
    const range = selection.getRangeAt(0);
    const summary = selection.toString().trim();
    if (summary && root.contains(range.startContainer) && root.contains(range.endContainer)) {
      return { source: screen === "today" ? "Today" : "Cosmic", summary };
    }
  }
  if (screen === "today") {
    const priority = link.closest(".today-priority");
    const area = priority?.querySelector("[data-today-area]")?.textContent?.trim();
    const action = priority?.querySelector("[data-today-recommendation]")?.textContent?.trim();
    if (area && action)
      return { source: "Today", summary: `${area[0]!.toUpperCase()}${area.slice(1)} · ${action}` };
    const overview = root?.querySelector("[data-today-overview]")?.textContent?.trim();
    if (overview) return { source: "Today", summary: overview };
  }
  if (screen === "cosmic") {
    const section = link.getAttribute("data-ask-aura");
    if (section === "placements" || section === "personality") {
      const selector =
        section === "placements"
          ? "[data-cosmic-placements] .cosmic-placement"
          : "[data-cosmic-report] > *";
      const content = Array.from(root?.querySelectorAll(selector) ?? [], (node) =>
        section === "placements"
          ? Array.from(node.children, (child) => child.textContent?.trim())
              .filter(Boolean)
              .join(" · ")
          : node.textContent?.trim(),
      ).filter(Boolean);
      if (content.length) {
        const title = section === "placements" ? "Planetary overview" : "Personality report";
        return { source: "Cosmic", summary: [title, ...content].join("\n") };
      }
    }
    const rising = root?.querySelector("[data-cosmic-rising]")?.textContent?.trim();
    const moon = root?.querySelector("[data-cosmic-moon]")?.textContent?.trim();
    const reading = root?.querySelector("[data-cosmic-summary]")?.textContent?.trim();
    const placements = rising && moon ? `${rising} rising · Moon in ${moon}` : "";
    const summary = [placements, reading].filter(Boolean).join("\n");
    if (summary) return { source: "Cosmic", summary };
  }
  return undefined;
}

export function wireAura(
  root: HTMLElement,
  _navigate?: (path: string) => void,
  context?: AuraContext,
): () => void {
  const attachment = root.querySelector<HTMLElement>("[data-aura-context]");
  const remove = attachment?.querySelector("button");
  const clearContext = () => {
    context = undefined;
    if (attachment) attachment.hidden = true;
  };
  if (attachment) {
    attachment.hidden = !context;
    attachment.querySelector("[data-aura-context-title]")!.textContent = context
      ? `Context attached from ${context.source}`
      : "";
    attachment.querySelector("[data-aura-context-summary]")!.textContent = context?.summary ?? "";
  }
  const input = root.querySelector<HTMLInputElement>("#aura-input");
  const send = root.querySelector<HTMLButtonElement>('[aria-label="Send message"]');
  const status = root.querySelector<HTMLElement>("[data-aura-status]");
  const messages = root.querySelector<HTMLElement>("[data-aura-messages]");
  const followUps = root.querySelector<HTMLElement>("[data-aura-follow-ups]");
  if (!input || !send || !status || !messages || !followUps) return () => {};

  let initial: { conversationId: string; question: string; questions: string[] } | undefined;
  let firstAnswer: { reply: string; answer: string } | undefined;
  const followUpHistory: { question: string; answer: string }[] = [];
  let active = true;
  const showStatus = (text: string) => {
    status.textContent = text;
    status.hidden = !text;
  };
  messages.replaceChildren();
  followUps.textContent = "";
  input.value = "";
  input.readOnly = false;
  input.disabled = send.disabled = false;
  if (remove) remove.disabled = false;
  showStatus("");
  const submit = async () => {
    const question = input.value.trim();
    if (!question || send.disabled) return;
    input.readOnly = send.disabled = true;
    if (remove) remove.disabled = true;
    const message = root.ownerDocument.createElement("p");
    message.className = "aura-user-message";
    message.textContent = question;
    messages.append(message);
    showStatus(
      initial ? "Aura is preparing your answer…" : "Aura is preparing a clarifying question…",
    );
    const reading = context
      ? { context: { ...context, summary: context.summary.slice(0, 12000) } }
      : {};
    const request = initial
      ? askAuraAnswer({
          data: {
            conversationId: initial.conversationId,
            question: initial.question,
            clarification: { questions: initial.questions, reply: firstAnswer?.reply ?? question },
            followUps: [...followUpHistory],
            ...(firstAnswer ? { answer: firstAnswer.answer, followUp: question } : {}),
            ...reading,
          },
        })
      : askAuraClarification({ data: { question, ...reading } });
    const result = await request.catch(() => ({ status: "unavailable" }) as const);
    if (!active) return;
    switch (result.status) {
      case "clarified": {
        if ("conversationId" in result && typeof result.conversationId === "string")
          initial = {
            conversationId: result.conversationId,
            question,
            questions: result.questions,
          };
        break;
      }
      case "answered":
        if (firstAnswer) followUpHistory.push({ question, answer: result.answer });
        else firstAnswer = { reply: question, answer: result.answer };
        break;
      case "quota_exceeded":
        showStatus(`You’ve reached your limit of ${result.limit} Aura questions.`);
        break;
      case "ineligible":
        showStatus("An active Aura package is required.");
        break;
      case "rate_limited":
        showStatus("Please wait before asking Aura again.");
        break;
      default:
        showStatus(
          initial
            ? "Aura couldn’t prepare an answer. Try again."
            : "Aura couldn’t prepare a clarifying question. Try again.",
        );
    }
    if (result.status === "clarified" || result.status === "answered") {
      const response = root.ownerDocument.createElement("p");
      response.className = "aura-assistant-message";
      response.textContent =
        result.status === "clarified" ? (result.questions[0] ?? "") : result.answer;
      messages.append(response);
      const remaining = 2 - followUpHistory.length;
      followUps.textContent = firstAnswer
        ? remaining === 1
          ? "1 follow-up left"
          : `${remaining} follow-ups left`
        : "";
      input.value = "";
      input.readOnly = false;
      input.disabled = send.disabled = remaining === 0;
      if (remove) remove.disabled = remaining === 0;
      showStatus("");
      if (messages.parentElement)
        messages.parentElement.scrollTop = messages.parentElement.scrollHeight;
      return;
    }
    message.remove();
    input.readOnly = send.disabled = false;
    if (remove) remove.disabled = false;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    submit();
  };
  send.addEventListener("click", submit);
  remove?.addEventListener("click", clearContext);
  input.addEventListener("keydown", onKeyDown);
  return () => {
    active = false;
    send.removeEventListener("click", submit);
    remove?.removeEventListener("click", clearContext);
    input.removeEventListener("keydown", onKeyDown);
  };
}
