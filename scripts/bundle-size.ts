import { gzipSync } from 'node:zlib'

import { build } from 'bun'

// Each build imports the public package as a separate application would. A combined
// build would share chunks between examples and understate their individual costs.
const examples = [
  'AzureClient, getEntity',
  'TableClient',
  'KeyVaultSecretClient',
  'AppConfigurationClient',
  'ConfidentialClientApplication',
  'DefaultAzureCredential',
  'PublicClientApplication, AzureClient',
]
const entry = /bundle-size\.ts$/u

function bytes(files: { code: string }[]): number {
  return files.reduce((total, file) => total + gzipSync(file.code).length, 0)
}

async function measure(names: string): Promise<string> {
  const spa = names.includes('PublicClientApplication')
  const source = spa ? 'azurefetch/browser' : 'azurefetch'
  const { outputs, metafile } = await build({
    entrypoints: [import.meta.path],
    target: 'browser',
    splitting: true,
    minify: true,
    metafile: true,
    plugins: [
      {
        name: 'consumer',
        setup(builder) {
          builder.onLoad({ filter: entry }, () => ({
            contents: `export { ${names} } from '${source}'`,
            loader: 'js',
          }))
        },
      },
    ],
  })
  const initial = new Set(
    outputs.filter((file) => file.kind === 'entry-point').map((file) => file.path),
  )
  for (const path of initial) {
    const output = metafile?.outputs[path]
    if (output === undefined) {
      throw new Error(`Missing metadata for ${path}`)
    }
    for (const dependency of output.imports) {
      if (dependency.kind === 'import-statement') {
        initial.add(dependency.path)
      }
    }
  }

  const files = await Promise.all(
    outputs.map(async (file) => ({ path: file.path, code: await file.text() })),
  )
  for (const { code } of files) {
    if (
      spa &&
      (code.includes('AZURE_CLIENT_SECRET') ||
        code.includes('Get-AzAccessToken') ||
        code.includes('169.254.169.254') ||
        code.includes('client_credentials'))
    ) {
      throw new Error('Server credentials in the SPA entry')
    }
    if (!spa && (code.includes('code_verifier') || code.includes('sessionStorage'))) {
      throw new Error('Browser authentication in the root entry')
    }
  }
  const startup = files.filter((file) => initial.has(file.path))
  if (
    startup.length === 0 ||
    (names !== 'DefaultAzureCredential' &&
      startup.some((file) => file.code.includes('Get-AzAccessToken')))
  ) {
    throw new Error(`Unexpected default credential dependencies in ${names}`)
  }
  if (
    names.includes('getEntity') &&
    startup.some((file) => file.code.includes('submitTransaction'))
  ) {
    throw new Error('getEntity must not include Table transactions')
  }
  return `${names}: ${bytes(startup)} bytes initial, ${bytes(files)} bytes total`
}

console.log('Browser bundle sizes, minified and gzipped')
console.log((await Promise.all(examples.map(async (name) => await measure(name)))).join('\n'))
