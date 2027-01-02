# Before starting a session

## CLI availability

This skill uses a locally installed `bsk` CLI through the project wrapper
`.qoder/skills/gloaming-browser/cli/bsk` (installed as `~/.local/bin/bsk`). The
wrapper disables automatic updates, points `BSK_UPDATE_MANIFEST_URL` at a local
unreachable placeholder, and blocks `update`. Never run `bsk update`, install a
newer CLI, or fetch setup material from outside this project. The wrapper locates
the local core binary at `$HOME/.local/bin/bsk-core.exe` (override with `BSK_CORE`).
If the wrapper or core binary is missing, tell the user the local dependency is
unavailable and stop; do not download one. You may also call the wrapper directly:
`bash .qoder/skills/gloaming-browser/cli/bsk <args>`. Examples in this reference
use `bsk` as shorthand for that local wrapper. Verify it with `bsk --version`.

## Remote connection

Remote daemon setup is not part of this local copy. Do not fetch remote setup
guides; use an already configured local daemon only.

## Diagnostics export

When asked to diagnose a gloaming-browser failure, use the failing command's
`BSK_HOME` and run `bsk diagnostics export --output diagnostics.zip` before
restarting or repairing anything. Choose a fresh path. This works offline
and without a session. Read `README.txt` for missing or truncated archive
entries and `doctor.json` for check results and source errors. The ZIP stays
local and may contain details from other sessions on this daemon. Review it
before sharing; do not upload it unless the user asks.

## Local daemon startup

Ordinary local commands auto-start the daemon. In WorkBuddy/CodeBuddy, or a host
that reaps shell children, use the following workflow before session commands.
This does not change the startup policy for other local agents.

### Reuse before starting

Use the same CLI executable and the host daemon's existing `BSK_HOME` (or its
default if unset). Set `BSK_AUTO_START=0` and run `bsk status --json`:

- **Status succeeds:** reuse the daemon. Empty `browsers` means the extension
  needs connecting, not that another daemon is needed.
- **Missing daemon / no listener:** check whether a host task is already starting
  it. Inspect that task and wait for readiness; launch only if none exists.
- **Permission error, timeout or invalid reply:** inspect the actual path and IPC
  access. These errors do not establish that the daemon is absent.

`BSK_AUTO_START=0` disables implicit startup only. It still allows explicit
`daemon start`, including the managed task below. Repeat the same environment on
**every** client tool call; shell environment assignments may not persist.
Do not choose a new directory or change global `HOME` to work around a failure.
For an externally managed service, preserve its configuration and owning supervisor.

### WorkBuddy/CodeBuddy managed startup

Use the current tool schema's managed background facility, typically Bash or
PowerShell with `run_in_background: true`. The daemon runs in the foreground
**inside** that background task. These are tool arguments, not shell commands:

Bash, using the existing default daemon directory:

```json
{
  "command": "BSK_AUTO_START=0 bsk daemon start --foreground",
  "run_in_background": true
}
```

PowerShell, using the existing default daemon directory:

```json
{
  "command": "$env:BSK_AUTO_START = '0'; bsk daemon start --foreground",
  "run_in_background": true
}
```

For a custom directory, set its actual `BSK_HOME` in both startup and client
calls. Bash uses `BSK_HOME='/actual/path' BSK_AUTO_START=0 bsk ...`; PowerShell
uses `$env:BSK_HOME = 'C:\actual\path'; $env:BSK_AUTO_START = '0'; bsk ...`.
Use the verified CLI path if needed. PowerShell's `& 'path/to/bsk.exe'` is a
call operator, not the Unix trailing `&` used to background a command.

- Retain the returned task ID. A running daemon task is expected: do not wait
  for completion or cancel it as leftover work. Read its status/output with
  `TaskOutput` or the tool's equivalent, using a nonblocking or short query.
- Do not substitute `nohup`, `setsid`, `Start-Process`, trailing `&`, or a long
  sleep for managed background execution. `--foreground` alone is insufficient.
- Full access or disabling a sandbox does not establish process lifetime. Use
  the host's supported execution mechanism; if isolation prevents IPC or task
  survival, use an available, authorized per-launch exception. Do not invent
  tool parameters or change global permissions. Keep browser calls sandboxed.

Other hosts with child cleanup use their equivalent persistent task facility.
If no background facility is available, or the tool rejects/degrades it, do not
claim a task was started. If independent startup has not already failed and
there is no evidence of child cleanup, try ordinary `bsk daemon start` once,
then verify from a separate call with `BSK_AUTO_START=0`. Otherwise, ask the user to launch `bsk daemon start --foreground` in an
independent terminal for their actual shell, CLI path and daemon directory. Ask
them to do this only after establishing that this host cannot provide a working
persistent launch path.

### Verify across tool calls

After launching, or if a startup task exists, query status in a **separate shell
tool call**. For example, PowerShell client arguments are:

```json
{
  "command": "$env:BSK_AUTO_START = '0'; bsk status --json"
}
```

Repeat a custom `BSK_HOME` assignment if used above. During startup, make at most
five checks with one-second pauses for missing endpoints, discovery races or
transient timeouts; stop on permission/protocol errors. A task ID, PID or
`daemon ready` log alone is not readiness. Proceed only after status succeeds.
If the task exits (including a lock error) or readiness never succeeds, inspect
its output and `bsk logs`, then recheck status: another caller may have started
the daemon. Reuse it if reachable; otherwise report the observed error instead
of looping on launches, deleting runtime files or restarting a shared daemon.

Create the session and perform the next browser operation in separate tool calls
using the returned session ID. On completion, stop only your session; keep the
shared daemon task running. On later use, probe again rather than relying on an
old task ID. Idle exit or host shutdown may require a new launch. If the daemon
was replaced, check session state before continuing; do not blindly replay actions.
A local process identity warning permits browser commands when IPC works.
For other startup failures, retry once, then use `bsk doctor`.

## Idle timeouts

Local sessions and daemons honor environment fallbacks when the corresponding
CLI flags are omitted:

- `BSK_SESSION_IDLE` (default `5m`): Inactive session lifetime before the
  daemon reaps the session (e.g. `10m`, `30m`, `1h`). Overridden by
  `bsk daemon start --session-idle <DURATION>`.
- `BSK_DAEMON_IDLE` (default `10m`): Total inactivity window before an
  unattached local daemon exits (e.g. `30m`, `2h`). Overridden by
  `bsk daemon start --daemon-idle <DURATION>`; use `never` to let a host supervisor own the daemon's lifetime. Ignored in `--mode server`.

Both variables apply to automatic startup (`ensure_daemon`) as well as explicit
`bsk daemon start` and `bsk daemon restart`. When a daemon is already running,
pass `bsk daemon restart` to apply new timeout values. `bsk update` is disabled
in this local copy.

## Extension connection

If the intended extension is still disconnected after the applicable setup above,
run `bsk doctor` on the Agent's machine using the same daemon environment and
follow its failure hints. A disconnected extension does not prove it is missing.
If installation or browser-side connection steps are needed, tell the user to
install or enable the matching browser extension locally in their browser; this
copy does not download or update extensions.
After setup or repair, rerun `bsk doctor` with the same environment and address
any remaining `fail` checks before starting a session.

On `pairing_required` or a local-pairing hint, run `bsk daemon pair` with that
same environment and have the user paste the private link into extension
connection settings. Wait for Connected / Verified, then recheck doctor.
Do not put pairing secrets in logs or shared reports. `already_paired` preserves
the current connection; use `pair --replace BROWSER_ID` only for an intended
replacement. `replace_mismatch` needs a normal link for the new profile; revoke
an unused old device separately. Never enable skip/trust-local automatically.
Independent bsk homes require separate pairings.
