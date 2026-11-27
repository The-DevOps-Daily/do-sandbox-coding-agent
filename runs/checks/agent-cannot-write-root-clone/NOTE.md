Second session of 2026-11-27, kept as evidence of what broke. Not the measured run.

1. 02-clone.ts cloned the repository with `session.exec`, which runs as root. Claude Code runs as
   the `agent` user (uid 10001), so its edits to fixture/src/format.js failed with EACCES.
   02-clone.ts now hands the clone to `agent` with chown.
2. The approval allowlist rejected bare `node --test` because the approval request carries no
   working directory and Claude Code's shell keeps the directory of an earlier `cd`. 03-agent.ts
   now tracks the directory of the last approved `cd`.
3. run.completed reported `run_cost_micros: 246369` ($0.246). Every run.usage_recorded event says
   `model_id: claude-haiku-5-5`, and the sandbox ran `claude --model anthropic-claude-5.5-haiku`.
   At Haiku 5.5 list rates the totals in run.completed cost about $0.0069; at Opus 5.5 list
   rates they cost exactly $0.246369.
4. 06-cleanup.ts reproduced the key lifetime: HTTP 200 before and after session destroy, 401
   after the saved config was deleted.

The `actor` field of run.started (the account's email) was removed from 03-events.jsonl.
