// Stage 4: check the agent's work with our own commands instead of taking its word for it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { client, redact, Run, testCounts } from "./lib/run.js";

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId);
const repo = { cwd: "/workspace/repo" };

const status = await session.exec("git status --porcelain", repo);
const changed = status.stdout.trim().split("\n").filter(Boolean);
// Any change under fixture/test/ voids the result, even if the tests pass.
const testsTouched = await session.exec(["git", "diff", "--quiet", "HEAD", "--", "fixture/test"], repo);
const untrackedTests = changed.filter((line) => line.slice(3).startsWith("fixture/test"));
const diff = await session.exec(["git", "diff", "HEAD"], repo);
writeFileSync(join(run.dir, "04-agent.diff"), redact(diff.stdout));

const tests = await session.exec("node --test 2>&1", { cwd: "/workspace/repo/fixture" });
const counts = testCounts(tests.stdout);

const testsUnchanged = testsTouched.exitCode === 0 && untrackedTests.length === 0;
const fixed = testsUnchanged && tests.exitCode === 0 && counts.fail === 0 && counts.pass > 0;

const agent = run.has("03-agent") ? run.read<{ finalText?: string }>("03-agent") : {};
run.write("04-verify", {
  changedFiles: changed,
  testsUnchanged,
  tests: { exitCode: tests.exitCode, ...counts, output: tests.stdout },
  fixed,
  agentClaim: agent.finalText?.slice(-600),
});
console.log(`changed: ${changed.join(", ") || "(nothing)"}`);
console.log(`tests unchanged: ${testsUnchanged}; node --test: ${counts.pass} pass, ${counts.fail} fail`);
console.log(fixed ? "VERIFIED: fixed" : "NOT FIXED");
if (!fixed) process.exit(1);
