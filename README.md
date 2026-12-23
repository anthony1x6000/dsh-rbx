# dsh-rbx

Roblox Studio's MCP server on **Linux**, for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

Roblox ships Studio's MCP server only for other platforms, as `StudioMCP.exe`. On Linux, Roblox Studio itself runs under Wine through [Vinegar](https://github.com/vinegarhq/vinegar) — and so does `StudioMCP.exe`. This bundle supplies the missing Linux launcher (`bin/rbx-studio-mcp`), mounts it as the harness MCP server `Roblox_Studio`, and registers the `roblox-get-started` skill that walks a user from "nothing installed" to a live Studio connection.

Studio's tools then appear as `mcp__Roblox_Studio__<tool>`: `list_roblox_studios`, `execute_luau`, `script_read`, `script_grep`, `search_game_tree`, `start_stop_play`, `screen_capture`, and the rest of Roblox's documented set.

## Install

System prerequisites (outside pnpm). Everything is user-level, with no `sudo`. The agent runs these itself when asked to use Roblox, and checks first with `bin/rbx-studio --doctor`:

```sh
flatpak remote-add --if-not-exists --user flathub https://flathub.org/repo/flathub.flatpakrepo
flatpak info org.vinegarhq.Vinegar >/dev/null 2>&1 || flatpak install --user -y flathub org.vinegarhq.Vinegar
```

flatpak itself is a system package and needs root, so it is the one step a person does by hand (<https://flatpak.org/setup/>). Then launch Studio once so Vinegar downloads Studio and creates its Wine prefix:

```sh
nohup flatpak run org.vinegarhq.Vinegar >/dev/null 2>&1 &
```

Then install the bundle into a profile (pnpm only — no profile hand-editing):

```sh
dsh plugin --profile web add "github:anthony1x6000/dsh-rbx#main"
```

Verify the layer without booting:

```sh
dsh --profile web --dump-config | grep -A 2 dsh-rbx
```

A running `dsh web` normally hot-applies the new layer and connects the server within a second or two — no restart needed. If Studio's tools still don't appear, restart the harness so the MCP client connects at boot:

```sh
systemctl --user restart dsh-web     # or restart `dsh web` however you launched it
```

Local development: `pnpm install && pnpm build`, then `dsh plugin --profile web add link:/path/to/dsh-rbx`. Build artifacts (`lib/`) are committed, so installing from git runs no build and needs no pnpm `allowBuilds` approval.

### The one manual step

Studio's MCP server is **off by default and only the user can turn it on**, per Roblox account. With a place open in Studio: **Assistant → … → Manage MCP Servers → Enable Studio as MCP server**. Until then the bridge starts, answers `initialize`, and reports an empty tool list. That is expected, not a bug — the `roblox-get-started` skill walks the user through it.

The Assistant button is easy to miss (it's on the right side of the mezzanine bar), so if the user can't find the panel, send them to Roblox's guide, which shows it: <https://create.roblox.com/docs/assistant/guide>.

## Use

```sh
bin/rbx-studio --doctor [DIR]          # read-only status: what is installed, what is missing, next step
bin/rbx-studio-mcp --detect        # what the launcher found: data dir, version, wine, prefix
bin/rbx-studio-mcp                 # the stdio MCP server itself (what the harness spawns)
bin/rbx-studio                     # open Studio through Vinegar
```

`--detect` on a healthy machine:

```
rbx-studio-mcp detection
  vinegar data dir : /home/<you>/.var/app/org.vinegarhq.Vinegar/data/vinegar
  studio version   : …/versions/version-9b554450a0fc4e65
  StudioMCP.exe    : …/versions/version-9b554450a0fc4e65/StudioMCP.exe (ok)
  wine             : …/vinegar/kombucha/bin/wine
  WINEPREFIX       : …/vinegar/prefixes/studio
  running studio   : …/versions/version-9b554450a0fc4e65
  stdout contract  : JSON-RPC only
```

The launcher is not harness-specific: any MCP client can run it as a stdio server. `skills/roblox-get-started/references/connect.md` documents the harness wiring and a generic `mcpServers` entry.

## How it works

```
dsh ──stdio JSON-RPC──▶ bin/rbx-studio-mcp ──exec──▶ wine StudioMCP.exe
                                                          │ ws://127.0.0.1:13469
                                                          ▼
                                                  Roblox Studio (Wine, Vinegar)
```

- **`bin/rbx-studio-mcp`** finds Vinegar's data directory (`~/.var/app/org.vinegarhq.Vinegar/data/vinegar` for the Flatpak, `${XDG_DATA_HOME}/vinegar` otherwise), picks the Studio deployment — preferring the build Studio is *currently running*, so the two halves of the bridge never disagree — finds Wine (Vinegar's bundled `kombucha` build, or the `wineroot` from Vinegar's `config.toml`), sets `WINEPREFIX`, and `exec`s `StudioMCP.exe` with stdout reserved for JSON-RPC.
- **`index.ts`** mounts one `@deepseek-ai/dsh-mcp-client` instance against that launcher and registers the bundled skill. It is loaded through the harness's own resolution (the CLI entry point), so a linked checkout needs no `node_modules` of its own.
- **`skills/roblox-studio-workflow/`** covers the working loop once Studio is connected.
- **`skills/roblox-get-started/`** is the ported setup skill: Linux install/open, connection wiring per client, troubleshooting, and security notes.

Nothing in this package is a third-party MCP proxy: it starts the `StudioMCP.exe` that ships inside Studio, the official MCP server binary.

## Config

The bundle inserts one row; override it by id to configure the mount.

| Row field | Default | Meaning |
| --- | --- | --- |
| `mcp` | `true` | Mount the Studio MCP server |
| `serverName` | `Roblox_Studio` | Tool namespace: `mcp__<serverName>__<tool>` |
| `skills` | `true` | Register the bundled `roblox-get-started` skill |
| `launcher` | `<package>/bin/rbx-studio-mcp` | Launcher to spawn |
| `vineDataDir` | auto | Vinegar data dir → `RBX_STUDIO_MCP_DATA` |
| `vineConfigDir` | auto | Vinegar config dir → `RBX_STUDIO_MCP_CONFIG` |
| `wine` | auto | Wine executable → `RBX_STUDIO_MCP_WINE` |
| `wineprefix` | auto | `WINEPREFIX` → `RBX_STUDIO_MCP_PREFIX` |
| `studioMcp` | auto | `StudioMCP.exe` → `RBX_STUDIO_MCP_EXE` |
| `studioVersion` | auto | Deployment name or path → `RBX_STUDIO_MCP_VERSION` |
| `env` | `{}` | Extra launcher environment, merged last |
| `toolCallTimeoutMs` | `60000` | Per-call timeout for Studio tools |
| `failOnStartupError` | `false` | Refuse to activate when the first connection fails |
| `sandboxRoots` | `true` | Grant live sessions write access to Vinegar/Wine state under `workspace-write` (Linux only) |
| `sandboxExtraRoots` | `[]` | Extra existing directories to grant alongside the discovered Vinegar roots |
| `projectsDir` | `~/Projects` | Directory the Flatpak Vinegar may read, granted read-only on activation; `false` disables |
| `guardrails.killStudio` | `deny` | Kill commands aimed at Studio, StudioMCP, or Vinegar: `deny`, `ask`, or `off` |
| `guardrails.publish` | `deny` | Open Cloud requests that publish a place or experience version: `deny`, `ask`, or `off` |
| `guardrails.cloudWrites` | `ask` | Other Open Cloud writes (any method but GET or HEAD): `deny`, `ask`, or `off` |

Example override in a profile or `--patch` overlay:

```yaml
- id: dsh-rbx
  config:
    vineDataDir: /home/<you>/.var/app/org.vinegarhq.Vinegar/data/vinegar
    toolCallTimeoutMs: 120000
```

The launcher also reads `RBX_STUDIO_MCP_*` from its own environment, so the same knobs work outside the harness.

### Sandbox write access

On Linux, the plugin grants each live DSH session runtime write access to the
Vinegar/Wine state directories the launcher needs (`ctx.sandboxPolicy.registerWritableRoot`).
That lets a command under the default `workspace-write` file sandbox start the
Studio MCP launcher without switching to `danger-full-access`: Wine must update
its registry and token files under the Vinegar data directory and Wine prefix,
which lie outside the session workspace.

The plugin discovers the Flatpak root (`~/.var/app/org.vinegarhq.Vinegar`),
native Vinegar dirs (`~/.local/share/vinegar`, `~/.config/vinegar`,
`~/.cache/vinegar`), and any `vineDataDir`, `vineConfigDir`, `wineprefix` or
`RBX_STUDIO_MCP_DATA`/`CONFIG`/`PREFIX` paths, keeping only existing physical
directories. Grants are runtime-only (never persisted), apply to current and
future sessions, and are released when a session is disposed. Set
`sandboxRoots: false` to opt out, or `sandboxExtraRoots` for other Wine state.
Because the sandbox ignores extra roots under `read-only`, the session still
needs `workspace-write` (the default in the web profile) for the bridge to run.

### Projects access

On activation, if the Vinegar Flatpak is installed and `projectsDir` (default
`~/Projects`) exists, the plugin runs
`flatpak override --user --filesystem=<dir>:ro org.vinegarhq.Vinegar`. It first
reads the current permissions and skips the call when an existing grant already
covers the directory, so it never narrows a grant. It runs with argv and no
shell, never throws, and logs one line. Studio must be restarted to see the
grant. The Flatpak already grants `~/Documents`, so places there need nothing.

### Guardrails

The plugin subscribes to the harness's `tools/pre-execute` hook. A call that
matches a guardrail is denied, or sent for approval when set to `ask`. A denial
or an unanswered approval is fail-closed.

- `killStudio` matches a `bash` command with a kill word (`kill`, `pkill`,
  `killall`, `taskkill`, `flatpak kill`, `--killstudio`) that names Studio,
  StudioMCP, Vinegar, or Wine's server, or that signals a PID whose live command
  line does. It is a best-effort filter over command text, not a sandbox.
- `publish` matches an `open_cloud_invoke` call (any bridge prefix) that is not a
  read and whose endpoint is a `versions` endpoint or whose body has
  `versionType=Published`.
- `cloudWrites` matches any other `open_cloud_invoke` call that is not a GET or
  HEAD, or has no method.

Coverage: DSH's own tool calls and calls that reach DSH through Claude Code's
MCP bridge. Claude Code's built-in Bash runs inside Claude Code, and it does not
pass this hook unless the Claude driver routes built-in tools through DSH
approval (`approveBuiltinTools`). The guardrails cannot see those calls. The
`roblox-studio-workflow` skill states the same rules for every session.

## Files

| File | Role |
| --- | --- |
| `index.ts` / `lib/index.js` | Cordis plugin: mounts the MCP client against the bundled launcher, registers the bundled skills, grants Vinegar's Flatpak read access to `projectsDir`, guards Studio-killing and publishing tool calls |
| `bin/rbx-studio-mcp` | Stdio MCP launcher: Vinegar discovery, Wine selection, `StudioMCP.exe` exec |
| `bin/rbx-studio` | Opens Studio through Vinegar |
| `skills/roblox-get-started/` | Ported setup skill (`SKILL.md`, `references/`, `SECURITY.md`) |
| `skills/roblox-studio-workflow/` | How to open, test, save, and close places in a connected Studio, and what its errors mean |
| `cordis.patch.yml` | Bundle layer: one `dsh-rbx` row |
| `tests/fixtures/` | Loader stand-in used by `selfcheck.ts` |
| `selfcheck.ts` | Packaging, launcher, skill, and mount asserts: `pnpm selfcheck` |

## Caveats

- **Vinegar is required.** There is no Roblox-published Linux build; Vinegar is the supported way to run Studio on Linux.
- **Studio's MCP server is opt-in per account** and must be enabled in Studio's UI by the user (see above).
- **`kombucha: ntsync is unavailable, performance will be affected.`** on stderr is a harmless Wine notice on kernels without `ntsync`; it does not affect the MCP bridge.
- The launcher detects the running Studio from `/proc` command lines, so it needs permission to read `/proc` — normal on a desktop, sometimes restricted in containers.
- Studio's tool set varies with the Studio version and its feature flags.

## License

MIT. See [LICENSE](LICENSE). Roblox Studio, `StudioMCP.exe`, and Roblox's tool names belong to Roblox Corporation; Vinegar is a separate GPL-3.0 project.
