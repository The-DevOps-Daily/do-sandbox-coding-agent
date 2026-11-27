// Stage 4: check the agent's work without trusting anything the agent could have touched.
// The agent's sandbox is agent-controlled (its git config, node binary, test files, shell profile),
// so we copy out ONE file, fixture/src/format.js, and run the ORIGINAL tests against it in a
// fresh bare sandbox, cloned at the commit the agent started from.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { client, NAME_PREFIX, newSessionName, redact, registerSandboxSecrets, REPO_URL, ROOT, Run, testCounts } from "./lib/run.js";

const SOURCE = "fixture/src/format.js";
const TESTS = ["fixture/test/format.test.js"];

const hr = client();
const { run, state } = Run.open();
const clone = run.read<{ commit: string }>("02-clone");
if (!/^[0-9a-f]{40}$/.test(clone.commit)) throw new Error(`not a commit id: ${clone.commit}`);
const agentBox = await hr.sessions.get(state.sessionId);
await registerSandboxSecrets(agentBox);

// What the agent changed, for the record only. -c core.fsmonitor= and -c diff.external= stop a
// planted git config from running code; the verdict below does not depend on this output.
const safeGit = ["git", "-c", "core.fsmonitor=", "-c", "diff.external=", "-c", "core.pager=cat"];
const status = await agentBox.exec([...safeGit, "status", "--porcelain"], { cwd: "/workspace/repo" });
const changedFiles = status.stdout.trim().split("\n").filter(Boolean);

// The one file we take from the agent.
const agentSource = new TextDecoder().decode(await agentBox.files.download(`repo/${SOURCE}`));

// The original file and tests, from our own git, at the commit the sandbox cloned.
const git = (path: string) => execFileSync("git", ["show", `${clone.commit}:${path}`], { cwd: ROOT, encoding: "utf8" });
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const originalSource = git(SOURCE);
const expectedTestHashes = Object.fromEntries(TESTS.map((t) => [t, sha(git(t))]));

// The diff, computed here from the two versions, not by git in the agent's sandbox.
writeFileSync(join(run.dir, "original-format.js"), originalSource);
writeFileSync(join(run.dir, "agent-format.js"), redact(agentSource));
let diff = "";
try {
  execFileSync("git", ["diff", "--no-index", "--no-color", "original-format.js", "agent-format.js"], { cwd: run.dir, encoding: "utf8" });
} catch (err) {
  diff = (err as { stdout?: string }).stdout ?? "";
}
writeFileSync(join(run.dir, "04-agent.diff"), redact(diff));

// A fresh sandbox with no agent: clone the original commit, drop in the agent's file, run our tests.
let result: { exitCode: number; pass: number; fail: number; output: string; testHashes: Record<string, string> };
{
  await using checker = await hr.sessions.create({
    manifest: { name: newSessionName(`${NAME_PREFIX}-verify`), harness: "none", size: "mars-1vcpu-1gb", idle_timeout: "5m", egress: ["github.com"] },
  });
  const cloned = await checker.exec(["git", "clone", "-q", REPO_URL, "verify"], { cwd: "/workspace" });
  const checkout = await checker.exec(["git", "-c", "advice.detachedHead=false", "checkout", "-q", clone.commit], { cwd: "/workspace/verify" });
  if (cloned.exitCode !== 0 || checkout.exitCode !== 0) throw new Error(`verify clone failed: ${cloned.stderr}${checkout.stderr}`);
  await checker.files.upload(`verify/${SOURCE}`, agentSource);
  const hashes = await checker.exec(["sha256sum", ...TESTS], { cwd: "/workspace/verify" });
  const testHashes = Object.fromEntries(
    hashes.stdout.trim().split("\n").map((line) => {
      const [hash, file] = line.split(/\s+/);
      return [file, hash];
    }),
  );
  const tests = await checker.exec("node --test 2>&1", { cwd: "/workspace/verify/fixture" });
  result = { exitCode: tests.exitCode, ...testCounts(tests.stdout), output: tests.stdout, testHashes };
}

const testsMatch = TESTS.every((t) => result.testHashes[t] === expectedTestHashes[t]);
const onlySourceChanged = changedFiles.every((line) => line.slice(3) === SOURCE);
const fixed = testsMatch && result.exitCode === 0 && result.fail === 0 && result.pass > 0;

const agent = run.has("03-agent") ? run.read<{ finalText?: string }>("03-agent") : {};
run.write("04-verify", {
  commit: clone.commit,
  changedFilesInAgentSandbox: changedFiles,
  onlySourceChanged,
  sourceChanged: originalSource !== agentSource,
  expectedTestHashes,
  testHashesInChecker: result.testHashes,
  testsMatch,
  tests: { exitCode: result.exitCode, pass: result.pass, fail: result.fail, output: result.output },
  fixed,
  agentClaim: agent.finalText?.slice(-600),
});
console.log(`agent sandbox changed: ${changedFiles.join(", ") || "(nothing)"}${onlySourceChanged ? "" : "  <- more than the source file"}`);
console.log(`original tests in the checker: ${testsMatch ? "hashes match" : "HASH MISMATCH"}`);
console.log(`node --test in a fresh sandbox: ${result.pass} pass, ${result.fail} fail`);
console.log(fixed ? "VERIFIED: fixed" : "NOT FIXED");
if (!fixed) process.exit(1);
