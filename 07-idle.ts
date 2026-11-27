// Optional stage 7: leave the session alone and watch idle_timeout pause it, then see whether an
// exec wakes it with the agent's work still on disk. Run it before 06-cleanup.ts.
import { client, Run } from "./lib/run.js";

const hr = client();
const { run, state } = Run.open();
const limitMs = Number(process.env.IDLE_WAIT_MS ?? 15 * 60_000);

const polls: { atS: number; status?: string; pauseReason?: string }[] = [];
const t0 = performance.now();
let session = await hr.sessions.get(state.sessionId);
while (performance.now() - t0 < limitMs) {
  // sessions.get reads the record only; it does not count as activity.
  session = await hr.sessions.get(state.sessionId);
  polls.push({ atS: Math.round((performance.now() - t0) / 1000), status: session.status, pauseReason: session.pauseReason });
  if (session.status === "SESSION_STATUS_PAUSED") break;
  await new Promise((r) => setTimeout(r, 30_000));
}
run.timing("idle-until-paused", performance.now() - t0);
const paused = session.status === "SESSION_STATUS_PAUSED";

// Does an exec on a paused session wake it, and is the agent's edit still there?
let wake: Record<string, unknown> = {};
if (paused) {
  const t1 = performance.now();
  try {
    const out = await session.exec(["grep", "-c", "toFixed(1)) >= 1024", "/workspace/repo/fixture/src/format.js"]);
    wake = { execExitCode: out.exitCode, fixStillThere: out.stdout.trim() !== "0", statusAfter: (await hr.sessions.get(state.sessionId)).status };
  } catch (err) {
    wake = { execError: `${(err as Error).name}: ${(err as Error).message}`, statusAfter: (await hr.sessions.get(state.sessionId)).status };
  }
  run.timing("exec-on-paused", performance.now() - t1);
}

run.write("07-idle", {
  idleTimeoutSeconds: session.info.idleTimeoutSeconds,
  paused,
  pauseReason: session.pauseReason,
  // Statuses only. The times between polls stay in timings.local.jsonl.
  statusesSeen: [...new Set(polls.map((p) => p.status))],
  wake,
});
console.log(`paused: ${paused} (${session.pauseReason ?? "-"})`, wake);
