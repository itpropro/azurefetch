import type { DefaultAzureCredentialOptions } from '../default-credential'
import { getEnv, getRawEnv } from './runtime'

export type ConfiguredCredential = { tenantId: string; clientId: string } & (
  | { kind: 'secret'; clientSecret: string }
  | { kind: 'certificate'; certificatePath: string }
  | { kind: 'password'; username: string; password: string }
  | { kind: 'workload'; tokenFile: string }
)

export type CredentialSource =
  | ConfiguredCredential
  | { kind: 'fallback'; tenantId?: string; clientId?: string }

/** Choose once per call so the token cache and the acquisition use the same tenant. */
export function credentialSource(options: DefaultAzureCredentialOptions): CredentialSource {
  const tenantId = getEnv('AZURE_TENANT_ID')
  const clientId = getEnv('AZURE_CLIENT_ID')
  if (tenantId !== undefined && clientId !== undefined) {
    const clientSecret = getEnv('AZURE_CLIENT_SECRET')
    if (clientSecret !== undefined) {
      return { kind: 'secret', tenantId, clientId, clientSecret }
    }

    const certificatePath = getEnv('AZURE_CLIENT_CERTIFICATE_PATH')
    if (certificatePath !== undefined) {
      return { kind: 'certificate', tenantId, clientId, certificatePath }
    }

    const username = getEnv('AZURE_USERNAME')
    const password = getRawEnv('AZURE_PASSWORD')
    if (username !== undefined && password !== undefined) {
      return { kind: 'password', tenantId, clientId, username, password }
    }
  }

  // The AKS webhook sets AZURE_CLIENT_ID too. Try workload identity before managed identity.
  const workloadTenant = options.tenantId ?? tenantId
  const identityClient = options.managedIdentityClientId ?? clientId
  const tokenFile = getEnv('AZURE_FEDERATED_TOKEN_FILE')
  if (workloadTenant !== undefined && identityClient !== undefined && tokenFile !== undefined) {
    return { kind: 'workload', tenantId: workloadTenant, clientId: identityClient, tokenFile }
  }

  return { kind: 'fallback', tenantId: options.tenantId, clientId: identityClient }
}
