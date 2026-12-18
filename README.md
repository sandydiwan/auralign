# Auralign

## Development

```sh
npm install
npm run dev
```

## Palm readings

Set the server-only `GEMINI_API_KEY` in `.env.local` and in the hosted runtime secrets. The scan uses Gemini's stateless Interactions API: Nano Banana 3 creates an optional lightly corrected reference image, and Gemini 3.5 Flash-Lite generates the structured reading. The original photo remains authoritative. Classical interpretation rules live in `src/palm/palmistry-rules.server.ts`.

Gemini returns the reading, visible lines and mounts, ten age bands from 10–19 through 100+, and specific-age milestones only when the visible pattern supports them. Before sign-in, the result is held in the browser's temporary application session for 24 hours. Binding that session to a verified SSO account copies the reading into `public.palm_scan_results`; signed-in scans are written there directly. The table stores `user_id`, `hand_side`, `engine_version`, the JSON `result`, its source temporary analysis ID, and `created_at`. The palm photo is never saved. The old rule catalogue and scan tables were removed by `20261215143000_restart_gemini_palm.sql`; permanent result storage is added by `20261216120000_permanent_palm_scan_results.sql`.

Palmistry is presented as a reflective tradition rather than a scientifically established prediction.
