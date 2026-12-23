/**
 * Packaging and wiring asserts for dsh-rbx. Run with `pnpm selfcheck`.
 *
 * Deliberately hermetic: it never starts Studio and never requires Vinegar.
 * The Vinegar-dependent checks are marked and skipped when no install exists,
 * so a machine without one still exercises the packaging contract.
 */

import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  apply,
  findPackageRoot,
  grantProjectsAccess,
  guardVerdict,
  installSandboxGrants,
  launcherEnv,
  loadMcpClient,
  parseFilesystemEntries,
  parseSkillDocument,
  planProjectsGrant,
  readSkills,
  renderSkillContent,
  resolveGuardrails,
  resolveProjectsDir,
  wineWritableRoots,
} from './index.ts'

const root = findPackageRoot(dirname(fileURLToPath(import.meta.url)))
let failures = 0

function check(label: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`  ok   ${label}`)
    return
  }
  failures += 1
  console.error(`  FAIL ${label}${detail.length > 0 ? ` — ${detail}` : ''}`)
}

console.log('packaging')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  type: string
  main: string
  dsh?: { bundle?: { patch?: string | string[] } }
  bin?: Record<string, string>
  files?: string[]
}
check('package name is dsh-rbx', manifest.name === 'dsh-rbx')
check('package is ESM', manifest.type === 'module')
check('main entry exists', existsSync(join(root, manifest.main)), manifest.main)
check('bundle patch is declared', typeof manifest.dsh?.bundle?.patch === 'string', JSON.stringify(manifest.dsh))
const patchPath = join(root, String(manifest.dsh?.bundle?.patch))
check('bundle patch exists', existsSync(patchPath), patchPath)

const patch = readFileSync(patchPath, 'utf8')
check('bundle patch inserts the dsh-rbx row', /-\s*id:\s*dsh-rbx\b/u.test(patch) && /name:\s*'dsh-rbx'/u.test(patch))

for (const [name, relative] of Object.entries(manifest.bin ?? {})) {
  const file = join(root, relative)
  check(`bin ${name} exists`, existsSync(file), relative)
  check(`bin ${name} is executable`, existsSync(file) && (statSync(file).mode & 0o111) !== 0, relative)
}

for (const entry of manifest.files ?? []) {
  check(`files[] entry is packaged: ${entry}`, existsSync(join(root, entry)))
}

console.log('launcher')
const launcher = join(root, 'bin', 'rbx-studio-mcp')
if (existsSync(launcher)) {
  let help = ''
  try {
    help = execFileSync(launcher, ['--help'], { encoding: 'utf8' })
  } catch (error: unknown) {
    check('launcher --help runs', false, String(error))
  }
  check('launcher documents --detect', help.includes('--detect'))
  check(
    'launcher reads the Vinegar override variables',
    ['RBX_STUDIO_MCP_DATA', 'RBX_STUDIO_MCP_WINE', 'RBX_STUDIO_MCP_PREFIX', 'RBX_STUDIO_MCP_EXE']
      .every(name => readFileSync(launcher, 'utf8').includes(name)),
  )
  check(
    'launcher reserves stdout for JSON-RPC',
    readFileSync(launcher, 'utf8').includes('>&2'),
  )
}

console.log('skills')
const skills = readSkills(join(root, 'skills'))
check('exactly two bundled skills', skills.length === 2, `got ${String(skills.length)}`)
const skill = skills.find(candidate => candidate.name === 'roblox-get-started')
check('skill roblox-get-started is bundled', skill !== undefined)
check('skill has a description', (skill?.description.length ?? 0) > 80)
check('skill body mentions Vinegar', (skill?.content ?? '').includes('Vinegar'))
check('skill references are on disk', ['install.md', 'connect.md', 'troubleshoot.md']
  .every(file => existsSync(join(root, 'skills', 'roblox-get-started', 'references', file))))
check('setup skill points at the workflow skill', (skill?.content ?? '').includes('roblox-studio-workflow'))

const workflow = skills.find(candidate => candidate.name === 'roblox-studio-workflow')
check('workflow skill is bundled', workflow !== undefined)
check('workflow skill has a routing description', (workflow?.description.length ?? 0) > 120)
check('workflow skill names the Studio tools it covers',
  ['list_roblox_studios', 'open_place', 'save_place', 'close_place', 'start_stop_play', 'get_console_output',
    'screen_capture', 'open_cloud_invoke'].every(tool => (workflow?.content ?? '').includes(tool)))
check('workflow skill covers the Projects grant and save prompts',
  ['projectsDir', 'Save changes', 'REQUEST_TIMEOUT', 'rojo serve'].every(term => (workflow?.content ?? '').includes(term)))

console.log('fresh machine setup')
const setupReferences = join(root, 'skills', 'roblox-get-started', 'references')
const installDoc = readFileSync(join(setupReferences, 'install.md'), 'utf8')
const setupText = skill?.content ?? ''
const doctorScript = readFileSync(join(root, 'bin', 'rbx-studio'), 'utf8')
const shippedSetupText = [setupText, ...readdirSync(setupReferences).map(file =>
  readFileSync(join(setupReferences, file), 'utf8')), readFileSync(join(root, 'skills', 'roblox-studio-workflow', 'SKILL.md'), 'utf8')]
  .join('\n')
check('setup skill runs one check-first command: the doctor',
  setupText.includes('{{DSH_RBX_BIN}}/rbx-studio --doctor'))
check('the doctor is documented in the launcher help', doctorScript.includes('--doctor') && doctorScript.includes('--doctor)'))
check('the bin path renders to an absolute directory',
  renderSkillContent(setupText, '/opt/dsh-rbx/bin').includes('/opt/dsh-rbx/bin/rbx-studio --doctor')
  && !renderSkillContent(setupText, '/opt/dsh-rbx/bin').includes('{{DSH_RBX_BIN}}'))
check('no shipped doc uses a relative ../../bin path that breaks outside the plugin',
  !shippedSetupText.includes('../../bin'))
check('Vinegar install is user-level Flathub, idempotent',
  installDoc.includes('flatpak remote-add --if-not-exists --user flathub https://flathub.org/repo/flathub.flatpakrepo')
  && installDoc.includes('flatpak install --user -y flathub org.vinegarhq.Vinegar')
  && installDoc.includes('flatpak info org.vinegarhq.Vinegar'))
check('no shipped command runs under sudo',
  !/(^|[;&|`(]|\$\()\s*sudo\s/mu.test(shippedSetupText + doctorScript))
check('no shipped doc waits by sleeping or pausing',
  !/\bsleep\s+\d/u.test(shippedSetupText) && !/after a pause/u.test(shippedSetupText))
check('the doctor is read-only: no kill, no override writes, no installs',
  !/\b(kill|pkill|killall)\b/u.test(doctorScript)
  && !/flatpak\s+(override\s+--user|install|uninstall|remote-add|remote-delete)/u.test(doctorScript))
check('a flatpak-missing path hands the install to the user (needs root)',
  installDoc.includes('needs root') && setupText.includes('needs root'))
for (const command of [
  'flatpak remote-add --if-not-exists --user flathub https://flathub.org/repo/flathub.flatpakrepo',
  'flatpak install --user -y flathub org.vinegarhq.Vinegar',
  'flatpak override --user --filesystem=/home/tester/Work/game:ro org.vinegarhq.Vinegar',
  'nohup flatpak run org.vinegarhq.Vinegar >/dev/null 2>&1 &',
  '{{DSH_RBX_BIN}}/rbx-studio --doctor /home/tester/Work/game',
  'curl -sSf https://raw.githubusercontent.com/rojo-rbx/rokit/main/scripts/install.sh | bash',
  'rokit add rojo-rbx/rojo',
  'pgrep -f RobloxStudioBeta\\.exe',
]) {
  check(`guardrails allow the setup command: ${command.slice(0, 60)}`,
    guardVerdict({ name: 'bash', arguments: { command } }, resolveGuardrails({})) === undefined)
}

const shippedDocs = [join(root, 'README.md'), ...skills.map(item => item.path)]
  .concat(readdirSync(join(root, 'skills', 'roblox-get-started', 'references')).map(file =>
    join(root, 'skills', 'roblox-get-started', 'references', file)))
const personal = /\/home\/[A-Za-z0-9._-]+|\/Users\/[A-Za-z0-9._-]+|\bvirt\b|transit-sim|\b(?!127\.0\.0\.1\b)\d{1,3}(?:\.\d{1,3}){3}\b/u
check('shipped docs carry no personal paths, usernames, hostnames or IPs',
  shippedDocs.every(file => !personal.test(readFileSync(file, 'utf8'))),
  shippedDocs.filter(file => personal.test(readFileSync(file, 'utf8'))).join(', '))

console.log('frontmatter parser')
const parsed = parseSkillDocument('---\nname: demo\ndescription: A demo skill\nwhenToUse: never\n---\nBody\n')
check('reads name', parsed.data.name === 'demo')
check('reads description', parsed.data.description === 'A demo skill')
check('reads whenToUse', parsed.data.whenToUse === 'never')
check('strips frontmatter from the body', parsed.body === 'Body\n')
check('tolerates a document without frontmatter', parseSkillDocument('plain').body === 'plain')

console.log('config mapping')
const env = launcherEnv({ vineDataDir: '/tmp/v', wine: '/tmp/wine', env: { EXTRA: '1' } })
check('maps vineDataDir', env.RBX_STUDIO_MCP_DATA === '/tmp/v')
check('maps wine', env.RBX_STUDIO_MCP_WINE === '/tmp/wine')
check('merges extra env', env.EXTRA === '1')
check('omits unset keys', !('RBX_STUDIO_MCP_PREFIX' in env))

console.log('writable roots')
const fixtureHome = realpathSync.native(mkdtempSync(join(tmpdir(), 'dsh-rbx-home-')))
const fixtureExtra = join(fixtureHome, 'extra-root')
try {
  mkdirSync(join(fixtureHome, '.var/app/org.vinegarhq.Vinegar/data/vinegar'), { recursive: true })
  mkdirSync(join(fixtureHome, 'xdg-data/vinegar'), { recursive: true })
  mkdirSync(join(fixtureHome, 'xdg-config/vinegar'), { recursive: true })
  mkdirSync(join(fixtureHome, 'custom-data'), { recursive: true })
  mkdirSync(join(fixtureHome, 'custom-prefix'), { recursive: true })
  mkdirSync(join(fixtureHome, 'env-prefix'), { recursive: true })
  mkdirSync(fixtureExtra, { recursive: true })
  writeFileSync(join(fixtureHome, 'not-a-directory'), '')

  const roots = wineWritableRoots({
    home: fixtureHome,
    env: {
      XDG_DATA_HOME: join(fixtureHome, 'xdg-data'),
      XDG_CONFIG_HOME: join(fixtureHome, 'xdg-config'),
    },
    config: {},
    platform: 'linux',
  })
  check('finds the Flatpak Vinegar root', roots.includes(join(fixtureHome, '.var/app/org.vinegarhq.Vinegar')))
  check('finds the native Vinegar data root', roots.includes(join(fixtureHome, 'xdg-data/vinegar')))
  check('finds the native Vinegar config root', roots.includes(join(fixtureHome, 'xdg-config/vinegar')))
  check('omits missing XDG roots', !roots.includes(join(fixtureHome, '.local/share/vinegar')))
  check('returns canonical physical paths', roots.every(root => realpathSync.native(root) === root))

  const explicitRoots = wineWritableRoots({
    home: fixtureHome,
    env: { RBX_STUDIO_MCP_PREFIX: join(fixtureHome, 'env-prefix') },
    config: {
      vineDataDir: join(fixtureHome, 'custom-data'),
      wineprefix: join(fixtureHome, 'custom-prefix'),
      sandboxExtraRoots: [fixtureExtra, join(fixtureHome, 'missing-root')],
    },
    platform: 'linux',
  })
  check('includes the configured Vinegar data dir', explicitRoots.includes(join(fixtureHome, 'custom-data')))
  check('includes the configured Wine prefix', explicitRoots.includes(join(fixtureHome, 'custom-prefix')))
  check('includes the launcher env Wine prefix', explicitRoots.includes(join(fixtureHome, 'env-prefix')))
  check('includes sandboxExtraRoots', explicitRoots.includes(fixtureExtra))
  check('skips missing extra roots', !explicitRoots.includes(join(fixtureHome, 'missing-root')))
  check('does not discover roots on non-Linux platforms',
    wineWritableRoots({ home: fixtureHome, env: {}, config: {}, platform: 'darwin' }).length === 0)
  check('skips a non-directory candidate', !wineWritableRoots({
    home: fixtureHome,
    env: {},
    config: { vineDataDir: join(fixtureHome, 'not-a-directory') },
    platform: 'linux',
  }).includes(join(fixtureHome, 'not-a-directory')))

  console.log('sandbox grants')
  const existingSession = { id: 'existing' }
  const newSession = { id: 'new' }
  const liveSessions = [existingSession]
  const injectDeps: string[][] = []
  const registered: Array<[unknown, string]> = []
  const released: Array<[unknown, string]> = []
  const listeners: Record<string, (session: unknown) => void> = {}
  const warningMessages: string[] = []
  const grantCtx = {
    inject: (deps: string[], callback: (scope: unknown) => void) => {
      injectDeps.push(deps)
      callback({
        sessions: { list: () => liveSessions },
        sandboxPolicy: {
          registerWritableRoot: (session: unknown, directory: string) => {
            registered.push([session, directory])
            return () => { released.push([session, directory]) }
          },
        },
        on: (event: string, listener: (session: unknown) => void) => {
          listeners[event] = listener
          return () => {}
        },
      })
      return {}
    },
  }
  installSandboxGrants(grantCtx as never, ['/root/a', '/root/b'], message => { warningMessages.push(message) })
  check('injects sessions and sandboxPolicy',
    injectDeps.some(deps => deps.includes('sessions') && deps.includes('sandboxPolicy')), JSON.stringify(injectDeps))
  check('grants every root to an existing session',
    registered.length === 2 && registered.some(([session, root]) => session === existingSession && root === '/root/a')
      && registered.some(([session, root]) => session === existingSession && root === '/root/b'))
  listeners['session/created']?.(newSession)
  check('grants every root to a newly created session',
    registered.filter(([session]) => session === newSession).length === 2)
  listeners['session/created']?.(existingSession)
  check('does not register a session twice',
    registered.filter(([session]) => session === existingSession).length === 2)
  listeners['session/disposed']?.(newSession)
  check("releases a disposed session's grants",
    released.filter(([session]) => session === newSession).length === 2)
  check('no grant errors were reported', warningMessages.length === 0, warningMessages.join('; '))

} finally {
  rmSync(fixtureHome, { recursive: true, force: true })
}

console.log('projects access (flatpak)')
check('projectsDir defaults to ~/Projects', resolveProjectsDir({}, '/home/tester') === '/home/tester/Projects')
check('projectsDir false disables the grant', resolveProjectsDir({ projectsDir: false }, '/home/tester') === undefined)
check('projectsDir takes an explicit path', resolveProjectsDir({ projectsDir: '/srv/code' }, '/home/tester') === '/srv/code')

const flatpakEntries = parseFilesystemEntries(
  '[Context]\nshared=network;\nfilesystems=xdg-documents;~/Work:rw;/opt/a:ro;host;xdg-run/app/x:create;\n',
  '/home/tester',
)
check('parses ~ entries against the home directory', flatpakEntries.includes('/home/tester/Work'))
check('strips the access mode from absolute entries', flatpakEntries.includes('/opt/a'))
check('maps host to the filesystem root', flatpakEntries.includes('/'))
check('ignores xdg keywords', !flatpakEntries.some(entry => entry.includes('xdg')))
check('skips a directory that already has a read-write grant',
  planProjectsGrant('/home/tester/Work', flatpakEntries).action === 'skip')
check('skips a directory covered by host', planProjectsGrant('/anywhere/else', flatpakEntries).action === 'skip')
check('grants when nothing covers the directory',
  planProjectsGrant('/home/tester/Projects', ['/home/tester/Music']).action === 'grant')
check('a sibling with the same prefix is not covered',
  planProjectsGrant('/home/tester/Proj', ['/home/tester/Projects']).action === 'grant')
check('a grant on the directory covers its children',
  planProjectsGrant('/home/tester/Projects/app', ['/home/tester/Projects']).action === 'skip')

/** Canned `flatpak` answers keyed by the joined argv; anything else fails loudly. */
function fakeFlatpak(replies: Record<string, { code: number; stdout?: string; stderr?: string }>) {
  const calls: string[][] = []
  const run = async (argv: readonly string[]) => {
    calls.push([...argv])
    const reply = replies[argv.join(' ')]
    if (reply === undefined) return { code: 1, stdout: '', stderr: `unexpected call: ${argv.join(' ')}` }
    return { code: reply.code, stdout: reply.stdout ?? '', stderr: reply.stderr ?? '' }
  }
  return { run, calls }
}
const vinegar = 'org.vinegarhq.Vinegar'
const projectsTmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'dsh-rbx-projects-')))
try {
  const projectsDir = join(projectsTmp, 'Projects')
  mkdirSync(projectsDir)
  const logs = { info: [] as string[], warn: [] as string[] }
  const log = { info: (message: string) => { logs.info.push(message) }, warn: (message: string) => { logs.warn.push(message) } }

  const notInstalled = fakeFlatpak({ [`info ${vinegar}`]: { code: 1 } })
  await grantProjectsAccess(projectsDir, log, notInstalled.run)
  check('does nothing when the Flatpak is not installed', notInstalled.calls.length === 1
    && !notInstalled.calls.some(argv => argv[0] === 'override'), JSON.stringify(notInstalled.calls))

  const missing = fakeFlatpak({ [`info ${vinegar}`]: { code: 0 } })
  await grantProjectsAccess(join(projectsTmp, 'missing'), log, missing.run)
  check('does nothing when the directory does not exist', missing.calls.length === 0)

  const relative = fakeFlatpak({ [`info ${vinegar}`]: { code: 0 } })
  await grantProjectsAccess('Projects', log, relative.run)
  check('rejects a relative directory without calling flatpak', relative.calls.length === 0)
  check('reports the rejected relative directory', logs.warn.some(message => message.includes('absolute')))

  const oddDir = join(projectsTmp, 'odd:dir')
  mkdirSync(oddDir)
  const colon = fakeFlatpak({ [`info ${vinegar}`]: { code: 0 } })
  await grantProjectsAccess(oddDir, log, colon.run)
  check('rejects a directory whose path would break the override syntax', colon.calls.length === 0)

  const covered = fakeFlatpak({
    [`info ${vinegar}`]: { code: 0 },
    [`override --show ${vinegar}`]: { code: 0, stdout: `[Context]\nfilesystems=${projectsTmp}:ro;\n` },
    [`info --show-permissions ${vinegar}`]: { code: 0, stdout: '[Context]\nfilesystems=xdg-documents;\n' },
  })
  await grantProjectsAccess(projectsDir, log, covered.run)
  check('never adds an override when an ancestor is already granted',
    !covered.calls.some(argv => argv[0] === 'override' && argv[1] === '--user'), JSON.stringify(covered.calls))

  const unreadable = fakeFlatpak({
    [`info ${vinegar}`]: { code: 0 },
    [`override --show ${vinegar}`]: { code: 1, stderr: 'boom' },
  })
  await grantProjectsAccess(projectsDir, log, unreadable.run)
  check('does not grant when the current permissions cannot be read',
    !unreadable.calls.some(argv => argv[0] === 'override' && argv[1] === '--user'))

  const grantArgv = `override --user --filesystem=${projectsDir}:ro ${vinegar}`
  const granting = fakeFlatpak({
    [`info ${vinegar}`]: { code: 0 },
    [`override --show ${vinegar}`]: { code: 0, stdout: '' },
    [`info --show-permissions ${vinegar}`]: { code: 0, stdout: '[Context]\nfilesystems=xdg-documents;\n' },
    [grantArgv]: { code: 0 },
  })
  logs.info.length = 0
  await grantProjectsAccess(projectsDir, log, granting.run)
  check('grants read-only access with an argv call',
    granting.calls.some(argv => argv.join(' ') === grantArgv), JSON.stringify(granting.calls))
  check('logs one line about the grant, telling the user to restart Studio',
    logs.info.length === 1 && logs.info[0]?.includes('restart') === true, JSON.stringify(logs.info))

  const failing = fakeFlatpak({
    [`info ${vinegar}`]: { code: 0 },
    [`override --show ${vinegar}`]: { code: 0, stdout: '' },
    [`info --show-permissions ${vinegar}`]: { code: 0, stdout: '' },
    [grantArgv]: { code: 1, stderr: 'override failed' },
  })
  logs.warn.length = 0
  let threw = false
  try {
    await grantProjectsAccess(projectsDir, log, failing.run)
  } catch {
    threw = true
  }
  check('a failed override is not fatal', !threw)
  check('a failed override is reported as a warning', logs.warn.some(message => message.includes('override failed')))
} finally {
  rmSync(projectsTmp, { recursive: true, force: true })
}

console.log('tool guards')
const rails = resolveGuardrails({})
check('default guardrails deny Studio kills and publishing and ask before other cloud writes',
  rails.killStudio === 'deny' && rails.publish === 'deny' && rails.cloudWrites === 'ask', JSON.stringify(rails))
const studioPids: Record<number, string> = { 4242: 'RobloxStudioBeta.exe' }
const cmdlineOf = (pid: number): string | undefined => studioPids[pid]
const bashCall = (command: string) => ({ name: 'bash', arguments: { command } })
const actionOf = (call: { name: string; arguments: unknown }, guardrails = rails) =>
  guardVerdict(call, guardrails, cmdlineOf)?.action
check('blocks pkill of Studio', actionOf(bashCall('pkill -f RobloxStudioBeta.exe')) === 'deny')
check('blocks kill of a PID whose command line is Studio', actionOf(bashCall('kill -9 4242')) === 'deny')
check('blocks flatpak kill of Vinegar', actionOf(bashCall('flatpak kill org.vinegarhq.Vinegar')) === 'deny')
check('blocks taskkill of Studio under Wine', actionOf(bashCall('taskkill /IM RobloxStudioBeta.exe /F')) === 'deny')
check('blocks kill of a Studio PID found by pgrep', actionOf(bashCall('kill $(pgrep -f StudioMCP)')) === 'deny')
check('allows kill of an unrelated PID', actionOf(bashCall('kill -9 5555')) === undefined)
check('allows grep for Studio processes', actionOf(bashCall('ps aux | grep RobloxStudio')) === undefined)
check('allows the Rojo server', actionOf(bashCall('rojo serve default.project.json --port 34872')) === undefined)
check('killStudio ask asks instead of denying',
  actionOf(bashCall('pkill RobloxStudio'), resolveGuardrails({ killStudio: 'ask' })) === 'ask')
check('killStudio off allows the kill', actionOf(bashCall('pkill RobloxStudio'), resolveGuardrails({ killStudio: 'off' })) === undefined)
const publishCall = {
  name: 'mcp__Roblox_Studio__open_cloud_invoke',
  arguments: { method: 'POST', endpoint: '/universes/v1/1/places/2/versions?versionType=Published' },
}
check('blocks publishing a place version', actionOf(publishCall) === 'deny')
check('blocks publishing through the Claude bridge tool name',
  actionOf({ ...publishCall, name: 'mcp__dsh-tools__mcp__Roblox_Studio__open_cloud_invoke' }) === 'deny')
check('publish stays denied when cloudWrites is ask',
  actionOf(publishCall, resolveGuardrails({ publish: 'deny', cloudWrites: 'ask' })) === 'deny')
check('asks before other Open Cloud writes',
  actionOf({ name: 'mcp__Roblox_Studio__open_cloud_invoke', arguments: { method: 'POST', endpoint: '/assets/v1/assets' } }) === 'ask')
check('asks when the Open Cloud method is missing',
  actionOf({ name: 'mcp__Roblox_Studio__open_cloud_invoke', arguments: { endpoint: '/assets/v1/assets' } }) === 'ask')
check('allows Open Cloud reads',
  actionOf({ name: 'mcp__Roblox_Studio__open_cloud_invoke', arguments: { method: 'GET', endpoint: '/universes/v1/1' } }) === undefined)
check('ignores other Studio tools',
  actionOf({ name: 'mcp__Roblox_Studio__execute_luau', arguments: { code: 'print(1)' } }) === undefined)
check('tolerates non-object arguments', actionOf({ name: 'bash', arguments: 'kill 1' }) === undefined)
const verdictForKill = guardVerdict(bashCall('pkill RobloxStudio'), rails, cmdlineOf)
check('the deny reason points the agent at the workflow skill and the user',
  (verdictForKill?.reason ?? '').includes('roblox-studio-workflow') && (verdictForKill?.reason ?? '').includes('quit'))

console.log('plugin apply (mock context)')
const registered: string[] = []
const warnings: string[] = []
const mounted: Array<{ serverName?: string; command?: string; transport?: string }> = []
const mockCtx = {
  logger: {
    info: () => {},
    warn: (message: string) => { warnings.push(message) },
    error: (message: string) => { warnings.push(message) },
  },
  skills: {
    register: (value: { name: string }) => {
      registered.push(value.name)
      return () => {}
    },
  },
  plugin: (_plugin: unknown, config?: unknown) => {
    mounted.push(config as { serverName?: string })
    return {}
  },
}
// The real client ships with the harness, which this test does not have; the
// fixture proves `ctx.plugin` is reached with the right config.
const fixture = join(root, 'tests', 'fixtures', 'fixture-mcp-client.mjs')
process.env.DSH_RBX_MCP_CLIENT = fixture
apply(mockCtx as never, { projectsDir: false })
await new Promise(resolvePromise => setTimeout(resolvePromise, 1500))
check('registers the bundled skill', registered.includes('roblox-get-started'), registered.join(','))
check('mounts exactly one MCP client', mounted.length === 1, `got ${String(mounted.length)}`)
check('mounts the Roblox_Studio stdio server',
  mounted[0]?.serverName === 'Roblox_Studio' && mounted[0]?.transport === 'stdio', JSON.stringify(mounted[0]))
check('mounts the bundled launcher', mounted[0]?.command === launcher, String(mounted[0]?.command))
check('loading the MCP client logs no error', !warnings.some(message => message.includes('cannot load')))

console.log('plugin apply sandbox wiring')
const applyInjectDeps: string[][] = []
const applyRegistered: string[] = []
const applySession = { id: 'apply' }
const applyMock = {
  logger: mockCtx.logger,
  skills: mockCtx.skills,
  plugin: mockCtx.plugin,
  inject: (deps: string[], callback: (scope: unknown) => void) => {
    applyInjectDeps.push(deps)
    callback({
      sessions: { list: () => [applySession] },
      sandboxPolicy: {
        registerWritableRoot: (_session: unknown, directory: string) => {
          applyRegistered.push(directory)
          return () => {}
        },
      },
      on: () => () => {},
    })
    return {}
  },
}
const applyExtraRoot = realpathSync.native(mkdtempSync(join(tmpdir(), 'dsh-rbx-extra-')))
try {
  apply(applyMock as never, { sandboxExtraRoots: [applyExtraRoot], projectsDir: false })
} finally {
  rmSync(applyExtraRoot, { recursive: true, force: true })
}
check('apply requests the sandbox services',
  applyInjectDeps.some(deps => deps.includes('sessions') && deps.includes('sandboxPolicy')))
check('apply grants sandboxExtraRoots', applyRegistered.includes(applyExtraRoot), applyRegistered.join(','))

const optOutInjectDeps: string[][] = []
const optOutMock = {
  logger: mockCtx.logger,
  skills: mockCtx.skills,
  plugin: mockCtx.plugin,
  inject: (deps: string[], callback: (scope: unknown) => void) => {
    optOutInjectDeps.push(deps)
    callback({ sessions: { list: () => [] }, sandboxPolicy: { registerWritableRoot: () => () => {} }, on: () => () => {} })
    return {}
  },
}
apply(optOutMock as never, { sandboxRoots: false, projectsDir: false })
check('sandboxRoots:false skips grant injection',
  !optOutInjectDeps.some(deps => deps.includes('sessions') || deps.includes('sandboxPolicy')), JSON.stringify(optOutInjectDeps))
check('the default guardrails subscribe to tool calls', optOutInjectDeps.some(deps => deps.includes('tools')))

const allOffInjectDeps: string[][] = []
const allOffMock = {
  logger: mockCtx.logger,
  skills: mockCtx.skills,
  plugin: mockCtx.plugin,
  inject: (deps: string[], callback: (scope: unknown) => void) => {
    allOffInjectDeps.push(deps)
    callback({ sessions: { list: () => [] }, sandboxPolicy: { registerWritableRoot: () => () => {} }, on: () => () => {} })
    return {}
  },
}
apply(allOffMock as never, {
  sandboxRoots: false,
  projectsDir: false,
  mcp: false,
  guardrails: { killStudio: 'off', publish: 'off', cloudWrites: 'off' },
})
check('every guardrail off subscribes to nothing', allOffInjectDeps.length === 0, JSON.stringify(allOffInjectDeps))

console.log('harness resolution (optional)')
if (process.env.DSH_RBX_TEST_HARNESS_ENTRY !== undefined) {
  process.env.DSH_RBX_HARNESS_ENTRY = process.env.DSH_RBX_TEST_HARNESS_ENTRY
  delete process.env.DSH_RBX_MCP_CLIENT
  try {
    const mod = await loadMcpClient()
    check('resolves the harness MCP client from the entry point', typeof mod?.apply === 'function')
  } catch (error: unknown) {
    check('resolves the harness MCP client from the entry point', false, String(error))
  }
} else {
  console.log('  skip set DSH_RBX_TEST_HARNESS_ENTRY to a dsh bin.js to exercise this')
}

console.log('vmg/vinegar (optional)')
if (existsSync(launcher)) {
  try {
    const detect = execFileSync(launcher, ['--detect'], { encoding: 'utf8' })
    check('launcher --detect finds a Vinegar install', detect.includes('StudioMCP.exe') && detect.includes('wine'))
    console.log(detect.trimEnd().split('\n').map(line => `       ${line}`).join('\n'))
  } catch {
    console.log('  skip no Vinegar install on this machine')
  }
}

if (failures > 0) {
  console.error(`\n${String(failures)} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
