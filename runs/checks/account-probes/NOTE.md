Account-level checks of 2026-11-27, made with curl against https://api.digitalocean.com (token
from a file, not argv). Recorded by hand; no script in this repo makes them.

- `GET /v2/harness-runtime/sessions` with a custom-scoped personal access token: HTTP 403. The
  public scope list (https://docs.digitalocean.com/reference/api/scopes/) has no Harness Runtime
  scope. With a full-access token: HTTP 200.
- `GET /v2/harness-runtime/regions`: `{"regions":[{"slug":"ric1","is_default":true}]}`.
- `GET /v2/harness-runtime/workspaces`: HTTP 403, `workspaces are not enabled for this team:
  persistent workspaces are in limited availability. Contact DigitalOcean support to request access`.
- `POST /v2/harness-runtime/sessions?name=dd-sandbox-agent-nametest` with a YAML body
  (`harness: none`): the session was named `session-sandbox-20261127-180826`. Session and its
  config deleted right after (HTTP 204 each).
- After the measured run: `npx tsx sweep.ts --dry-run` printed `0 session(s), 0 config(s) found`,
  and `GET /v2/harness-runtime/sessions` returned `{"next_page_token":"","sessions":[]}`.
- `GET /v2/customers/my/invoices/preview` on 2026-11-27 covered usage up to 2026-11-27T00:00Z, so
  it did not yet include these runs.
