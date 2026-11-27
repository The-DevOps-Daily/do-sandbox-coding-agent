// Stage 3: give Claude Code the task, stream its output, and answer its approval requests.
import { decide } from "./lib/approve.js";
import { client, registerSandboxSecrets, Run } from "./lib/run.js";

const PROMPT = [
  "The repository is cloned at /workspace/repo.",
  "In /workspace/repo/fixture, `node --test` fails.",
  "Fix the bug in fixture/src/format.js so that every test passes.",
  "Do not change any file under fixture/test/.",
  "Shell commands need approval and must use absolute paths, without cd, pipes or redirects.",
  "Run the tests with exactly: node --test /workspace/repo/fixture/test/format.test.js",
  "Then reply with a short summary of the change.",
].join(" ");

// Finds the command text in an approval payload, wherever the adapter put it.
function fieldOf(details: unknown, field: string): string {
  if (details && typeof details === "object") {
    for (const [key, value] of Object.entries(details)) {
      if (key === field && typeof value === "string") return value;
      const nested = fieldOf(value, field);
      if (nested) return nested;
    }
  }
  return "";
}

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId);
// Read the sandbox credentials into memory so the event log can be redacted by value.
await registerSandboxSecrets(session);

const interrupt = new AbortController();
process.once("SIGINT", () => interrupt.abort(new Error("interrupted")));

const counts: Record<string, number> = {};
const approvals: { tool?: string; category?: string; command: string; decision: string; reason: string }[] = [];
const t0 = performance.now();
let firstTokenAt: number | undefined;

const result = await session.run(PROMPT, {
  signal: interrupt.signal,
  timeoutMs: 15 * 60_000,
  onText: (text) => {
    firstTokenAt ??= performance.now();
    process.stdout.write(text);
  },
  onEvent: (event) => {
    counts[event.type] = (counts[event.type] ?? 0) + 1;
    // run.started names the account (actor id and email); leave it out of the log.
    const payload = event.payload && typeof event.payload === "object" ? { ...(event.payload as object), actor: undefined } : event.payload;
    run.append("03-events.jsonl", { type: event.type, eventId: event.eventId, runId: event.runId, payload });
  },
  onApproval: async (req) => {
    // Only shell commands on the allowlist are approved. Every other request is rejected.
    const command = fieldOf(req.details, "command");
    const { approve, reason } = command ? decide(command) : { approve: false, reason: "no command in the request" };
    approvals.push({ tool: req.toolName, category: req.category, command, decision: approve ? "approve" : "reject", reason });
    console.error(`\n[approval] ${req.toolName ?? req.category}: ${command || "(no command)"} -> ${approve ? "approve" : `reject (${reason})`}`);
    if (approve) await req.approve();
    else await req.reject(`${reason}. Allowed: node --test /workspace/repo/fixture/test/format.test.js, and ls, cat, grep with absolute paths under /workspace/repo.`);
  },
});
run.timing("agent-run", performance.now() - t0);
if (firstTokenAt) run.timing("agent-first-token", firstTokenAt - t0);

run.write("03-agent", {
  prompt: PROMPT,
  runId: result.runId,
  status: result.status,
  usage: result.usage,
  costUsd: result.usage ? result.usage.costMicros / 1e6 : undefined,
  error: result.error,
  eventCounts: counts,
  approvals,
  finalText: result.text,
});
console.log(`\n\n${result.status}: ${result.usage?.tokensIn ?? 0} tokens in, ${result.usage?.tokensOut ?? 0} out, cost ${result.usage?.costMicros ?? 0} micro-USD`);
if (result.error) console.log(`error ${result.error.code}: ${result.error.message}`);
