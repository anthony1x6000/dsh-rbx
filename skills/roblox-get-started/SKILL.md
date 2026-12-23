---
name: roblox-get-started
description: Get Roblox Studio connected on Linux so you can build Roblox games with the user. Use whenever the user asks to use Roblox, Roblox Studio, or Luau in any project, including a new or empty project, or wants to make or work on a Roblox game and Studio isn't connected yet, says "continue Roblox setup", or the Studio tools are missing, failing, or `list_roblox_studios` returns nothing. It checks what is installed, installs Vinegar and Studio if they're missing (user-level, no sudo), opens Studio, and confirms the connection. Don't use it once a Studio instance is listed and the user is just building.
---

# Get started with Roblox Studio on Linux

This skill gets you to a working Studio connection, then stops. After that, use the Studio tools (`mcp__Roblox_Studio__*`) and Studio's own `skill` tool for the actual work.

On Linux, Roblox Studio runs under Wine through [Vinegar](https://github.com/vinegarhq/vinegar). Studio itself, and Studio's MCP server (`StudioMCP.exe`), are Windows programs; Vinegar makes them run natively enough. The `dsh-rbx` plugin wires that up: its launcher starts `StudioMCP.exe` under the same Wine prefix Vinegar uses, so Studio and the MCP bridge always agree on the version.

`{{DSH_RBX_BIN}}` below is the absolute path of this plugin's `bin/` directory. Use it as written, from any working directory, including a new project. The commands in `references/` write it as `<BIN>`; substitute this path.

It's safe to re-run. Each time, start at step 3 and skip whatever's already done. In a new chat, "continue Roblox setup" picks up where the user left off.

Do as much as you can yourself. The user does five things, listed once in step 5: install flatpak if it's missing, approve the plan, sign in, open a place, and turn on Studio's MCP setting. Restarting the harness is also theirs.

## References

- `references/install.md`: the check, install, open, project-access and Rojo commands for Linux, and where the user turns on Studio's MCP setting.
- `references/connect.md`: how the plugin registers and loads Studio's MCP server, and how to reuse the launcher from another MCP client.
- `references/troubleshoot.md`: symptoms and fixes.

## Rules

- **One approval, up front.** Before you change anything, list what you'll do: for example, add the Flathub remote, install Vinegar, let it download Roblox Studio, and open Studio. Ask once. That covers everything on the list. Ask again only for something that wasn't on it.
- **No sudo, ever.** Every command here is user-level. If something needs root, such as installing flatpak itself, that is the user's step.
- Vinegar is the supported way to run Studio on Linux and it downloads Studio from Roblox's own CDN. Do not install third-party MCP servers, proxies, or `npx` packages, and do not download Studio builds from mirrors.
- Never ask for, read, or type the user's Roblox password. The user signs in to Studio themselves.
- **Ask whether the user is signed in.** Ask "Are you signed in to Roblox Studio?" and believe the answer. Don't try to check it yourself.
- Never close or force-quit Studio yourself, because the user could lose unsaved work. Ask them to quit it.
- **Don't wait by sleeping or polling.** Start the long step in the background, tell the user, and check once when they report back.
- Don't restart the harness from inside it, and don't edit Studio's settings files or change system security settings.
- If a step fails, say which step and what you saw, then check `troubleshoot.md`.

## 1. Can this app reach Studio?

Check `references/connect.md` for where this app can run. The MCP bridge needs to read Vinegar's data directory (usually `~/.var/app/org.vinegarhq.Vinegar/data/vinegar`) and execute Wine. If a sandbox blocks either, say so, link https://create.roblox.com/docs/studio/setup, and keep helping in the meantime: plan the game, explain Roblox concepts, or write Luau they can paste in later. Don't leave the user at a dead end.

## 2. Already connected?

If the `mcp__Roblox_Studio__list_roblox_studios` tool is available, call it.

- **One or more instances:** go to step 7.
- **Empty list:** the bridge is running, but Studio is closed, no place is open, or the MCP setting is off. Go to step 3.
- **Tool not available, or the call fails:** the bridge isn't loaded, usually because Studio wasn't installed when the harness started. Go to step 3, and plan on step 6.

If the Studio tools appear twice, follow the duplicates section in `references/connect.md` first.

## 3. Check first

Run the one read-only check, from any directory. Pass the project directory when the user is working in one:

```sh
{{DSH_RBX_BIN}}/rbx-studio --doctor
{{DSH_RBX_BIN}}/rbx-studio --doctor /absolute/path/to/project
```

It prints whether flatpak, the Flathub remote, Vinegar, and Studio are present, whether Studio is running, and whether Vinegar can read `~/Projects` and the project. Its last line, `next:`, names the step to take. Use it as the source of truth; don't re-derive the checks by hand.

## 4. Ask once

Tell the user, in one short list, what's missing and what you'll do about it. Mention that Studio is free, comes from Roblox, and that Vinegar only downloads Roblox's own files. Then ask for approval.

If the user would rather set things up themselves, send them to https://create.roblox.com/docs/studio/setup and https://github.com/vinegarhq/vinegar. Wait until they say it's done, then run the check again (step 3).

## 5. Install and open

In this order, skipping whatever `--doctor` reports as present:

1. **flatpak missing:** stop. The user installs it with their distribution's package manager (`references/install.md` section F); you can't, because it needs root. Then run the check again.
2. **Install Vinegar** (`references/install.md` section B). It's user-level and idempotent.
3. **Open Studio** (`references/install.md` section C), in the background. The first launch downloads Studio and creates the Wine prefix; it can take several minutes. Don't wait for it. Continue to the list below.
4. **Project outside the grant:** if the check says Vinegar can't read the project, the user approves the one-line grant in `references/install.md` section E.

Then give the user what's left as **one** short list, and stop until they report back. This list is the complete set of things a human must do:

- **Install flatpak** if the check says it's missing (section F). Only if needed.
- **Sign in:** ask "Are you signed in to Roblox Studio?" If not, ask them to sign in.
- **Wait for Studio's first download** to finish, and dismiss nothing yourself; if an update prompt appears, the user lets it finish.
- **Open a place:** an existing place, or **Baseplate** on the start page.
- **Turn on the MCP setting**, if it isn't on yet: **Assistant → … → Manage MCP Servers** (**… → Settings → MCP Servers** in some versions), then turn on **Enable Studio as MCP server** (`references/install.md` section D). The Assistant panel only appears with a place open, and its button sits on the right side of the mezzanine bar. If the user can't find it, send them to <https://create.roblox.com/docs/assistant/guide>.
- **Restart the harness**, only if the Studio tools were missing at the start of this chat (step 6). The agent can't do this from inside the harness.
- **Restart Studio**, only if a project grant was added (section E).

## 6. Register and load the tools

The `dsh-rbx` plugin registers Studio's server when the harness boots, so there is usually nothing to add by hand. If the Studio tools weren't available at the start of this chat, Studio was probably missing at boot. Run the bridge check (`references/install.md`, "Verify the bridge"). If it passes, ask the user to restart the harness and repeat the request. Include the restart in the step 4 list. Never register a second Studio MCP server.

## 7. Handshake

Call `mcp__Roblox_Studio__list_roblox_studios`:

- **One or more instances:** you're connected. If several are listed, match the user's words to a `name`, or ask which one they mean before changing anything. Keep that `studio_id` for the rest of the conversation.
- **Empty list:** no place is open, or the MCP setting is off. Go back to step 5's list, then call it again when the user says it's done.
- **Tool unavailable or failing:** go to step 6, then check `references/troubleshoot.md`.

Once you're connected, tell the user in one line, then get on with what they asked for. For opening, playtesting, saving, and closing places without losing work, use the `roblox-studio-workflow` skill. For Roblox-specific guidance, call Studio's `skill` tool, which lists the skills available in their Studio version. Don't rerun this skill, and don't add another MCP server.
