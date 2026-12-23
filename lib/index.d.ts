/**
 * Roblox Studio for DeepSeek Harness, on Linux.
 *
 * Roblox does not ship its Studio MCP server for Linux. On Linux, Roblox
 * Studio itself runs under Wine through
 * [Vinegar](https://github.com/vinegarhq/vinegar), and so does `StudioMCP.exe`.
 * This plugin wires that bridge into the harness:
 *
 * 1. It mounts one `@deepseek-ai/dsh-mcp-client` instance for the stdio server
 *    `bin/rbx-studio-mcp` shipped beside this file, so Studio's tools appear as
 *    `mcp__Roblox_Studio__<tool>`.
 * 2. It registers the `roblox-get-started` skill, which walks a user through
 *    installing Vinegar, opening Studio, and turning on Studio's MCP server,
 *    and the `roblox-studio-workflow` skill for working in a connected Studio.
 * 3. It gives the Flatpak Vinegar read-only access to the projects directory,
 *    so Studio can open places kept there, and it guards tool calls that would
 *    kill Studio or publish to Roblox (`tools/pre-execute`).
 *
 * The launcher, not this file, owns every platform detail (Vinegar's data
 * directory, the Wine build, the running Studio's version). It is also usable
 * on its own by any MCP client, which is what `skills/…/references/connect.md`
 * documents.
 *
 * Bundle entry: `cordis.patch.yml` inserts one row for this package. Nothing
 * else is required; the MCP row is mounted here so the launcher path is always
 * the one inside this installation, never a hardcoded string.
 *
 * @module dsh-rbx
 */
/** Cordis plugin name used by loader diagnostics. */
export declare const name = "roblox-studio";
/**
 * `ctx.skills` is required to publish the setup skill. The MCP client is loaded
 * dynamically and tolerates its own absence, so it is not an injection.
 */
export declare const inject: string[];
/** Package specifier of the harness MCP client plugin this bridges into. */
export declare const MCP_CLIENT_SPECIFIER = "@deepseek-ai/dsh-mcp-client";
/** Stable server namespace; Studio's own Quick Connect writes `Roblox_Studio`. */
export declare const DEFAULT_SERVER_NAME = "Roblox_Studio";
/** Relative path of the stdio MCP launcher inside this package. */
export declare const LAUNCHER_RELATIVE_PATH = "bin/rbx-studio-mcp";
/** Relative path of the skills directory inside this package. */
export declare const SKILLS_RELATIVE_PATH = "skills";
/** Plugin configuration; every field is optional. */
export interface Config {
    /** Mount the Studio MCP server. Default `true`. */
    mcp?: boolean;
    /**
     * Server namespace for the discovered tools. Default `Roblox_Studio`.
     * Must match `[A-Za-z0-9_-]{1,32}` and be unique in this scope.
     */
    serverName?: string;
    /** Absolute path to the launcher, when it was moved out of this package. */
    launcher?: string;
    /** Register the bundled `roblox-get-started` skill. Default `true`. */
    skills?: boolean;
    /** Vinegar data directory; same meaning as `RBX_STUDIO_MCP_DATA`. */
    vineDataDir?: string;
    /** Vinegar config directory; same meaning as `RBX_STUDIO_MCP_CONFIG`. */
    vineConfigDir?: string;
    /** Wine executable; same meaning as `RBX_STUDIO_MCP_WINE`. */
    wine?: string;
    /** `WINEPREFIX`; same meaning as `RBX_STUDIO_MCP_PREFIX`. */
    wineprefix?: string;
    /** `StudioMCP.exe`; same meaning as `RBX_STUDIO_MCP_EXE`. */
    studioMcp?: string;
    /** Studio deployment name or absolute path; same as `RBX_STUDIO_MCP_VERSION`. */
    studioVersion?: string;
    /** Extra environment variables for the launcher, merged last. */
    env?: Record<string, string>;
    /** Per-call timeout for Studio tools, in milliseconds. Default 60000. */
    toolCallTimeoutMs?: number;
    /** Reject plugin activation when the initial MCP connection fails. Default `false`. */
    failOnStartupError?: boolean;
    /**
     * Grant live sessions write access to the Vinegar/Wine state under the
     * `workspace-write` sandbox. Default `true` on Linux (other platforms no-op).
     */
    sandboxRoots?: boolean;
    /** Extra existing directories to grant alongside the discovered Vinegar roots. */
    sandboxExtraRoots?: string[];
    /**
     * Absolute directory of Roblox projects that the Flatpak Vinegar may read, so
     * Studio can open them. Granted read-only on activation when the Flatpak is
     * installed and the directory exists. `false` disables. Default `~/Projects`.
     * Studio must be restarted before it sees a new grant.
     */
    projectsDir?: string | false;
    /** Actions for tool calls that would kill Studio or publish; see {@link Guardrails}. */
    guardrails?: Guardrails;
}
/** What a guardrail does when it matches a tool call. `off` disables that guardrail. */
export type GuardAction = 'deny' | 'ask' | 'off';
/** Per-kind guardrail actions. Unset fields take the defaults shown. */
export interface Guardrails {
    /**
     * `kill`, `pkill`, `killall`, `taskkill`, `flatpak kill`, or `--killstudio`
     * aimed at Studio, StudioMCP, or Vinegar, found in a `bash` command. Default `deny`.
     */
    killStudio?: GuardAction;
    /** Open Cloud requests that publish a place or experience version. Default `deny`. */
    publish?: GuardAction;
    /** Other Open Cloud requests that write (any method but GET or HEAD). Default `ask`. */
    cloudWrites?: GuardAction;
}
/** Guardrail actions with every default applied. */
export interface ResolvedGuardrails {
    killStudio: GuardAction;
    publish: GuardAction;
    cloudWrites: GuardAction;
}
/** Log sink for the projects grant: one line per outcome. */
export interface GrantLog {
    info(message: string): void;
    warn(message: string): void;
}
/** Outcome of one `flatpak` call. Failures come back as a non-zero code, never a throw. */
export interface FlatpakRun {
    code: number;
    stdout: string;
    stderr: string;
}
/** Runs `flatpak` with an argv. Injected so tests never touch a real Flatpak. */
export type FlatpakRunner = (argv: readonly string[]) => Promise<FlatpakRun>;
/** A tool call as the guard reads it: the harness's pending call name and parsed arguments. */
export interface GuardedCall {
    name: string;
    arguments: unknown;
}
/** A guardrail match: its action, a stable code, and the reason shown to the model and the user. */
export interface GuardVerdict {
    action: 'deny' | 'ask';
    code: string;
    reason: string;
}
/** The `tools/pre-execute` decision for a match: a denial, or a request for approval. */
export type GuardDecision = {
    kind: 'deny';
    reason: string;
    info: {
        name: string;
        code: string;
    };
} | {
    kind: 'ask';
    reason: string;
    displayReason: {
        en: string;
    };
};
/** The subset of the Cordis context this plugin uses. */
export interface PluginContext {
    logger?: {
        info(message: string, ...rest: unknown[]): void;
        warn(message: string, ...rest: unknown[]): void;
        error(message: string, ...rest: unknown[]): void;
    };
    skills: {
        register(skill: {
            name: string;
            description: string;
            whenToUse?: string;
            content: string;
            path?: string;
            resourceBase?: {
                kind: 'directory';
                path: string;
            };
            invocation?: {
                modelInvocable: boolean;
                userInvocable: boolean;
            };
        }): () => void;
    };
    plugin(plugin: unknown, config?: unknown): unknown;
    /** Cordis scoped injection, present on real contexts only. */
    inject?: (deps: string[], callback: (scope: unknown) => void) => unknown;
}
/** One skill parsed from `skills/<name>/SKILL.md`. */
export interface ParsedSkill {
    /** Kebab-case skill name from frontmatter. */
    name: string;
    /** Routing description from frontmatter. */
    description: string;
    /** Optional extra routing guidance. */
    whenToUse?: string;
    /** Markdown body after the frontmatter block. */
    content: string;
    /** Absolute path of the `SKILL.md` this was read from. */
    path: string;
}
/** Minimal YAML frontmatter reader: enough for this package's own skills. */
export declare function parseSkillDocument(raw: string): {
    data: Record<string, string>;
    body: string;
};
/** Placeholder bundled skills use for this package's absolute `bin/` directory. */
export declare const BIN_PLACEHOLDER = "{{DSH_RBX_BIN}}";
/**
 * Replace {@link BIN_PLACEHOLDER} with the absolute `bin/` directory, so a
 * skill's commands work from any project directory, not only the plugin's own.
 * @param content - the skill body as read from disk.
 * @param binDir - absolute path of this package's `bin/` directory.
 */
export declare function renderSkillContent(content: string, binDir: string): string;
/**
 * Read every `<dir>/<name>/SKILL.md` bundle exactly one level deep, in sorted
 * order. A directory without a `SKILL.md` file is skipped rather than fatal.
 * @param skillsDir - absolute path of the package's `skills/` directory.
 * @returns the parsed skills; malformed frontmatter throws with the file path.
 */
export declare function readSkills(skillsDir: string): ParsedSkill[];
/**
 * Walk up from a module URL until a `package.json` naming this package is
 * found, so the plugin works both from `lib/` and straight from `index.ts`.
 * @param startDir - directory of the running module.
 * @returns the package root, or the start directory when no marker is found.
 */
export declare function findPackageRoot(startDir: string): string;
/** This package's root directory, resolved from the running module. */
export declare function packageRoot(): string;
/**
 * Build the launcher's explicit environment from plugin config. Values are
 * passed through `mcp-client`'s own `env`, because ambient `RBX_*` names are
 * not scrubbed but ambient `DSH_*` names are.
 * @param config - the plugin configuration.
 * @returns the environment entries to set, omitting unset fields.
 */
export declare function launcherEnv(config: Config): Record<string, string>;
/** Inputs for {@link wineWritableRoots}; all default to the current process. */
export interface WineWritableRootOptions {
    /** Home directory used for default Vinegar locations. Default `os.homedir()`. */
    home?: string;
    /** Environment overrides; same variable names the launcher understands. */
    env?: Record<string, string | undefined>;
    /** Plugin config, including explicit directories and `sandboxExtraRoots`. */
    config?: Config;
    /** Platform to discover for. Default `process.platform`. */
    platform?: NodeJS.Platform;
}
/**
 * Discover the Vinegar/Wine state roots that a `workspace-write` sandbox must
 * expose to the Studio MCP launcher. The launcher writes Wine's registry and
 * StudioMCP's token under Vinegar's data, config, cache, and prefix directories.
 * Only existing physical directories are returned; the sandbox rejects missing,
 * non-directory, and uncanonical spellings.
 * @param options - home, environment, config, and platform overrides.
 * @returns canonical, deduplicated directories; empty off Linux or when none exist.
 */
export declare function wineWritableRoots(options?: WineWritableRootOptions): string[];
/**
 * Register the Vinegar/Wine roots as runtime writable-root grants for every
 * live session and each session created later, so workspace-write bash can
 * start Studio's Wine bridge. Grants follow the plugin's lifetime; grants for
 * resumed sessions are re-registered when `session/created` fires.
 * @param ctx - plugin context carrying Cordis `inject`.
 * @param roots - physical absolute directories to grant.
 * @param warn - diagnostic sink for registration failures.
 */
export declare function installSandboxGrants(ctx: PluginContext, roots: readonly string[], warn?: (message: string) => void): void;
/** Vinegar's Flatpak application id; the only Flatpak the projects grant touches. */
export declare const VINEGAR_FLATPAK_ID = "org.vinegarhq.Vinegar";
/** Fill defaults; an unknown action name falls back to that guardrail's default. */
export declare function resolveGuardrails(input?: Guardrails): ResolvedGuardrails;
/** The live command line of a process, or `undefined`. Reads `/proc`, so Linux-only. */
export declare function readProcCmdline(pid: number): string | undefined;
/**
 * True when a shell command would signal Studio, StudioMCP, or Vinegar. The
 * check is on the words of the command, so a `kill` with a PID is matched by
 * that PID's live command line, and `pkill RobloxStudio` by its pattern. It is
 * a best-effort filter, not a sandbox: it does not follow shell expansions that
 * build a name at run time.
 * @param command - the shell command text.
 * @param cmdlineOf - resolves a PID to its command line; defaults to `/proc`.
 */
export declare function isStudioKillCommand(command: string, cmdlineOf?: (pid: number) => string | undefined): boolean;
/** True when an Open Cloud request publishes a version (a `versions` endpoint or `versionType=Published`). */
export declare function isPublishRequest(args: Record<string, unknown>): boolean;
/**
 * Decide whether one tool call trips a guardrail. Pure apart from the optional
 * PID lookup, so tests can drive it with fixed command lines.
 * - `bash` commands that would kill Studio, StudioMCP, or Vinegar: `killStudio`.
 * - Open Cloud calls that publish: `publish`; other Open Cloud calls that are not
 *   GET or HEAD (or have no method): `cloudWrites`.
 * @param call - the pending call's name and parsed arguments.
 * @param rails - resolved guardrail actions.
 * @param cmdlineOf - resolves a PID to its command line.
 * @returns the verdict, or `undefined` when the call may run.
 */
export declare function guardVerdict(call: GuardedCall, rails: ResolvedGuardrails, cmdlineOf?: (pid: number) => string | undefined): GuardVerdict | undefined;
/** The `tools/pre-execute` decision for a verdict: a denial, or a request for approval. */
export declare function guardDecision(verdict: GuardVerdict): GuardDecision;
/**
 * Subscribe to `tools/pre-execute` so calls that trip a guardrail are denied, or
 * held for approval. A waterfall listener that does not match calls `next()`,
 * so other listeners still see the call. Denial and approval are fail-closed: an
 * `ask` with no approval service is denied by the harness.
 *
 * Coverage: DSH's own tool calls and calls bridged from Claude Code's MCP
 * bridge. Claude Code's built-in `Bash` runs inside Claude Code and does not
 * pass this hook unless the Claude driver routes it through approval.
 * @param ctx - plugin context; `ctx.inject` must be present on real contexts.
 * @param rails - resolved guardrail actions.
 */
export declare function installToolGuards(ctx: PluginContext, rails: ResolvedGuardrails): void;
/** Where the projects grant looks, or `undefined` when `projectsDir` is `false`. */
export declare function resolveProjectsDir(config: Config, home?: string): string | undefined;
/**
 * Run `flatpak` with an argv, never through a shell, and resolve with its exit
 * code and output. A missing binary or a timeout resolves non-zero.
 * @param argv - the `flatpak` arguments, without the program name.
 */
export declare function execFlatpak(argv: readonly string[]): Promise<FlatpakRun>;
/**
 * Absolute paths named by the `filesystems=` lines of Flatpak permission output.
 * `home` maps to the home directory, `host` to `/`, `~/x` to `<home>/x`, and
 * absolute paths keep their path with any `:ro`, `:rw`, or `:create` suffix
 * removed. Other keywords (`xdg-*`, `host-os`, …) name no arbitrary directory and
 * are dropped.
 * @param text - `flatpak override --show` or `flatpak info --show-permissions` output.
 * @param home - the home directory for `home` and `~` entries.
 */
export declare function parseFilesystemEntries(text: string, home: string): string[];
/** The projects grant decision: grant, or skip because an existing grant already covers the directory. */
export type ProjectsGrantPlan = {
    action: 'grant';
} | {
    action: 'skip';
    reason: string;
};
/**
 * Decide whether the projects grant is needed. A grant on the directory or any
 * ancestor already gives access, and adding a `:ro` entry for a directory that
 * has a read-write grant would narrow it, so that case is skipped too.
 * @param dir - the canonical absolute directory.
 * @param granted - absolute paths already granted, from {@link parseFilesystemEntries}.
 */
export declare function planProjectsGrant(dir: string, granted: readonly string[]): ProjectsGrantPlan;
/**
 * Give the Flatpak Vinegar read-only access to the projects directory, so Studio
 * can open places kept there. Changes nothing unless the directory exists, the
 * Flatpak is installed, and no existing grant already covers the directory.
 * Never throws and never narrows an existing grant. Studio must be restarted to
 * see a new grant.
 * @param dir - the configured directory, or `undefined` when disabled.
 * @param log - one line per outcome.
 * @param run - runs `flatpak`; defaults to {@link execFlatpak}.
 */
export declare function grantProjectsAccess(dir: string | undefined, log: GrantLog, run?: FlatpakRunner): Promise<void>;
/**
 * Load the harness MCP client.
 *
 * A linked or installed out-of-tree plugin has no `node_modules` of its own, so
 * the bare specifier only resolves when the profile happens to provide it. When
 * it does not, resolve the harness's own copy from the running entry point
 * (the `dsh` CLI's `bin.js`): realpath first, because the pnpm link layout only
 * exposes a package's dependencies beside its real location. That yields the
 * same physical module the harness would load, so its services stay shared.
 *
 * `DSH_RBX_MCP_CLIENT` overrides the specifier or absolute path.
 * @returns the plugin module namespace, or `undefined` when nothing resolved.
 */
export declare function loadMcpClient(): Promise<{
    apply?: unknown;
} | undefined>;
/**
 * Register the Roblox Studio bundle: the bundled setup skill and, unless
 * disabled, the Studio MCP server behind the bundled launcher.
 * @param ctx - plugin context; `ctx.skills` must be mounted.
 * @param config - optional overrides for paths, the server name, and the launcher environment.
 */
export declare function apply(ctx: PluginContext, config?: Config): void;
