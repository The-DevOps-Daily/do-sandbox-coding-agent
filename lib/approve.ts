// The approval policy for the agent's shell commands: a short allowlist, not a denylist.
// A command is approved only if every part of it is one of the few commands this task needs,
// with ABSOLUTE paths under /workspace/repo. There is no `cd` and no relative path, so the
// decision never depends on which directory the agent's shell happens to be in.
// Anything with shell syntax we do not parse (pipes, redirects, $(), backticks, ;, globs) is
// rejected, so `sh -c`, `python -c`, `node -e`, `/usr/bin/curl` and `git push` never match.
// This gate is not the security boundary: the sandbox and its egress allowlist are.

const REPO = "/workspace/repo";
const TESTS = "/workspace/repo/fixture/test";

// Splits a command line into words on spaces and tabs, honouring single and double quotes.
// Returns null on anything it does not understand.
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

// An absolute path that stays under `root` after resolving "." and "..".
function under(arg: string, root: string): boolean {
  if (!arg.startsWith("/")) return false;
  const parts: string[] = [];
  for (const p of arg.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") parts.pop();
    else parts.push(p);
  }
  const norm = "/" + parts.join("/");
  return norm === root || norm.startsWith(root + "/");
}

const READ_ONLY = new Set(["ls", "cat", "head", "tail", "wc"]);

function allowed([cmd, ...args]: string[]): boolean {
  if (cmd === "pwd") return args.length === 0;
  if (cmd === "node") {
    // node --test with explicit test files. No -e, -r, --import or any other flag.
    return args[0] === "--test" && args.length > 1 && args.slice(1).every((a) => under(a, TESTS));
  }
  if (READ_ONLY.has(cmd)) {
    const paths = args.filter((a) => !a.startsWith("-"));
    return paths.length > 0 && paths.every((a) => under(a, REPO)) && args.every((a) => !a.startsWith("-") || /^-[a-zA-Z]+$/.test(a));
  }
  if (cmd === "grep") {
    // grep [short flags] PATTERN PATH...; no -f (reads a file) and no long options.
    const flags = args.filter((a) => a.startsWith("-"));
    const rest = args.filter((a) => !a.startsWith("-"));
    return flags.every((f) => /^-[nirlcwEFHs]+$/.test(f)) && rest.length > 1 && rest.slice(1).every((a) => under(a, REPO));
  }
  return false;
}

// Approves single commands or chains joined by &&, nothing else.
export function decide(command: string): { approve: boolean; reason: string } {
  // A newline, carriage return or other control character could start a second command that
  // this parser and the shell would split differently. Reject them anywhere, even in quotes.
  if (/[\x00-\x08\x0a-\x1f\x7f]/.test(command)) return { approve: false, reason: "control character in command" };
  const trimmed = command.replace(/^[ \t]+|[ \t]+$/g, "").replace(/[ \t]+2>&1$/, "");
  if (!trimmed) return { approve: false, reason: "empty command" };
  for (const segment of trimmed.split("&&")) {
    const argv = words(segment);
    if (!argv || argv.length === 0) return { approve: false, reason: `unparsed shell syntax in: ${segment.trim()}` };
    if (!allowed(argv)) return { approve: false, reason: `not on the allowlist: ${argv.join(" ")}` };
  }
  return { approve: true, reason: "allowlisted" };
}
