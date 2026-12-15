import { tokenRequestClaims } from './internal/claims'
import { createClientAssertion, loadClientCertificate } from './internal/client-certificate'
import { credentialSource } from './internal/credential-source'
import type { ConfiguredCredential, CredentialSource } from './internal/credential-source'
import {
  jwtBearerAssertionType,
  normalizeCommandToken,
  normalizeToken,
  postTokenForm,
  tokenEndpoint,
} from './internal/oauth'
import { resolveRequiredScopes } from './internal/request-core'
import type { RetryOptions } from './internal/request-core'
import {
  executeCommand,
  getEnv,
  getRawEnv,
  hasCommandExecution,
  isCommandUnavailable,
  isWindows,
  readTextFile,
} from './internal/runtime'
import {
  claimsLoginInstructions,
  requireDeveloperInputs,
  environmentAllowedTenants,
  requireTenantId,
  resolveTenant,
  selectTenant,
} from './internal/token-options'
import { getManagedIdentityToken } from './managed-identity'
import { getServicePrincipalToken } from './service-principal'
import { TokenUnavailableError } from './token-unavailable-error'
import type { AccessToken } from './types'

export interface DefaultAzureCredentialOptions {
  authorityHost?: string
  /** Tenant for workload identity, Azure CLI and Azure PowerShell. */
  tenantId?: string
  /**
   * Tenants besides the configured one that `getToken` may request; `*` allows any tenant.
   * The environment service principal falls back to AZURE_ADDITIONALLY_ALLOWED_TENANTS.
   */
  additionallyAllowedTenants?: string[]
  managedIdentityClientId?: string
  /** Retries of token requests; managed identity on IMDS has its own defaults. */
  retryOptions?: RetryOptions
  fetch?: typeof globalThis.fetch
}

export interface DefaultAzureCredentialTokenOptions extends DefaultAzureCredentialOptions {
  scope: string | string[]
}

export interface DeveloperAzureCredentialOptions {
  scope: string | string[]
  abortSignal?: AbortSignal
}

/** Per-call options of one chain run; the credential has validated the tenant. */
export interface ChainRequest {
  tenantId?: string
  claims?: string
  enableCae?: boolean
  signal?: AbortSignal
}

const enabledFlag = /^(?:true|1)$/iu

export async function getDefaultAzureCredentialToken(
  options: DefaultAzureCredentialTokenOptions,
): Promise<AccessToken> {
  return await acquireDefaultAzureCredentialToken(options, {})
}

export async function acquireDefaultAzureCredentialToken(
  options: DefaultAzureCredentialTokenOptions,
  request: ChainRequest,
  source: CredentialSource = credentialSource(options),
): Promise<AccessToken> {
  const scopes = resolveRequiredScopes(options.scope)
  if (options.tenantId !== undefined) {
    requireTenantId(options.tenantId)
  }

  if (source.kind !== 'fallback') {
    return await getConfiguredToken(source, scopes, options, request)
  }

  const { signal } = request
  const [scope] = scopes
  if (
    scopes.length === 1 &&
    scope?.endsWith('/.default') === true &&
    (options.tenantId === undefined ||
      selectTenant(options.tenantId, request.tenantId) === options.tenantId) &&
    request.claims === undefined
  ) {
    const managedIdentityToken = await unlessUnavailable(
      async () =>
        await getManagedIdentityToken({
          scope,
          clientId: source.clientId,
          abortSignal: signal,
          retryOptions: options.retryOptions,
          fetch: options.fetch,
        }),
      signal,
    )
    if (managedIdentityToken !== undefined) {
      return managedIdentityToken
    }
  }

  if (request.claims !== undefined) {
    throw new TokenUnavailableError(
      `Could not find available credentials. ${claimsLoginInstructions(request.claims, scopes, request.tenantId)}`,
    )
  }
  const developerToken = await unlessUnavailable(
    async () =>
      await getDeveloperToken(
        scopes,
        signal,
        resolveTenant(options.tenantId, request.tenantId, options.additionallyAllowedTenants),
      ),
    signal,
  )
  if (developerToken !== undefined) {
    return developerToken
  }

  throw new TokenUnavailableError(
    'Could not find available credentials: environment service principal, managed identity, Azure CLI and Azure PowerShell are unavailable',
  )
}

export async function getDeveloperAzureCredentialToken(
  options: DeveloperAzureCredentialOptions,
): Promise<AccessToken> {
  options.abortSignal?.throwIfAborted()
  return await getDeveloperToken(resolveRequiredScopes(options.scope), options.abortSignal)
}

async function getDeveloperToken(
  scopes: string[],
  signal?: AbortSignal,
  tenantId?: string,
): Promise<AccessToken> {
  if (!hasCommandExecution()) {
    throw new TokenUnavailableError('Command execution is unavailable')
  }
  requireDeveloperInputs(scopes, tenantId)

  const cliToken = await unlessUnavailable(
    async () => await getAzureCliToken(scopes, signal, tenantId),
    signal,
  )
  if (cliToken !== undefined) {
    return cliToken
  }

  const powerShellToken = await unlessUnavailable(
    async () => await getAzurePowerShellToken(scopes, signal, tenantId),
    signal,
  )
  if (powerShellToken !== undefined) {
    return powerShellToken
  }

  throw new TokenUnavailableError(
    'Could not find available developer credentials: Azure CLI and Azure PowerShell are unavailable',
  )
}

/** A configured source ends the chain, including when it refuses the requested tenant. */
async function getConfiguredToken(
  source: ConfiguredCredential,
  scopes: string[],
  options: DefaultAzureCredentialOptions,
  request: ChainRequest,
): Promise<AccessToken> {
  const { clientId } = source
  const allowed =
    options.additionallyAllowedTenants ??
    (source.kind === 'workload' ? undefined : environmentAllowedTenants())
  const tenantId = resolveTenant(source.tenantId, request.tenantId, allowed) ?? source.tenantId
  if (source.kind === 'secret') {
    return await getServicePrincipalToken({
      tenantId,
      clientId,
      clientSecret: source.clientSecret,
      scope: scopes,
      authorityHost: options.authorityHost,
      abortSignal: request.signal,
      claims: request.claims,
      enableCae: request.enableCae,
      retryOptions: options.retryOptions,
      fetch: options.fetch,
    })
  }

  const url = tokenEndpoint(tenantId, options.authorityHost)
  const form: Record<string, string> =
    source.kind === 'password'
      ? {
          client_id: clientId,
          grant_type: 'password',
          username: source.username,
          password: source.password,
        }
      : {
          client_id: clientId,
          grant_type: 'client_credentials',
          client_assertion_type: jwtBearerAssertionType,
          client_assertion: await clientAssertion(source, url),
        }
  const claims = tokenRequestClaims(
    request.claims,
    request.enableCae === true ? ['cp1'] : undefined,
  )
  return normalizeToken(await postTokenForm(url, form, scopes, options, request.signal, claims))
}

async function clientAssertion(
  source: Extract<ConfiguredCredential, { kind: 'workload' | 'certificate' }>,
  audience: string,
): Promise<string> {
  if (source.kind === 'workload') {
    // Kubernetes rotates the projected token in place, so read it for every acquisition.
    const assertion = (await readTextFile(source.tokenFile)).trim()
    if (assertion.length === 0) {
      throw new TypeError('Workload identity token file is empty')
    }
    return assertion
  }

  const certificate = await loadClientCertificate(
    await readTextFile(source.certificatePath),
    getRawEnv('AZURE_CLIENT_CERTIFICATE_PASSWORD'),
  )
  return await createClientAssertion(certificate, {
    clientId: source.clientId,
    audience,
    sendCertificateChain: enabledFlag.test(getEnv('AZURE_CLIENT_SEND_CERTIFICATE_CHAIN') ?? ''),
  })
}

async function unlessUnavailable(
  acquire: () => Promise<AccessToken>,
  signal: AbortSignal | undefined,
): Promise<AccessToken | undefined> {
  try {
    return await acquire()
  } catch (error) {
    // A cancelled request must not move on to the next credential.
    signal?.throwIfAborted()
    if (error instanceof TokenUnavailableError) {
      return undefined
    }

    throw error
  }
}

async function getAzureCliToken(
  scopes: string[],
  signal?: AbortSignal,
  tenantId?: string,
): Promise<AccessToken> {
  let output: string
  try {
    output = await executeCommand(
      'az',
      [
        'account',
        'get-access-token',
        '--output',
        'json',
        '--scope',
        ...scopes,
        ...(tenantId === undefined ? [] : ['--tenant', tenantId]),
      ],
      { signal, shell: isWindows() },
    )
  } catch (error) {
    signal?.throwIfAborted()
    throw new TokenUnavailableError('Azure CLI is unavailable or not signed in', error)
  }

  return normalizeCommandToken(output)
}

async function getAzurePowerShellToken(
  scopes: string[],
  signal?: AbortSignal,
  tenantId?: string,
): Promise<AccessToken> {
  const [scope] = scopes
  if (scopes.length !== 1 || scope === undefined) {
    throw new TokenUnavailableError('Azure PowerShell requires exactly one scope')
  }

  const resource = scope.endsWith('/.default') ? scope.slice(0, -'/.default'.length) : scope
  const tenantArgument = tenantId === undefined ? '' : ` -TenantId '${tenantId}'`
  // Az.Accounts 5 returns a SecureString token; NetworkCredential unwraps it on PowerShell 5.1 and 7.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$token = Get-AzAccessToken -ResourceUrl '${resource.replaceAll("'", "''")}'${tenantArgument}`,
    "$value = if ($token.Token -is [securestring]) { [System.Net.NetworkCredential]::new('', $token.Token).Password } else { $token.Token }",
    '@{ accessToken = $value; expiresOn = $token.ExpiresOn.ToUnixTimeSeconds() } | ConvertTo-Json -Compress',
  ].join('; ')

  try {
    return normalizeCommandToken(await runPowerShell(['pwsh', 'powershell'], script, signal))
  } catch (error) {
    signal?.throwIfAborted()
    throw new TokenUnavailableError(
      isCommandUnavailable(error)
        ? 'Azure PowerShell is unavailable'
        : 'Azure PowerShell token request failed',
      error,
    )
  }
}

/** Encodes a script for `-EncodedCommand`, which takes Base64 of its UTF-16LE text. */
function encodePowerShellCommand(script: string): string {
  let bytes = ''
  for (const character of script) {
    const point = character.codePointAt(0) ?? 0
    const units =
      point > 0xff_ff
        ? [0xd8_00 + ((point - 0x1_00_00) >> 10), 0xdc_00 + ((point - 0x1_00_00) & 0x3_ff)]
        : [point]
    for (const unit of units) {
      bytes += String.fromCodePoint(unit & 0xff, unit >> 8)
    }
  }
  return btoa(bytes)
}

/** Runs the script with the first PowerShell executable that exists. */
async function runPowerShell(
  [command = 'pwsh', ...fallbacks]: string[],
  script: string,
  signal?: AbortSignal,
): Promise<string> {
  try {
    // On Windows a bare name without a shell is looked up in the working directory first,
    // so it goes through cmd.exe like `az`. Base64 needs no quoting there.
    return await executeCommand(
      command,
      [
        '-NoProfile',
        '-NoLogo',
        '-NonInteractive',
        '-EncodedCommand',
        encodePowerShellCommand(script),
      ],
      { signal, shell: isWindows() },
    )
  } catch (error) {
    if (fallbacks.length > 0 && isCommandUnavailable(error)) {
      return await runPowerShell(fallbacks, script, signal)
    }

    throw error
  }
}
