// Stage 4: check the agent's work without trusting anything the agent could have touched.
// The agent's sandbox is agent-controlled (its git config, node binary, test files, shell profile),
// so we copy out ONE file, fixture/src/format.js, and run the ORIGINAL tests against it in a
// fresh bare sandbox, cloned at the commit the agent started from.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { expected, verifyInputs } from "./lib/reference.js";
import { client, NAME_PREFIX, newSessionName, redact, registerSandboxSecrets, REPO_URL, ROOT, Run } from "./lib/run.js";

const SOURCE = "fixture/src/format.js";
const TESTS = ["fixture/test/format.test.js"];

const hr = client();
const { run, state } = Run.open();
const clone = run.read<{ commit: string }>("02-clone");
if (!/^[0-9a-f]{40}$/.test(clone.commit)) throw new Error(`not a commit id: ${clone.commit}`);
const agentBox = await hr.sessions.get(state.sessionId);
await registerSandboxSecrets(agentBox);
const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

// No git runs in the agent's box after the agent has run: its working tree is agent-controlled.
// We list the regular files under fixture/ (find skips symlinks, NUL-separated), download each one
// and hash it here, then compare with the same files from our own git at the starting commit.
const listing = await agentBox.exec(["find", "/workspace/repo/fixture", "-type", "f", "-print0"]);
const listed = listing.stdout.split("\0").filter(Boolean).map((p) => p.replace(/^\/workspace\/repo\//, ""));
const badNames = listed.filter((p) => /[\s\x00-\x1f\x7f]/.test(p) || !p.startsWith("fixture/"));
if (badNames.length || new Set(listed).size !== listed.length) {
  throw new Error(`refusing an odd file listing from the agent box: ${JSON.stringify(badNames.slice(0, 5))}`);
}
const agentHashes = new Map<string, string>();
for (const path of listed) agentHashes.set(path, sha(Buffer.from(await agentBox.files.download(`repo/${path}`))));
// The one file we take from the agent.
const agentSource = new TextDecoder().decode(await agentBox.files.download(`repo/${SOURCE}`));

// The original file and tests, from our own git, at the commit the sandbox cloned.
const git = (path: string) => execFileSync("git", ["show", `${clone.commit}:${path}`], { cwd: ROOT, encoding: "utf8" });
const originalSource = git(SOURCE);
const expectedTestHashes = Object.fromEntries(TESTS.map((t) => [t, sha(git(t))]));
const originalFiles = execFileSync("git", ["ls-tree", "-r", "--name-only", clone.commit, "fixture"], { cwd: ROOT, encoding: "utf8" })
  .trim()
  .split("\n");
const changedFiles = [
  ...originalFiles.filter((f) => agentHashes.get(f) !== sha(git(f))).map((f) => (agentHashes.has(f) ? `changed ${f}` : `deleted ${f}`)),
  ...[...agentHashes.keys()].filter((f) => !originalFiles.includes(f)).map((f) => `added ${f}`),
];
const testsUntouchedInAgentBox = TESTS.every((t) => agentHashes.get(t) === expectedTestHashes[t]);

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

// A fresh sandbox with no agent: clone the original commit and drop in the agent's file.
// Two checks run there:
//  1. The verdict. verify/probe.mjs (our code) loads the agent's formatBytes in its own process and
//     prints its answers for inputs we choose, including 200 random sizes from a fresh seed. This
//     machine compares them with lib/reference.ts. No assertion runs next to the agent's code.
//  2. For the record only: the repository's original tests, hash-checked, with node --test. The
//     agent's module runs in that test process, so it could fake a pass; the verdict ignores it.
const seed = randomInt(2 ** 31);
const inputs = verifyInputs(seed);
let answers: ({ ok: string } | { err: string })[] = [];
let tap = { exitCode: -1, pass: NaN, fail: NaN };
let testHashes: Record<string, string> = {};
{
  await using checker = await hr.sessions.create({
    manifest: { name: newSessionName(`${NAME_PREFIX}-verify`), harness: "none", size: "mars-1vcpu-1gb", idle_timeout: "5m", egress: ["github.com"] },
  });
  const cloned = await checker.exec(["git", "clone", "-q", REPO_URL, "verify"], { cwd: "/workspace" });
  const checkout = await checker.exec(["git", "-c", "advice.detachedHead=false", "checkout", "-q", clone.commit], { cwd: "/workspace/verify" });
  if (cloned.exitCode !== 0 || checkout.exitCode !== 0) throw new Error(`verify clone failed: ${cloned.stderr}${checkout.stderr}`);
  await checker.files.upload(`verify/${SOURCE}`, agentSource);
  await checker.files.upload("probe/probe.mjs", readFileSync(join(ROOT, "verify/probe.mjs"), "utf8"));

  const probe = await checker.exec(["node", "/workspace/probe/probe.mjs", `/workspace/verify/${SOURCE}`], {
    stdin: JSON.stringify(inputs),
    cwd: "/workspace/probe",
  });
  const last = probe.stdout.trim().split("\n").pop() ?? "[]";
  try {
    answers = JSON.parse(last);
  } catch {
    answers = [];
  }

  for (const t of TESTS) testHashes[t] = sha(Buffer.from(await checker.files.download(`verify/${t}`)));
  // TAP goes to a file outside the repository; read its final summary lines, not the first match.
  const tests = await checker.exec(
    ["node", "--test", "--test-reporter=tap", "--test-reporter-destination=/workspace/probe/tap.txt"],
    { cwd: "/workspace/verify/fixture" },
  );
  const tapText = new TextDecoder().decode(await checker.files.download("probe/tap.txt"));
  const lastCount = (word: string) => Number([...tapText.matchAll(new RegExp(`^# ${word} (\\d+)$`, "gm"))].pop()?.[1] ?? NaN);
  tap = { exitCode: tests.exitCode, pass: lastCount("pass"), fail: lastCount("fail") };
}

const mismatches = inputs
  .map((input, i) => ({ input, want: expected(input), got: answers[i] }))
  .filter(({ want, got }) => JSON.stringify(want) !== JSON.stringify(got));
const testsMatch = TESTS.every((t) => testHashes[t] === expectedTestHashes[t]);
const onlySourceChanged = changedFiles.every((line) => line === `changed ${SOURCE}`);
const fixed = answers.length === inputs.length && mismatches.length === 0;

const agent = run.has("03-agent") ? run.read<{ finalText?: string }>("03-agent") : {};
run.write("04-verify", {
  commit: clone.commit,
  changedFilesInAgentSandbox: changedFiles,
  testsUntouchedInAgentBox,
  onlySourceChanged,
  sourceChanged: originalSource !== agentSource,
  expectedTestHashes,
  testHashesInChecker: testHashes,
  testsMatch,
  reference: { seed, inputs: inputs.length, answered: answers.length, mismatches: mismatches.slice(0, 20), mismatchCount: mismatches.length },
  originalTestsForTheRecord: tap,
  fixed,
  agentClaim: agent.finalText?.slice(-600),
});
console.log(`agent sandbox changed: ${changedFiles.join(", ") || "(nothing)"}${onlySourceChanged ? "" : "  <- more than the source file"}`);
console.log(`reference check (seed ${seed}): ${inputs.length - mismatches.length}/${inputs.length} answers match`);
console.log(`original tests (record only, ${testsMatch ? "hashes match" : "HASH MISMATCH"}): ${tap.pass} pass, ${tap.fail} fail`);
console.log(fixed ? "VERIFIED: fixed" : "NOT FIXED");
if (!fixed) process.exit(1);
