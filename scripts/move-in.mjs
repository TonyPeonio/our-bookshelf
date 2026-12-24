// Gives the shelf a home on this Windows computer: `npm run move-in`. Run it again after changing the code.
// `npm run move-out` closes it again. Neither ever touches the books.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PORT = 5280
const TASK = 'Our Bookshelf'
const TAILSCALE = 'C:\\Program Files\\Tailscale\\tailscale.exe'
const root = path.join(import.meta.dirname, '..')
const home = path.join(os.homedir(), 'Our Bookshelf')
const program = path.join(home, 'home.ts')

const quote = (s) => `'${s.replaceAll("'", "''")}'`
const powershell = (script) =>
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ${script}`], { encoding: 'utf8' }).trim()
const tailscale = (...args) => execFileSync(TAILSCALE, args, { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })

/** What this computer already shares at its own address, if anything. */
const shared = () => {
  const { Web = {} } = JSON.parse(tailscale('serve', 'status', '--json') || '{}')
  return Object.entries(Web).map(([where, { Handlers = {} }]) => ({ where, to: Handlers['/']?.Proxy ?? null }))
}

/** Stops only the shelf: the task, and the program if it is still running from the shelf's own folder. */
const stop = () =>
  powershell(`
    Get-ScheduledTask -TaskName ${quote(TASK)} -ErrorAction SilentlyContinue | Stop-ScheduledTask
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains(${quote(program)}) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`)

if (process.argv.includes('--out')) {
  stop()
  powershell(`Get-ScheduledTask -TaskName ${quote(TASK)} -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false`)
  if (shared().some((s) => s.to?.endsWith(`:${PORT}`))) tailscale('serve', '--https=443', 'off')
  console.log(`The shelf is closed. The books are still in ${path.join(home, 'books')}`)
  process.exit()
}

if (!fs.existsSync(path.join(root, 'dist/index.html'))) throw new Error('Build the site first: npm run build')
stop()

fs.mkdirSync(path.join(home, 'books'), { recursive: true })
fs.copyFileSync(path.join(root, 'server/home.ts'), program)
fs.cpSync(path.join(root, 'dist'), path.join(home, 'site'), { recursive: true })
// Pages that are still open may want last week's files. Older ones can go.
const assets = path.join(home, 'site/assets')
const now = new Set(fs.readdirSync(path.join(root, 'dist/assets')))
for (const f of fs.readdirSync(assets)) if (!now.has(f) && Date.now() - fs.statSync(path.join(assets, f)).mtimeMs > 30 * 86400000) fs.rmSync(path.join(assets, f))

// Starts when you sign in to Windows, without a window, and again if it ever stops by itself.
powershell(`
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument ${quote(`--headless "${process.execPath}" "${program}"`)} -WorkingDirectory ${quote(home)}
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName ${quote(TASK)} -Description 'Keeps the bookshelf open for your own devices.' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName ${quote(TASK)}`)

let ready = false
for (let i = 0; i < 40 && !ready; i++) {
  await new Promise((r) => setTimeout(r, 250))
  ready = await fetch(`http://localhost:${PORT}/api/door`).then((r) => r.ok, () => false)
}
if (!ready) throw new Error(`The shelf didn’t start. Look in ${path.join(home, 'log.txt')}`)
console.log(`Open on this computer: http://localhost:${PORT}`)

if (!fs.existsSync(TAILSCALE)) console.log('Tailscale isn’t installed, so other devices can’t reach it.')
else {
  const taken = shared().find((s) => /:443$/.test(s.where) && s.to && !s.to.endsWith(`:${PORT}`))
  if (taken) throw new Error(`Tailscale already shares something else at ${taken.where}, so I left it alone.`)
  if (!shared().some((s) => s.to?.endsWith(`:${PORT}`))) tailscale('serve', '--bg', String(PORT))
  const { address, everywhere } = await fetch(`http://localhost:${PORT}/api/door`).then((r) => r.json())
  console.log(`Open on your other devices: ${address}${everywhere ? '  (and from anywhere, with the invite)' : '  (only inside your own Tailscale network)'}`)
}
console.log(`The books are kept in ${path.join(home, 'books')}`)
