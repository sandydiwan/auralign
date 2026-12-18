import { getAuraHistory } from "../aura.functions";
import { newestFirst, sampleConversations, type HistoryConversation } from "./history-data";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character] ?? character;
  });

function renderConversations(conversations: HistoryConversation[]) {
  return newestFirst(conversations)
    .map((conversation) => {
      const date = new Date(conversation.date);
      const label = new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Singapore",
      }).format(date);
      return `<section class="history-day" aria-label="${label}">
      <h2><time datetime="${escape(conversation.date)}">${label}</time></h2>
      <details class="history-entry">
        <summary><span class="history-subject"><span>${escape(conversation.subject)}</span></span><svg class="history-chevron" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m6 9 6 6 6-6"/></svg></summary>
        <div class="history-transcript" aria-label="Full conversation">${conversation.messages.map((message) => `<div class="history-message ${message.role === "You" ? "history-user" : "history-assistant"}"><span class="history-speaker">${message.role}</span><p>${escape(message.text)}</p></div>`).join("")}</div>
      </details>
    </section>`;
    })
    .join("");
}

export function renderSampleHistory(shell: string) {
  return shell.replace("<!-- CONVERSATIONS -->", renderConversations(sampleConversations));
}

export function wireHistory(root: HTMLElement) {
  let mounted = true;
  const badge = root.querySelector<HTMLElement>("[data-history-package]");
  const status = root.querySelector<HTMLElement>("[data-history-status]");
  const list = root.querySelector<HTMLElement>("[data-history-conversations]");
  const showLoadError = () => {
    if (mounted && status)
      status.textContent = "Aura History could not be loaded. Try reopening this screen.";
  };
  void getAuraHistory()
    .then(({ packageName, conversations }) => {
      if (!mounted) return;
      if (badge) badge.textContent = packageName ?? "View packages";
      if (conversations === null) {
        showLoadError();
        return;
      }
      if (list) list.innerHTML = renderConversations(conversations);
      if (status) {
        status.textContent = conversations.length
          ? ""
          : "You have no Ask Aura conversations from the last three months.";
        status.hidden = conversations.length > 0;
      }
    })
    .catch(showLoadError);
  return () => {
    mounted = false;
  };
}
