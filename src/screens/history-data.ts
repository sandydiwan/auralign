export type HistoryConversation = {
  id: string;
  date: string;
  subject: string;
  messages: { role: "You" | "AURA"; text: string }[];
};

export function newestFirst(conversations: HistoryConversation[]) {
  return [...conversations].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export const sampleConversations: HistoryConversation[] = [
  {
    id: "relationships", date: "2026-10-30T18:10:00+08:00", subject: "Making space for honest connections",
    messages: [
      { role: "You", text: "I feel like I’m always the one reaching out. Should I step back?" },
      { role: "AURA", text: "That sounds tiring. An astrology reading can offer a reflection, but it can’t tell you what someone else feels. Look at the pattern you can observe: do they make time for you and respond with care?" },
      { role: "You", text: "They do when we meet, but rarely initiate." },
      { role: "AURA", text: "Before deciding, try a gentle, direct conversation: ‘I love spending time together, and I’d like you to initiate sometimes too.’ Their response will give you more useful information than guessing. You can care about someone and still protect your energy." },
    ],
  },
  {
    id: "saturn", date: "2026-11-02T09:20:00+08:00", subject: "Finding your rhythm through Saturn’s transit",
    messages: [
      { role: "You", text: "Why is this showing in my chart?" },
      { role: "AURA", text: "Shani is moving through Meena, the sign your Moon was in when you were born. In the Vedic tradition this is read as a slow, maturing period for emotional life." },
      { role: "AURA", text: "Your chart suggests it may feel like needing more quiet than usual, rather than anything dramatic. Your palm reading points the same way: a long, steady heart line tends to go with people who process slowly and thoroughly." },
      { role: "AURA", text: "This is a tendency, not a forecast. Would it help to look at what has supported you in similar stretches?" },
      { role: "You", text: "Yes, how can I feel a little more grounded today?" },
      { role: "AURA", text: "Keep it small: choose one manageable priority, take a screen-free walk, and check in with someone you trust. Treat the reading as a prompt for reflection, not a rule. Notice what actually helps you and build from there." },
    ],
  },
  {
    id: "career", date: "2026-11-01T15:45:00+08:00", subject: "A calmer approach to your next career move",
    messages: [
      { role: "You", text: "I’m considering a new job, but I’m scared I’ll make the wrong choice." },
      { role: "AURA", text: "A big change can bring excitement and uncertainty at the same time. Your chart can be a lens for reflection, but it shouldn’t make this decision for you. What matters most in your next role?" },
      { role: "You", text: "More creative work, but I also need stability." },
      { role: "AURA", text: "Compare both roles on creative freedom, pay, team support, and security. Ask the new team what a typical week looks like, and check the offer carefully. You don’t need perfect certainty—just enough real information to make a choice that fits your priorities." },
    ],
  },
  {
    id: "focus", date: "2026-10-28T08:30:00+08:00", subject: "Less pressure, more intention for today",
    messages: [
      { role: "You", text: "What should I focus on today? I have so much going on." },
      { role: "AURA", text: "Let’s separate urgent from important. What is one thing that would make today feel meaningful, even if you didn’t finish everything?" },
      { role: "You", text: "Finishing my portfolio without getting distracted." },
      { role: "AURA", text: "Choose one section of your portfolio and give it a focused 25-minute session. Put your phone out of reach and take a break afterward. Let today’s reading be an invitation to focus, not pressure to do more. A little progress still counts." },
    ],
  },
];