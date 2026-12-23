# Install, open, and enable Studio on Linux

Commands for the `roblox-get-started` skill. Run them as the user, never with `sudo`. Each command is self-contained. `<BIN>` is the absolute path of the plugin's `bin/` directory, given in SKILL.md. Run them only after the user has approved the actions they belong to.

On Linux, Roblox Studio runs under Wine through **Vinegar**. Vinegar downloads Studio from Roblox's own content servers and manages the Wine prefix (`~/.var/app/org.vinegarhq.Vinegar/data/vinegar/prefixes/studio` for the Flatpak). Studio's MCP server, `StudioMCP.exe`, ships inside the same deployment as `RobloxStudioBeta.exe`.

## A. Check first

This only reads. Run it without asking, from any directory. Add the project directory when the user is working in one:

```sh
<BIN>/rbx-studio --doctor
<BIN>/rbx-studio --doctor /absolute/path/to/project
```

It prints one `yes`/`no` line per check and a `next:` line. Exit 0 means Studio is installed and the project (if given) is readable by Vinegar. Then:

- `flatpak : no` → section F (the user installs flatpak; the agent cannot).
- `vinegar flatpak : no` → section B.
- `studio installed : no` → section C.
- project `: no` → section E.
- All ready → continue with SKILL.md step 5 or 7.

## B. Install Vinegar

Both commands are user-level and safe to re-run. The `flatpak info` guard skips the install when Vinegar is already there. Give the install command a timeout of at least 5 minutes.

```sh
flatpak remote-add --if-not-exists --user flathub https://flathub.org/repo/flathub.flatpakrepo
flatpak info org.vinegarhq.Vinegar >/dev/null 2>&1 || flatpak install --user -y flathub org.vinegarhq.Vinegar
```

Vinegar is a GPL-3.0 bootstrapper, not a Roblox product. It downloads Roblox Studio from Roblox's own CDN. Flathub's own install page for it is <https://flathub.org/apps/org.vinegarhq.Vinegar>. Don't install a third-party MCP server or proxy in its place.

## C. Open Studio

Vinegar installs or updates Studio on first launch, then opens it. The first run downloads roughly 1–2 GB and creates the Wine prefix. Start it in the background so the shell returns at once:

```sh
nohup flatpak run org.vinegarhq.Vinegar >/dev/null 2>&1 &
```

The agent does not wait on the download and does not poll. Tell the user Studio is downloading, give them the list in SKILL.md step 5, and check once with `--doctor` when they report back. If `--doctor` shows `studio running : yes`, use that window; don't launch a second copy. If Studio shows an update prompt, the user lets it finish. If `flatpak run` fails with "Unable to allocate instance id", the sandbox can't start Vinegar: ask the user to start Studio from their own session.

## D. Turn on the MCP setting

The user does this in Studio. Don't edit Studio's settings files. It needs a place open, because the Assistant panel only appears then.

The Assistant button sits on the **right side of the mezzanine bar** at the top of the Studio window. Roblox's guide shows where it is: <https://create.roblox.com/docs/assistant/guide> ("Access Assistant from Studio").

1. Open **Assistant** and select **… → Manage MCP Servers** (**… → Settings → MCP Servers** in some versions).
2. Turn on **Enable Studio as MCP server**.

The setting is per Roblox account, so after switching accounts it may need turning on again. When a client connects, Studio shows a green indicator with the number of connected clients.

## E. Let Vinegar read a project outside the default grant

The plugin grants read-only access to `~/Projects` on activation (its `projectsDir` setting). `~/Documents` is already readable. For any other project directory, `--doctor <dir>` says whether Vinegar can read it. If it can't, and the user approves, run:

```sh
flatpak override --user --filesystem=/absolute/path/to/project:ro org.vinegarhq.Vinegar
```

It is user-level and safe to re-run. Then the user restarts Studio, because Studio only sees new grants on start. The grant is read-only, so Studio may be unable to save into that directory; say so before relying on `save_place`. Don't copy the place somewhere Vinegar can read. If the sandbox blocks writing Flatpak overrides, ask the user to run the command themselves.

## F. Missing flatpak (the user's step)

`flatpak` is a system package. Installing it needs root, so the agent stops here and tells the user: install flatpak with their distribution's package manager (<https://flatpak.org/setup/>), then tell you when it's done. Then rerun `--doctor`. The agent does not run `sudo`, `apt`, `dnf` or `pacman` itself.

## G. Rojo and rokit (only for a project that uses Rojo)

Set this up only when the project has a `default.project.json` or the user asks for Rojo live sync. Check first:

```sh
command -v rojo >/dev/null 2>&1 && rojo --version
command -v rokit >/dev/null 2>&1 && rokit --version
```

If rokit is missing, install it from the upstream script (user-level, no sudo; it installs under the user's home directory). Include this in the approval list because it runs a script from the network:

```sh
curl -sSf https://raw.githubusercontent.com/rojo-rbx/rokit/main/scripts/install.sh | bash
```

Then, inside the project, pin Rojo and install it:

```sh
cd /absolute/path/to/project && rokit init && rokit add rojo-rbx/rojo
```

Rojo's Studio plugin is a separate install that Rojo's own documentation describes (<https://rojo.space/docs>). That step is not verified here, so check the docs before running it.

## Overrides

The launcher reads these when detection guesses wrong. Prefer the defaults; only set one when the report in `rbx-studio-mcp --detect` shows the wrong path.

| Variable | Meaning |
| --- | --- |
| `RBX_STUDIO_MCP_DATA` | Vinegar data directory (the one holding `versions/`) |
| `RBX_STUDIO_MCP_CONFIG` | Vinegar config directory (the one holding `config.toml`) |
| `RBX_STUDIO_MCP_WINE` | Wine executable to use instead of Vinegar's bundled build |
| `RBX_STUDIO_MCP_PREFIX` | `WINEPREFIX` to use |
| `RBX_STUDIO_MCP_EXE` | `StudioMCP.exe` to run |
| `RBX_STUDIO_MCP_VERSION` | Studio version directory (name under `versions/`, or an absolute path) |

## Verify the bridge

```sh
<BIN>/rbx-studio-mcp --detect
```

It prints the Vinegar data directory, the Studio version it will use, the Wine binary, and the `WINEPREFIX`, and exits non-zero when something is missing. A full handshake, independent of the harness:

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1.0"}}}' \
  | timeout 60 <BIN>/rbx-studio-mcp 2>/dev/null
```

A line containing `"serverInfo":{"name":"RobloxStudio"` means the bridge is healthy. An empty `"tools":[]` from `tools/list` just means Studio's MCP setting is off or no place is open.
