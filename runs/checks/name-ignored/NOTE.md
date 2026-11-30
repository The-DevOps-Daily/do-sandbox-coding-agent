First session of 2026-11-27. Kept as evidence of one finding, not as the measured run.

`hr.sessions.create({ manifest, name })` ignored `name`: the API named the session
`session-claude-code-20261127-180748`. A direct `POST /v2/harness-runtime/sessions?name=...`
with a YAML body was also ignored (`session-sandbox-20261127-180826`). Put `name:` in the
manifest instead; 01-create.ts now does.
