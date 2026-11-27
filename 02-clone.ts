// Stage 2: look around the sandbox, clone the repository, and record the failing baseline.
import { client, registerSandboxSecrets, REPO_URL, Run, testCounts } from "./lib/run.js";

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId);
await registerSandboxSecrets(session);

// Which variables the agent can see. Names only: values never leave the sandbox here.
const machine = await session.exec(
  "whoami; pwd; . /etc/os-release; echo $PRETTY_NAME; nproc; free -m | awk '/Mem:/{print $2\" MB\"}'; node --version; git --version; claude --version 2>/dev/null || echo 'claude: not on PATH'",
);
const envNames = await session.exec("env | cut -d= -f1 | sort");

const t0 = performance.now();
const clone = await session.exec(["git", "clone", "--depth", "1", REPO_URL, "repo"], { cwd: "/workspace" });
run.timing("git-clone", performance.now() - t0);
// exec runs as root, but Claude Code runs as the `agent` user. Without this, every edit the agent
// tries fails with EACCES (we hit it on the first run). Only fixture/src is handed over: .git
// and the tests stay root-owned, so the agent cannot plant git config or hooks or edit the tests.
const chown = await session.exec(["chown", "-R", "agent:agent", "/workspace/repo/fixture/src"]);
const owner = await session.exec(["stat", "-c", "%U", "/workspace/repo/fixture/src/format.js"]);
const head = await session.exec(["git", "-c", "safe.directory=/workspace/repo", "rev-parse", "HEAD"], { cwd: "/workspace/repo" });

// The baseline must fail, or there is nothing for the agent to fix.
const baseline = await session.exec(["runuser", "-u", "agent", "--", "node", "--test"], { cwd: "/workspace/repo/fixture" });
const counts = testCounts(baseline.stdout + baseline.stderr);

run.write("02-clone", {
  machine: machine.stdout.trim().split("\n"),
  envNames: envNames.stdout.trim().split("\n"),
  clone: { exitCode: clone.exitCode, stderr: clone.stderr.trim() },
  chownExit: chown.exitCode,
  sourceOwner: owner.stdout.trim(),
  commit: head.stdout.trim(),
  baseline: { exitCode: baseline.exitCode, ...counts, output: baseline.stdout + baseline.stderr },
});
console.log(machine.stdout);
console.log(`clone exit ${clone.exitCode}, commit ${head.stdout.trim()}`);
console.log(`baseline: ${counts.pass} pass, ${counts.fail} fail (exit ${baseline.exitCode})`);
if (clone.exitCode !== 0 || counts.fail === 0) process.exit(1);
