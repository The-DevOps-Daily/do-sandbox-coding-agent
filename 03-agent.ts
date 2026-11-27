// Stage 3: give Claude Code the task, stream its output, and answer its approval requests.
import { client, Run } from "./lib/run.js";

const PROMPT = [
  "The repository is cloned at /workspace/repo.",
  "In /workspace/repo/fixture, `node --test` fails.",
  "Fix the bug in fixture/src/format.js so that every test passes.",
  "Do not change any file under fixture/test/.",
  "Run the tests to confirm, then reply with a short summary of the change.",
].join(" ");

// Commands the agent may not run, whatever it says. The egress allowlist is the real network boundary;
// this keeps the run honest and the log readable.
const REFUSE = [/\bgit\s+push\b/, /\bcurl\b/, /\bwget\b/, /\b(printenv|env)\b\s*($|\|)/, /\brm\s+-rf\s+\/(\s|$)/];

// Finds the command text in an approval payload, wherever the adapter put it.
function commandOf(details: unknown): string {
  if (details && typeof details === "object") {
    for (const [key, value] of Object.entries(details)) {
      if (key === "command" && typeof value === "string") return value;
      const nested = commandOf(value);
      if (nested) return nested;
    }
  }
  return "";
}

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId);

const interrupt = new AbortController();
process.once("SIGINT", () => interrupt.abort(new Error("interrupted")));

const counts: Record<string, number> = {};
const approvals: { tool?: string; category?: string; command: string; decision: string }[] = [];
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
    run.append("03-events.jsonl", { type: event.type, eventId: event.eventId, runId: event.runId, payload: event.payload });
  },
  onApproval: async (req) => {
    const command = commandOf(req.details);
    const refused = REFUSE.some((re) => re.test(command));
    approvals.push({ tool: req.toolName, category: req.category, command, decision: refused ? "reject" : "approve" });
    console.error(`\n[approval] ${req.toolName ?? req.category}: ${command || "(no command)"} -> ${refused ? "reject" : "approve"}`);
    if (refused) await req.reject("not allowed in this demo");
    else await req.approve();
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
