---
name: roblox-studio-workflow
description: Work inside a connected Roblox Studio through its MCP tools (mcp__Roblox_Studio__*) on Linux. Covers the studio_id, opening a .rbxl from ~/Projects or ~/Documents, rojo serve for live sync, playtests and console output, screenshots, saving and closing a place without losing work, and the timeouts and errors Studio returns. Use for any task that opens, edits, tests, saves or closes a Roblox place while Studio is connected, or when a Studio tool returns REQUEST_TIMEOUT, "Place is not open", "not connected", "already open", or a "Save changes" prompt. Don't use it to install Vinegar or turn on Studio's MCP setting; that is roblox-get-started.
---

# Work in a connected Roblox Studio

Studio runs under Wine through Vinegar. Its tools appear as `mcp__Roblox_Studio__<tool>`. This skill covers the working loop. Setup and the MCP switch are in `roblox-get-started`.

## Rules that protect the user's work

- **Never quit, kill, or restart Studio or Vinegar.** Studio may hold unsaved work. The dsh-rbx plugin denies harness shell commands that would kill Studio, StudioMCP, Vinegar, or a PID that belongs to them. Treat that as a backstop, not as permission. Ask the user to quit Studio.
- **Never click, type into, or dismiss a Studio dialog**, including with `user_mouse_input`, `user_keyboard_input`, or computer-use clicks. A "Save changes to …?" prompt is the user's decision. Ask them.
- **Never publish.** `open_cloud_invoke` requests that publish a version are denied. Other Open Cloud writes through `open_cloud_invoke` ask the user first. The user publishes from Studio.
- **Use the harness tools.** Don't write your own MCP client, bridge, or `npx` server. The plugin already mounts Studio's server.

## 1. Find the instance

Call `mcp__Roblox_Studio__list_roblox_studios`. Each entry has `id` (the `studio_id`), `name`, `mode`, `state`, and `responsive`.

- `[]`: Studio is closed, or its MCP setting is off. Go to `roblox-get-started`.
- `mode: "Unavailable"` with `state: "Place is not open"`: Studio is running with no place. Open one (section 2).
- `responsive: false`: Studio is busy. Re-list once; if it's still unresponsive, tell the user and re-list when they say it's done. Don't kill it, and don't loop.
- Several entries: match `name` to what the user said, or ask.

Pass `studio_id` to every call, taken from the latest reply. It can change when a place opens or closes. An `open_place` reply says that Studio reconnects "within a few seconds", so retry a call that fails before then. "The requested `studio_id` is not connected" means: re-list, then use the entry whose `name` matches.

## 2. Open a place

`open_place` takes `file_path` and `studio_id`. Pass the Linux absolute path, for example `/home/<you>/Documents/place.rbxl`. Studio echoes that path back, and past sessions used it successfully.

- **~/Documents works with no setup.** Vinegar's Flatpak already has access to it.
- **~/Projects needs a grant.** On activation the dsh-rbx plugin gives the Vinegar Flatpak read-only access to `projectsDir` (default `~/Projects`), when the Flatpak is installed and the directory exists. The plugin logs what it did. **Studio must be restarted to see a new grant.** Past sessions hit "The file failed to open" on ~/Projects paths. The same file opened once a copy was in a location Vinegar could read. Don't make that copy to work around it. If the grant is missing or failed, ask the user.
- **Projects outside `~/Projects` and `~/Documents`** are not readable by Vinegar by default. Run `{{DSH_RBX_BIN}}/rbx-studio --doctor <project dir>` to check. If it says no, the user approves the one-line grant in `roblox-get-started` `references/install.md` section E, then restarts Studio. The grant is read-only, so saving into that directory may fail; say so.
- Don't copy `.rbxl` files around to make them openable. Open the real file.
- "A place is already open. Call close_place first." Save and close the current place first (section 6).
- "GetPlaceInfoFailure: Does not meet open place requirements" means Studio rejected the file. Check how the file was built. Don't guess a fix.
- An `opened: true` reply gives the `studio_id` to keep.

## 3. Live sync and builds

- Start `rojo serve` before you click Connect in the Rojo plugin inside Studio. A past session's Connect failed because the server was not running. Run it as a background job on the port the Rojo plugin is set to, for example `rojo serve default.project.json --port <port>`.
- Keep the server job alive. If it dies, restart it before reconnecting.
- Run checks that don't need Studio (formatting, linting, type checks, headless tests, builds) with the project's own scripts, not through Studio.

## 4. Playtest

- `start_stop_play` with `is_start: true` or `false` and the `studio_id`. Replies are "Game Started" and "Game Stopped".
- While a playtest runs, `execute_luau` with `datamodel_type` `"Server"` or `"Client"` runs code on that side, and `get_console_output` returns the printed lines.
- Keep each `execute_luau` short. It takes a `timeout` argument, and past calls returned `REQUEST_TIMEOUT` several times. Retry once with less work. If it keeps failing, call `get_studio_state`. Don't kill Studio.
- Stop the playtest (`is_start: false`) before you save or close.

## 5. Screenshots, only when you need to see something

- `screen_capture` returns an image that goes into your context. Past sessions made hundreds of captures and flooded context with them.
- Check state with `execute_luau` or `get_console_output` first. Capture only to answer a visual question, one capture per question, with a `capture_id` you can refer back to. Don't capture in a loop.

## 6. Save, then close

1. `save_place` with the `studio_id`. Reply: "Saved to the local place file", with `filePath`.
2. `close_place` with the `studio_id`. Reply: `{"closed": true}`.
3. `list_roblox_studios` confirms it: `[]`, or `state: "Place is not open"`.

`close_place` timed out with `REQUEST_TIMEOUT` in several past sessions. In at least one, Studio was showing **"Save changes to <name>?"**. When that happens:

1. Re-list. If the place is still open, try `save_place` once, then `close_place` again.
2. If it is still stuck, tell the user what you see: the place name, the prompt, and that you have not answered it. Ask them to save or close it.
3. Don't click Cancel, Don't Save, or any other button, and don't kill Studio. Whether to save or discard is the user's choice. In one past session an agent clicked Cancel on that prompt, and the user had to be asked afterwards.

If the user has an open place with changes you didn't make, don't close it without asking.

## 7. Errors and what to do

| Symptom | What it usually means | Do this |
| --- | --- | --- |
| `REQUEST_TIMEOUT` on `close_place` | Often a save prompt is open | Section 6 |
| `REQUEST_TIMEOUT` on `execute_luau` | The call is too long, or Studio is busy | Shorten it, retry once, then `get_studio_state` |
| "The requested `studio_id` is not connected" | The `studio_id` is stale | Re-list and match on `name` |
| "A place is already open" | A place is open | Save, close, then open |
| "The file failed to open" | Studio can't read the file | Section 2 (grant, restart Studio, or check the file) |
| `GetPlaceInfoFailure` | Studio rejected the file as a place | Check how it was built |
| `responsive: false` | Studio is busy | Re-list once, then tell the user |
| Open Cloud: "not a file or inside a directory shared with the Assistant" | Studio's local file access doesn't include that path | Ask the user to add the directory under Studio's Assistant Settings, MCP Permissions, Local file access |
| `flatpak run` from a sandboxed shell: "Unable to allocate instance id" | The sandbox can't start Vinegar | Ask the user to start Studio from their own session |
| `script_read` returns the whole file despite line range | `should_read_entire_file` defaults to true | Pass `should_read_entire_file: false` with your start/end line |
| `user_mouse_input` rejects `wait_time_ms` | Value outside allowed bounds | Keep `wait_time_ms` within the schema's bounds |
| `execute_luau` fails on Client datamodel in Edit mode | No playtest is running | Use Edit/Server datamodel or call `start_stop_play` first |
| `list_roblox_skills` returns `Place is not open` | No place loaded in Studio yet | Open a place first (section 2), then load skills |
| `video_capture` returns `NoDeviceSupport` | Recording unsupported under Linux/Wine | Don't call stop after failed start; use targeted `screen_capture` instead (avoid retaking identical camera views) |

## 8. Where the guards apply

The kill and publish guards are dsh-rbx `tools/pre-execute` hooks. They cover DSH's own `bash` tool and Open Cloud calls, including calls bridged from Claude Code. They don't cover Claude Code's built-in Bash in a Claude driver session. The rules above apply everywhere, whether or not a guard can see the call.
