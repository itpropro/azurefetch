import { storageRequestError } from './storage-request'
import type { StorageTransport } from './storage-request'
import {
  appendUrlPath,
  extendUrlPath,
  normalizeStorageUrl,
  rejectStorageUrlDotSegments,
} from './storage-url'
import { parseEntity } from './table-entity'
import type { TableEntityResult } from './table-entity'
import { encodeResourceSegment } from './url'

const int64Suffix = /^[Ll]\b/u

export interface TableCreateIfNotExistsResponse {
  succeeded: boolean
  errorCode?: string
}

export interface TableDeleteResponse {
  succeeded: boolean
  errorCode?: string
}

/** A table URL includes the account path on the emulator and may carry a SAS query. */
export function parseTableUrl(rawUrl: string): {
  url: string
  tableName: string
  serviceUrl: string
} {
  rejectStorageUrlDotSegments(rawUrl)
  const url = normalizeStorageUrl(rawUrl)
  const serviceUrl = new URL(url)
  const segments = serviceUrl.pathname.split('/')
  const tableName = decodeURIComponent(segments.pop() ?? '')
  encodeResourceSegment(tableName, 'Table name')
  serviceUrl.pathname = segments.join('/')
  return { url, tableName, serviceUrl: serviceUrl.toString() }
}

/** Escapes a key for an OData path literal such as `Tables('name')`. */
function escapeODataKey(key: string): string {
  return encodeURIComponent(key.replaceAll("'", "''"))
}

export function entityUrl(tableUrl: string, partitionKey: string, rowKey: string): string {
  return extendUrlPath(
    tableUrl,
    `(PartitionKey='${escapeODataKey(partitionKey)}',RowKey='${escapeODataKey(rowKey)}')`,
  )
}

export async function readEntity(
  transport: StorageTransport,
  tableUrl: string,
  partitionKey: string,
  rowKey: string,
): Promise<TableEntityResult | undefined> {
  const url = entityUrl(tableUrl, partitionKey, rowKey)
  const response = await transport.send('Get entity', 'GET', url, { allowStatus: 404 })
  return response.status === 404 ? undefined : parseEntity(await response.json())
}

/**
 * Builds an OData filter such as odata`RowKey eq ${rowKey}`. Strings become quoted literals with
 * doubled apostrophes and Dates become `datetime'…'` literals. A string interpolated inside
 * a quoted template literal is escaped without adding a second pair of quotes.
 */
export function odata(strings: TemplateStringsArray, ...values: unknown[]): string {
  let filter = ''
  let quoted = false
  for (const [index, text] of strings.entries()) {
    filter += text
    if (text.split("'").length % 2 === 0) {
      quoted = !quoted
    }
    if (index < values.length) {
      const explicitInt64Suffix = int64Suffix.test(strings[index + 1] ?? '')
      filter += odataLiteral(values[index], quoted, explicitInt64Suffix)
    }
  }
  return filter
}

function odataLiteral(value: unknown, quoted: boolean, explicitInt64Suffix: boolean): string {
  if (value instanceof Date) {
    const iso = Date.prototype.toISOString.call(value)
    return quoted ? iso : `datetime'${iso}'`
  }

  if (typeof value === 'string') {
    const escaped = value.replaceAll("'", "''")
    return quoted ? escaped : `'${escaped}'`
  }
  if (typeof value === 'bigint') {
    return quoted || explicitInt64Suffix ? String(value) : `${String(value)}L`
  }

  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
    return String(value)
  }

  throw new TypeError('Unsupported OData literal value')
}

export async function createTable(
  transport: StorageTransport,
  serviceUrl: string,
  tableName: string,
): Promise<TableCreateIfNotExistsResponse> {
  const response = await transport.send(
    'Create table',
    'POST',
    appendUrlPath(serviceUrl, 'Tables'),
    {
      allowStatus: 409,
      headers: { 'Content-Type': 'application/json', Prefer: 'return-no-content' },
      body: JSON.stringify({ TableName: tableName }),
    },
  )
  // Other conflicts, such as TableBeingDeleted, are failures.
  if (response.status === 409) {
    if (response.headers.get('x-ms-error-code') !== 'TableAlreadyExists') {
      throw storageRequestError('Create table', response)
    }
    return { succeeded: false, errorCode: 'TableAlreadyExists' }
  }

  return { succeeded: true }
}

export async function deleteTable(
  transport: StorageTransport,
  serviceUrl: string,
  tableName: string,
): Promise<TableDeleteResponse> {
  const tableUrl = appendUrlPath(serviceUrl, `Tables('${escapeODataKey(tableName)}')`)
  const response = await transport.send('Delete table', 'DELETE', tableUrl, { allowStatus: 404 })
  if (response.status === 404) {
    return { succeeded: false, errorCode: 'TableNotFound' }
  }

  return { succeeded: true }
}
