import { AzureFetchError } from '../errors'

/** Silent acquisition cannot finish until the user signs in or answers a challenge. */
export class InteractionRequiredAuthError extends AzureFetchError {
  public override name = 'InteractionRequiredAuthError'
  public readonly errorCode: string
  public readonly claims?: string

  public constructor(errorCode = 'interaction_required', claims?: string) {
    super('Sign in interactively to continue.')
    this.errorCode = errorCode
    this.claims = claims
  }
}
