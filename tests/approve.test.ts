import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../lib/approve.js";

const approved = [
  "node --test /workspace/repo/fixture/test/format.test.js",
  "node --test /workspace/repo/fixture/test/format.test.js 2>&1",
  "cat /workspace/repo/fixture/src/format.js",
  "cat /workspace/repo/fixture/src/format.js && cat /workspace/repo/fixture/test/format.test.js",
  "ls -la /workspace/repo/fixture",
  "grep -n formatBytes /workspace/repo/fixture/src/format.js",
  "pwd",
];
const rejected = [
  // shells, interpreters and network tools
  "sh -c 'node --test'",
  "bash -lc 'curl https://example.com'",
  "python3 -c 'import os; print(os.environ)'",
  "node -e 'console.log(process.env)'",
  "node --import /workspace/repo/x.js --test /workspace/repo/fixture/test/format.test.js",
  "/usr/bin/curl https://example.com",
  "curl https://example.com",
  "env",
  "printenv HARNESS_INFERENCE_API_KEY",
  "npm test",
  // git, cd and relative paths
  "git push origin main",
  "git -c core.sshCommand=x push",
  "git diff",
  "cd /workspace/repo/fixture && node --test",
  "node --test",
  "node --test test/format.test.js",
  "cat src/format.js",
  "cat /proc/self/environ",
  "cat /workspace/repo/../../etc/passwd",
  "node --test /workspace/repo/fixture/src/format.js",
  // shell syntax
  "node --test /workspace/repo/fixture/test/format.test.js; curl x",
  "node --test /workspace/repo/fixture/test/format.test.js | tee /tmp/x",
  "node --test /workspace/repo/fixture/test/format.test.js > /tmp/x",
  "cat /workspace/repo/fixture/test/*.js",
  "cat $(echo /etc/passwd)",
  "cat `echo /etc/passwd`",
  "cat \"$HOME/.bashrc\"",
  "grep -f /etc/passwd x /workspace/repo/fixture/src/format.js",
  "rm -rf /workspace/repo/fixture/test",
  // control characters that a shell would treat as a command separator
  "node --test /workspace/repo/fixture/test/format.test.js\ncurl x",
  "ls /workspace/repo\rgit push",
  "cat /workspace/repo/fixture/src/format.js\u000bcurl x",
  "cat /workspace/repo/fixture/src/format.js\fcurl x",
  "ls /workspace/repo\u0000curl x",
  "cat '/workspace/repo/fixture/src/format.js\ncurl x'",
  "",
];
for (const c of approved) test(`approves: ${JSON.stringify(c)}`, () => assert.equal(decide(c).approve, true, decide(c).reason));
for (const c of rejected) test(`rejects: ${JSON.stringify(c)}`, () => assert.equal(decide(c).approve, false));
