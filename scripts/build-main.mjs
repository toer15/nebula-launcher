import fs from 'node:fs'
import path from 'node:path'
import * as esbuild from 'esbuild'

const dev = process.env.NODE_ENV !== 'production'

function loadEnvFile() {
  const envPath = path.resolve('.env')
  if (!fs.existsSync(envPath)) return

  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (!match) continue

    const [, key, raw] = match
    let value = raw.trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }

    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadEnvFile()

const rawClientId = process.env.NEBULA_MICROSOFT_CLIENT_ID?.trim() ?? ''
const clientIdValid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawClientId)

// Release builds must ship a working sign-in; local dev builds may omit it.
const requireClientId = process.env.NEBULA_REQUIRE_CLIENT_ID === '1' || process.env.NODE_ENV === 'production'

if (!clientIdValid) {
  if (requireClientId) {
    console.error(
      'NEBULA_MICROSOFT_CLIENT_ID is not set in .env.\n' +
        'Nebula needs a dedicated Microsoft Entra app registration.\n' +
        'See .env.example and the setup instructions.',
    )
    process.exit(1)
  }
  console.warn(
    'NEBULA_MICROSOFT_CLIENT_ID is not set: building without Java account sign-in.\n' +
      'Offline profiles still work. Set it in .env and rebuild to enable Microsoft sign-in.',
  )
}

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: dev ? 'inline' : false,
  logLevel: 'info',
  define: {
    __NEBULA_MICROSOFT_CLIENT_ID__: JSON.stringify(clientIdValid ? rawClientId : ''),
  },
}

await esbuild.build({
  ...common,
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.cjs',
})

await esbuild.build({
  ...common,
  entryPoints: ['electron/preload.ts'],
  outfile: 'dist-electron/preload.cjs',
})
