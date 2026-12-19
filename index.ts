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
 *    installing Vinegar, opening Studio, and turning on Studio's MCP server.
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

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'roblox-studio'

/**
 * `ctx.skills` is required to publish the setup skill. The MCP client is loaded
 * dynamically and tolerates its own absence, so it is not an injection.
 */
export const inject = ['skills']

/** Package specifier of the harness MCP client plugin this bridges into. */
export const MCP_CLIENT_SPECIFIER = '@deepseek-ai/dsh-mcp-client'

/** Stable server namespace; Studio's own Quick Connect writes `Roblox_Studio`. */
export const DEFAULT_SERVER_NAME = 'Roblox_Studio'

/** Relative path of the stdio MCP launcher inside this package. */
export const LAUNCHER_RELATIVE_PATH = 'bin/rbx-studio-mcp'

/** Relative path of the skills directory inside this package. */
export const SKILLS_RELATIVE_PATH = 'skills'

/** Environment variable names the launcher understands, in config-key order. */
const LAUNCHER_ENV_KEYS = [
  'RBX_STUDIO_MCP_DATA',
  'RBX_STUDIO_MCP_CONFIG',
  'RBX_STUDIO_MCP_WINE',
  'RBX_STUDIO_MCP_PREFIX',
  'RBX_STUDIO_MCP_EXE',
  'RBX_STUDIO_MCP_VERSION',
] as const

/** Plugin configuration; every field is optional. */
export interface Config {
  /** Mount the Studio MCP server. Default `true`. */
  mcp?: boolean
  /**
   * Server namespace for the discovered tools. Default `Roblox_Studio`.
   * Must match `[A-Za-z0-9_-]{1,32}` and be unique in this scope.
   */
  serverName?: string
  /** Absolute path to the launcher, when it was moved out of this package. */
  launcher?: string
  /** Register the bundled `roblox-get-started` skill. Default `true`. */
  skills?: boolean
  /** Vinegar data directory; same meaning as `RBX_STUDIO_MCP_DATA`. */
  vineDataDir?: string
  /** Vinegar config directory; same meaning as `RBX_STUDIO_MCP_CONFIG`. */
  vineConfigDir?: string
  /** Wine executable; same meaning as `RBX_STUDIO_MCP_WINE`. */
  wine?: string
  /** `WINEPREFIX`; same meaning as `RBX_STUDIO_MCP_PREFIX`. */
  wineprefix?: string
  /** `StudioMCP.exe`; same meaning as `RBX_STUDIO_MCP_EXE`. */
  studioMcp?: string
  /** Studio deployment name or absolute path; same as `RBX_STUDIO_MCP_VERSION`. */
  studioVersion?: string
  /** Extra environment variables for the launcher, merged last. */
  env?: Record<string, string>
  /** Per-call timeout for Studio tools, in milliseconds. Default 60000. */
  toolCallTimeoutMs?: number
  /** Reject plugin activation when the initial MCP connection fails. Default `false`. */
  failOnStartupError?: boolean
  /**
   * Grant live sessions write access to the Vinegar/Wine state under the
   * `workspace-write` sandbox. Default `true` on Linux (other platforms no-op).
   */
  sandboxRoots?: boolean
  /** Extra existing directories to grant alongside the discovered Vinegar roots. */
  sandboxExtraRoots?: string[]
}

/** The subset of the Cordis context this plugin uses. */
export interface PluginContext {
  logger?: {
    info(message: string, ...rest: unknown[]): void
    warn(message: string, ...rest: unknown[]): void
    error(message: string, ...rest: unknown[]): void
  }
  skills: {
    register(skill: {
      name: string
      description: string
      whenToUse?: string
      content: string
      path?: string
      resourceBase?: { kind: 'directory'; path: string }
      invocation?: { modelInvocable: boolean; userInvocable: boolean }
    }): () => void
  }
  plugin(plugin: unknown, config?: unknown): unknown
  /** Cordis scoped injection, present on real contexts only. */
  inject?: (deps: string[], callback: (scope: unknown) => void) => unknown
}

/** One skill parsed from `skills/<name>/SKILL.md`. */
export interface ParsedSkill {
  /** Kebab-case skill name from frontmatter. */
  name: string
  /** Routing description from frontmatter. */
  description: string
  /** Optional extra routing guidance. */
  whenToUse?: string
  /** Markdown body after the frontmatter block. */
  content: string
  /** Absolute path of the `SKILL.md` this was read from. */
  path: string
}

/** Minimal YAML frontmatter reader: enough for this package's own skills. */
export function parseSkillDocument(raw: string): { data: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(raw)
  if (match === null) return { data: {}, body: raw }
  const data: Record<string, string> = {}
  for (const line of (match[1] ?? '').split(/\r?\n/u)) {
    const kv = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/u.exec(line)
    if (kv === null) continue
    let value = (kv[2] ?? '').trim()
    if (value.length >= 2) {
      const first = value[0]
      const last = value[value.length - 1]
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        value = value.slice(1, -1)
      }
    }
    data[kv[1] as string] = value
  }
  return { data, body: raw.slice(match[0].length) }
}

/**
 * Read every `<dir>/<name>/SKILL.md` bundle exactly one level deep, in sorted
 * order. A directory without a `SKILL.md` file is skipped rather than fatal.
 * @param skillsDir - absolute path of the package's `skills/` directory.
 * @returns the parsed skills; malformed frontmatter throws with the file path.
 */
export function readSkills(skillsDir: string): ParsedSkill[] {
  if (!existsSync(skillsDir)) return []
  const skills: ParsedSkill[] = []
  for (const entry of readdirSync(skillsDir).sort()) {
    const file = join(skillsDir, entry, 'SKILL.md')
    if (!existsSync(file)) continue
    const { data, body } = parseSkillDocument(readFileSync(file, 'utf8'))
    const skillName = data.name
    const description = data.description
    if (skillName === undefined || skillName.length === 0) {
      throw new Error(`dsh-rbx: ${file} is missing a frontmatter "name"`)
    }
    if (description === undefined || description.length === 0) {
      throw new Error(`dsh-rbx: ${file} is missing a frontmatter "description"`)
    }
    skills.push({
      name: skillName,
      description,
      ...data.whenToUse !== undefined && data.whenToUse.length > 0 ? { whenToUse: data.whenToUse } : {},
      content: body,
      path: file,
    })
  }
  return skills
}

/**
 * Walk up from a module URL until a `package.json` naming this package is
 * found, so the plugin works both from `lib/` and straight from `index.ts`.
 * @param startDir - directory of the running module.
 * @returns the package root, or the start directory when no marker is found.
 */
export function findPackageRoot(startDir: string): string {
  let dir = resolve(startDir)
  for (;;) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown }
        if (parsed.name === 'dsh-rbx') return dir
      } catch {
        // A malformed ancestor manifest is not this plugin's problem.
      }
    }
    const parent = dirname(dir)
    if (parent === dir) return resolve(startDir)
    dir = parent
  }
}

/** This package's root directory, resolved from the running module. */
export function packageRoot(): string {
  return findPackageRoot(dirname(fileURLToPath(import.meta.url)))
}

/**
 * Build the launcher's explicit environment from plugin config. Values are
 * passed through `mcp-client`'s own `env`, because ambient `RBX_*` names are
 * not scrubbed but ambient `DSH_*` names are.
 * @param config - the plugin configuration.
 * @returns the environment entries to set, omitting unset fields.
 */
export function launcherEnv(config: Config): Record<string, string> {
  const mapped: Array<[string, string | undefined]> = [
    [LAUNCHER_ENV_KEYS[0], config.vineDataDir],
    [LAUNCHER_ENV_KEYS[1], config.vineConfigDir],
    [LAUNCHER_ENV_KEYS[2], config.wine],
    [LAUNCHER_ENV_KEYS[3], config.wineprefix],
    [LAUNCHER_ENV_KEYS[4], config.studioMcp],
    [LAUNCHER_ENV_KEYS[5], config.studioVersion],
  ]
  const env: Record<string, string> = {}
  for (const [key, value] of mapped) {
    if (typeof value === 'string' && value.length > 0) env[key] = value
  }
  for (const [key, value] of Object.entries(config.env ?? {})) env[key] = String(value)
  return env
}

/** Inputs for {@link wineWritableRoots}; all default to the current process. */
export interface WineWritableRootOptions {
  /** Home directory used for default Vinegar locations. Default `os.homedir()`. */
  home?: string
  /** Environment overrides; same variable names the launcher understands. */
  env?: Record<string, string | undefined>
  /** Plugin config, including explicit directories and `sandboxExtraRoots`. */
  config?: Config
  /** Platform to discover for. Default `process.platform`. */
  platform?: NodeJS.Platform
}

/** Return `path` when it is an existing physical absolute directory. */
function physicalDirectory(path: string): string | undefined {
  if (!isAbsolute(path) || path.includes('\0')) return undefined
  try {
    const physical = realpathSync.native(path)
    if (!statSync(physical).isDirectory()) return undefined
    return physical
  } catch {
    return undefined
  }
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
export function wineWritableRoots(options: WineWritableRootOptions = {}): string[] {
  const platform = options.platform ?? process.platform
  if (platform !== 'linux') return []
  const home = options.home ?? homedir()
  const env = options.env ?? process.env
  const config = options.config ?? {}
  const dataHome = env.XDG_DATA_HOME || join(home, '.local/share')
  const configHome = env.XDG_CONFIG_HOME || join(home, '.config')
  const cacheHome = env.XDG_CACHE_HOME || join(home, '.cache')
  const launcherEnv = config.env ?? {}
  const envValue = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = env[key] ?? launcherEnv[key]
      if (value !== undefined && value.length > 0) return value
    }
    return undefined
  }
  const candidates: string[] = []
  const add = (path: string | undefined): void => {
    if (path !== undefined && path.length > 0) candidates.push(path)
  }
  // Automatic locations for the Flatpak and native Vinegar installations.
  add(join(home, '.var/app/org.vinegarhq.Vinegar'))
  add(join(dataHome, 'vinegar'))
  add(join(configHome, 'vinegar'))
  add(join(cacheHome, 'vinegar'))
  // Explicit locations from plugin config and the launcher's environment.
  add(config.vineDataDir)
  add(config.vineConfigDir)
  add(config.wineprefix)
  add(envValue('RBX_STUDIO_MCP_DATA', 'DSH_RBX_STUDIO_MCP_DATA'))
  add(envValue('RBX_STUDIO_MCP_CONFIG', 'DSH_RBX_STUDIO_MCP_CONFIG'))
  add(envValue('RBX_STUDIO_MCP_PREFIX', 'DSH_RBX_STUDIO_MCP_PREFIX'))
  for (const path of config.sandboxExtraRoots ?? []) add(path)
  const roots: string[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    const physical = physicalDirectory(candidate)
    if (physical === undefined || seen.has(physical)) continue
    seen.add(physical)
    roots.push(physical)
  }
  return roots
}

/** Minimal sessions/sandbox policy surface needed for root grants. */
interface GrantScope {
  sessions: { list(): unknown[] }
  sandboxPolicy: { registerWritableRoot(session: unknown, directory: string): () => void }
  on(event: string, listener: (session: unknown) => void): unknown
}

/**
 * Register the Vinegar/Wine roots as runtime writable-root grants for every
 * live session and each session created later, so workspace-write bash can
 * start Studio's Wine bridge. Grants follow the plugin's lifetime; grants for
 * resumed sessions are re-registered when `session/created` fires.
 * @param ctx - plugin context carrying Cordis `inject`.
 * @param roots - physical absolute directories to grant.
 * @param warn - diagnostic sink for registration failures.
 */
export function installSandboxGrants(
  ctx: PluginContext,
  roots: readonly string[],
  warn: (message: string) => void = () => {},
): void {
  if (roots.length === 0) return
  if (typeof ctx.inject !== 'function') return
  const inject = ctx.inject.bind(ctx)
  inject(['sessions', 'sandboxPolicy'], (rawScope) => {
    const scope = rawScope as GrantScope
    /** Per-session registered root disposers; grants are never persisted. */
    const sessionGrants = new WeakMap<object, Array<() => void>>()
    const grant = (session: unknown): void => {
      if (typeof session !== 'object' || session === null) return
      if (sessionGrants.has(session)) return
      const disposers: Array<() => void> = []
      for (const root of roots) {
        try {
          disposers.push(scope.sandboxPolicy.registerWritableRoot(session, root))
        } catch (error: unknown) {
          warn(`[dsh-rbx] cannot grant sandbox write access to ${root}: ${String(error)}`)
        }
      }
      if (disposers.length > 0) sessionGrants.set(session, disposers)
    }
    const release = (session: unknown): void => {
      if (typeof session !== 'object' || session === null) return
      for (const dispose of sessionGrants.get(session) ?? []) {
        try {
          dispose()
        } catch (error: unknown) {
          warn(`[dsh-rbx] cannot release sandbox write grant: ${String(error)}`)
        }
      }
      sessionGrants.delete(session)
    }
    for (const session of scope.sessions.list()) grant(session)
    scope.on('session/created', (session: unknown) => { grant(session) })
    scope.on('session/disposed', (session: unknown) => { release(session) })
  })
}

/** True when `path` is an executable regular file. */
function isExecutableFile(path: string): boolean {
  try {
    const stat = statSync(path)
    if (!stat.isFile()) return false
    return (stat.mode & 0o111) !== 0
  } catch {
    return false
  }
}

/**
 * Emit one startup diagnostic.
 *
 * `ctx.logger` is the idiomatic channel, but a host that wires no sink to it
 * swallows these lines; stderr is visible in every surface and, unlike stdout,
 * never mixes into `dsh headless`'s answer.
 * @param context - plugin context carrying the optional logger.
 * @param message - the already-prefixed diagnostic line.
 */
function notice(context: PluginContext, message: string): void {
  context.logger?.info(message)
  console.error(message)
}

/** Report a degraded or failed step; same channels as {@link notice}. */
function problem(context: PluginContext, message: string): void {
  context.logger?.warn(message)
  console.error(message)
}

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
export async function loadMcpClient(): Promise<{ apply?: unknown } | undefined> {
  const override = process.env.DSH_RBX_MCP_CLIENT
  const specifiers = override !== undefined && override.length > 0
    ? [override, MCP_CLIENT_SPECIFIER]
    : [MCP_CLIENT_SPECIFIER]
  let lastError: unknown
  for (const specifier of specifiers) {
    try {
      return (await import(specifier)) as { apply?: unknown }
    } catch (error: unknown) {
      lastError = error
    }
  }
  const anchors = [process.argv[1], process.env.DSH_RBX_HARNESS_ENTRY]
  for (const anchor of anchors) {
    if (anchor === undefined || anchor.length === 0) continue
    try {
      const require = createRequire(realpathSync(anchor))
      const resolved = require.resolve(MCP_CLIENT_SPECIFIER)
      return (await import(pathToFileURL(resolved).href)) as { apply?: unknown }
    } catch (error: unknown) {
      lastError = error
    }
  }
  throw lastError ?? new Error(`${MCP_CLIENT_SPECIFIER} could not be resolved`)
}

/**
 * Mount the harness MCP client against the bundled launcher. The import is
 * dynamic so this package still loads (skills only, with a warning) in a
 * composition that omits the MCP client.
 * @param ctx - plugin context.
 * @param config - plugin configuration.
 * @param root - this package's root directory.
 * @returns the mounted client, or `undefined` when mounting was skipped.
 */
async function mountStudioMcp(
  ctx: PluginContext,
  config: Config,
  root: string,
): Promise<unknown> {
  const launcher = config.launcher ?? join(root, LAUNCHER_RELATIVE_PATH)
  if (!existsSync(launcher)) {
    problem(ctx, 
      `[dsh-rbx] launcher not found at ${launcher}; Studio tools will not be available. `
      + 'Reinstall the dsh-rbx bundle.',
    )
    return undefined
  }
  if (!isExecutableFile(launcher)) {
    problem(ctx, 
      `[dsh-rbx] launcher ${launcher} is not executable; run: chmod +x "${launcher}"`,
    )
  }
  const env = launcherEnv(config)
  const clientConfig: Record<string, unknown> = {
    serverName: config.serverName ?? DEFAULT_SERVER_NAME,
    transport: 'stdio',
    command: launcher,
    args: [],
    env,
    cwd: root,
    failOnStartupError: config.failOnStartupError ?? false,
    reconnect: { enabled: true },
  }
  if (config.toolCallTimeoutMs !== undefined) {
    clientConfig.toolCallTimeoutMs = config.toolCallTimeoutMs
  }
  let mod: { apply?: unknown } | undefined
  try {
    mod = await loadMcpClient()
  } catch (error: unknown) {
    problem(ctx, 
      `[dsh-rbx] cannot load ${MCP_CLIENT_SPECIFIER}, so Studio's tools stay unavailable: ${String(error)}. `
      + 'It ships with the harness; set DSH_RBX_MCP_CLIENT to its entry point, or drop the mcp row.',
    )
    return undefined
  }
  if (typeof mod?.apply !== 'function') {
    problem(ctx, `[dsh-rbx] ${MCP_CLIENT_SPECIFIER} does not export a Cordis plugin; skipping the MCP mount`)
    return undefined
  }
  return ctx.plugin(mod, clientConfig)
}

/**
 * Register every bundled skill with `ctx.skills`.
 * @param ctx - plugin context.
 * @param skillsDir - absolute path of the package's `skills/` directory.
 * @returns the number of registered skills.
 */
function registerSkills(ctx: PluginContext, skillsDir: string): number {
  let skills: ParsedSkill[]
  try {
    skills = readSkills(skillsDir)
  } catch (error: unknown) {
    problem(ctx, `[dsh-rbx] cannot read bundled skills: ${String(error)}`)
    return 0
  }
  let registered = 0
  for (const skill of skills) {
    const directory = dirname(skill.path)
    try {
      ctx.skills.register({
        name: skill.name,
        description: skill.description,
        ...skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {},
        content: skill.content,
        path: skill.path,
        resourceBase: { kind: 'directory', path: directory },
      })
      registered += 1
    } catch (error: unknown) {
      problem(ctx, `[dsh-rbx] cannot register skill "${skill.name}": ${String(error)}`)
    }
  }
  return registered
}

/**
 * Register the Roblox Studio bundle: the bundled setup skill and, unless
 * disabled, the Studio MCP server behind the bundled launcher.
 * @param ctx - plugin context; `ctx.skills` must be mounted.
 * @param config - optional overrides for paths, the server name, and the launcher environment.
 */
export function apply(ctx: PluginContext, config: Config = {}): void {
  const root = packageRoot()

  if (config.skills !== false) {
    const registered = registerSkills(ctx, join(root, SKILLS_RELATIVE_PATH))
    if (registered > 0) notice(ctx, `[dsh-rbx] registered ${registered} Roblox skill(s)`)
  }

  if (config.mcp === false) {
    notice(ctx, '[dsh-rbx] MCP mounting disabled by configuration')
    return
  }
  if (config.sandboxRoots !== false) {
    const roots = wineWritableRoots({ config })
    if (roots.length > 0) {
      installSandboxGrants(ctx, roots, message => problem(ctx, message))
      notice(ctx, `[dsh-rbx] granting sessions sandbox write access to ${roots.length} Vinegar root(s)`)
    }
  }
  // The MCP client connects during its own activation; not awaiting here keeps
  // this plugin's apply synchronous, exactly like a loader-mounted row. A
  // failed connection is the client's startup policy to report.
  void mountStudioMcp(ctx, config, root).catch((error: unknown) => {
    problem(ctx, `[dsh-rbx] mounting the Studio MCP client failed: ${String(error)}`)
  })
}
