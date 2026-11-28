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

    const [, key, rawValue] = match
    let value = rawValue.trim()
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

const microsoftClientId = process.env.NEBULA_MICROSOFT_CLIENT_ID?.trim()
if (!microsoftClientId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(microsoftClientId)) {
  console.error(
    'NEBULA_MICROSOFT_CLIENT_ID is required to build Nebula Launcher.\n' +
      'Create a dedicated Microsoft Entra app registration that allows personal Microsoft\n' +
      'accounts and public client (device-code) flows, then add its Application (client)\n' +
      'ID to .env as NEBULA_MICROSOFT_CLIENT_ID=<client-id>. See .env.example.',
  )
  process.exit(1)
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
    __NEBULA_MICROSOFT_CLIENT_ID__: JSON.stringify(microsoftClientId),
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
