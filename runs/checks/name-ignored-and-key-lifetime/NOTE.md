First session of 2026-11-27. Kept as evidence of two findings, not as the measured run.

1. `hr.sessions.create({ manifest, name })` ignored `name`: the API named the session
   `session-claude-code-20261127-180748`. A direct `POST /v2/harness-runtime/sessions?name=...`
   with a YAML body was also ignored (`session-sandbox-20261127-180826`). Put `name:` in the
   manifest instead; 01-create.ts now does.
2. 06-cleanup.ts on a session found with `sessions.get()`: the managed model key
   (`HARNESS_INFERENCE_API_KEY`) answered HTTP 200 from outside the sandbox before destroy and
   still after the session was destroyed, and HTTP 401 only after the saved config was deleted.
