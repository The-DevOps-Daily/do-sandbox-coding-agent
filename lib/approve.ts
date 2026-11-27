// The approval policy for the agent's shell commands: an allowlist, not a denylist.
// A command is approved only if every part of it is one of the few commands this task needs.
// Anything with shell syntax we do not parse (pipes, redirects, $(), backticks, ;) is rejected,
// so `sh -c`, `python -c`, `node -e`, `/usr/bin/curl` and `git -c ... push` never match.
// This gate is not the security boundary: the sandbox and its egress allowlist are.

const REPO = "/workspace/repo";

// Splits a command line into words, honouring single and double quotes. Returns null on
// anything it does not understand.
function words(segment: string): string[] | null {
  const out: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  let inWord = false;
  for (const ch of segment) {
    if (quote) {
      if (ch === quote) quote = null;
      else if (quote === '"' && (ch === "$" || ch === "`" || ch === "\\")) return null;
      else cur += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      inWord = true;
    } else if (ch === " " || ch === "\t") {
      if (inWord) out.push(cur);
      cur = "";
      inWord = false;
    } else if ("|;<>&$`\\(){}*?[]!#~".includes(ch)) {
      return null;
    } else {
      cur += ch;
      inWord = true;
    }
  }
  if (quote) return null;
  if (inWord) out.push(cur);
  return out;
}

// A path argument must stay inside the repository.
function insideRepo(arg: string, cwd: string): boolean {
  const abs = arg.startsWith("/") ? arg : `${cwd}/${arg}`;
  const parts: string[] = [];
  for (const p of abs.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") parts.pop();
    else parts.push(p);
  }
  const norm = "/" + parts.join("/");
  return norm === REPO || norm.startsWith(REPO + "/");
}

const READ_ONLY = new Set(["ls", "cat", "head", "tail", "wc", "grep", "pwd"]);
const GIT_READ = new Set(["status", "diff", "log", "show"]);

function allowed(argv: string[], cwd: string): { ok: boolean; cwd: string } {
  const [cmd, ...args] = argv;
  if (cmd === "cd") {
    return args.length === 1 && insideRepo(args[0], cwd)
      ? { ok: true, cwd: args[0].startsWith("/") ? args[0] : `${cwd}/${args[0]}` }
      : { ok: false, cwd };
  }
  if (cmd === "node") {
    // node --test, optionally with test files inside the repo. No -e, -r, --import or other flags.
    const ok = args[0] === "--test" && args.slice(1).every((a) => !a.startsWith("-") && insideRepo(a, cwd));
    return { ok: ok && (args.length > 1 || insideRepo(cwd, cwd)), cwd };
  }
  if (cmd === "git") {
    // Read-only subcommands with no global options (no -c, -C, --exec-path) and no output-writing flags.
    const ok =
      GIT_READ.has(args[0]) &&
      args.slice(1).every((a) => (a.startsWith("-") ? /^--?(stat|name-only|oneline|no-color|[0-9]+)$/.test(a) : insideRepo(a, cwd) || /^[0-9a-f]{7,40}$|^HEAD(~[0-9]+)?$/.test(a)));
    return { ok: ok && insideRepo(cwd, cwd), cwd };
  }
  if (READ_ONLY.has(cmd)) {
    // Short flags only, and for grep no flag that reads a file (-f) or follows other paths.
    const flag = cmd === "grep" ? /^-[nirlcwEFHis]+$/ : /^-[a-zA-Z0-9]+$/;
    const ok = args.every((a) => (a.startsWith("-") ? flag.test(a) : insideRepo(a, cwd) || cmd === "grep"));
    // grep's first non-flag argument is the pattern; the files after it must be inside the repo.
    if (cmd === "grep") {
      const files = args.filter((a) => !a.startsWith("-")).slice(1);
      return { ok: ok && files.every((f) => insideRepo(f, cwd)) && (files.length > 0 || insideRepo(cwd, cwd)), cwd };
    }
    return { ok: ok && (args.some((a) => !a.startsWith("-")) || insideRepo(cwd, cwd)), cwd };
  }
  return { ok: false, cwd };
}

// Approves `cd <repo path> && node --test` style chains joined by &&, nothing else.
// Returns the working directory after the command, so the caller can follow a `cd` that
// Claude Code's shell keeps for later commands.
export function decide(command: string, cwd = "/workspace"): { approve: boolean; reason: string; cwd: string } {
  // A newline, carriage return or other control character could start a second command that
  // this parser and the shell would split differently. Reject them anywhere, even in quotes.
  if (/[\x00-\x08\x0a-\x1f\x7f]/.test(command)) return { approve: false, reason: "control character in command", cwd };
  const trimmed = command.replace(/^[ \t]+|[ \t]+$/g, "").replace(/[ \t]+2>&1$/, "");
  if (!trimmed) return { approve: false, reason: "empty command", cwd };
  let dir = cwd;
  for (const segment of trimmed.split("&&")) {
    const argv = words(segment);
    if (!argv || argv.length === 0) return { approve: false, reason: `unparsed shell syntax in: ${segment.trim()}`, cwd };
    const step = allowed(argv, dir);
    if (!step.ok) return { approve: false, reason: `not on the allowlist: ${argv.join(" ")}`, cwd };
    dir = step.cwd;
  }
  return { approve: true, reason: "allowlisted", cwd: dir };
}
