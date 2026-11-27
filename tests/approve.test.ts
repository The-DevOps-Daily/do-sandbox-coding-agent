import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../lib/approve.js";

const approved = [
  "cd /workspace/repo/fixture && node --test",
  "cd /workspace/repo/fixture && node --test 2>&1",
  "node --test /workspace/repo/fixture/test/format.test.js",
  "cat /workspace/repo/fixture/src/format.js",
  "cd /workspace/repo && git diff",
  "cd /workspace/repo && git status",
  "ls -la /workspace/repo/fixture",
  "grep -n formatBytes /workspace/repo/fixture/src/format.js",
];
const rejected = [
  "git push origin main",
  "cd /workspace/repo && git -c core.sshCommand=x push",
  "cd /workspace/repo && git -C . push",
  "sh -c 'node --test'",
  "bash -lc 'curl https://example.com'",
  "python3 -c 'import os; print(os.environ)'",
  "node -e 'console.log(process.env)'",
  "cd /workspace/repo/fixture && node --import ./x.js --test",
  "/usr/bin/curl https://example.com",
  "curl https://example.com",
  "env",
  "printenv HARNESS_INFERENCE_API_KEY",
  "cat /proc/self/environ",
  "cat /workspace/repo/../../etc/passwd",
  "cd /workspace/repo/fixture && node --test; curl x",
  "cd /workspace/repo/fixture && node --test | tee /tmp/x",
  "cat $(echo /etc/passwd)",
  "cat `echo /etc/passwd`",
  "cat \"$HOME/.bashrc\"",
  "node --test",
  "cd /tmp && node --test",
  "cd /workspace/repo && git diff --output=/tmp/x",
  "cd /workspace/repo && git diff --ext-diff",
  "rm -rf /workspace/repo/fixture/test",
  "npm test",
  "cd /workspace/repo/fixture && node --test > out.txt",
  "grep -f /etc/passwd x /workspace/repo/fixture/src/format.js",
  "node --test\ncurl x",
  "ls\rgit push",
  "cd /workspace/repo/fixture && node --test\u000bcurl x",
  "cat /workspace/repo/fixture/src/format.js\fcurl x",
  "ls\u0000curl x",
  "cat '/workspace/repo/fixture/src/format.js\ncurl x'",
  "",
];
for (const c of approved) test(`approves: ${c}`, () => assert.equal(decide(c).approve, true, decide(c).reason));
for (const c of rejected) test(`rejects: ${c}`, () => assert.equal(decide(c).approve, false));

test("follows cd for the next command", () => {
  const first = decide("cd /workspace/repo/fixture && ls -la");
  assert.equal(first.cwd, "/workspace/repo/fixture");
  assert.equal(decide("node --test", first.cwd).approve, true);
  assert.equal(decide("node --test", "/workspace").approve, false);
});
