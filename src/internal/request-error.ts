import { AzureRequestError } from '../azure-request-error'
import { readErrorBody } from './json'

/** Builds an AzureRequestError from a JSON error body; `fields` picks the service's code and message. */
export async function jsonRequestError(
  operation: string,
  response: Response,
  fields: (body: unknown) => { code: unknown; message: unknown },
): Promise<AzureRequestError> {
  const { code, message } = fields(await readErrorBody(response))
  const errorCode = typeof code === 'string' ? code : undefined
  const detail = typeof message === 'string' ? message : response.statusText
  return new AzureRequestError(
    `${operation} failed: ${response.status} ${detail}${errorCode === undefined ? '' : ` (${errorCode})`}`,
    response.status,
    errorCode,
  )
}
