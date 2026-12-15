import { AzureRequestError } from './azure-request-error'
import { paginate } from './internal/paging'
import type { ListOptions } from './internal/paging'
import { encodeUtf8 } from './internal/storage-encoding'
import { StorageTransport, multipartBoundary, tableProtocol } from './internal/storage-request'
import type { StorageClientOptions, StorageCredential } from './internal/storage-request'
import { appendUrlPath, extendUrlPath } from './internal/storage-url'
import { parseEntityList, serializeEntity, serializeSelect } from './internal/table-entity'
import type { TableEntity, TableEntityResult } from './internal/table-entity'
import {
  createTable,
  deleteTable,
  entityUrl,
  parseTableUrl,
  readEntity,
} from './internal/table-requests'
import type { TableCreateIfNotExistsResponse, TableDeleteResponse } from './internal/table-requests'

/** Merge keeps properties absent from the written entity; Replace removes them. */
export type TableUpdateMode = 'Merge' | 'Replace'

export interface TableEtagOptions {
  /** Sent as `If-Match`, so a stale etag fails with 412. Defaults to `*`. */
  etag?: string
}

export interface TableEntityWriteResponse {
  /** The new etag; undefined when a browser's CORS rules don't expose the ETag header. */
  etag?: string
}

export interface TableEntityQueryOptions {
  /** OData filter expression, for example built with `odata`. */
  filter?: string
  /** Properties to return; a projection may omit the keys and timestamp. */
  select?: string[]
}

export type TableTransactionAction =
  | { action: 'create'; entity: TableEntity }
  | { action: 'update' | 'upsert'; entity: TableEntity; mode?: TableUpdateMode }
  | { action: 'delete'; partitionKey: string; rowKey: string }

export interface TableTransactionResponse {
  status: number
  subResponses: { status: number }[]
}

export interface TableEntityResponse {
  readonly value: TableEntityResult[]
  continuationToken?: string
}

// The Table service returns at most 1,000 entities per query request.
const maxTablePageSize = 1000
const subResponseStatusPattern = /HTTP\/1\.[01] (\d{3})/gu
const updateMethods = { Merge: 'PATCH', Replace: 'PUT' } as const

export class TableClient {
  public readonly url: string
  public readonly tableName: string
  private readonly serviceUrl: string
  private readonly transport: StorageTransport

  /** `url` addresses the table, for example `https://account.table.core.windows.net/mytable`. */
  public constructor(url: string, credential?: StorageCredential, options?: StorageClientOptions) {
    const table = parseTableUrl(url)
    this.url = table.url
    this.tableName = table.tableName
    this.serviceUrl = table.serviceUrl
    this.transport = new StorageTransport(credential, options, tableProtocol)
  }

  public async createIfNotExists(): Promise<TableCreateIfNotExistsResponse> {
    return await createTable(this.transport, this.serviceUrl, this.tableName)
  }

  public async deleteIfExists(): Promise<TableDeleteResponse> {
    return await deleteTable(this.transport, this.serviceUrl, this.tableName)
  }

  public async getEntity(
    partitionKey: string,
    rowKey: string,
  ): Promise<TableEntityResult | undefined> {
    return await readEntity(this.transport, this.url, partitionKey, rowKey)
  }

  /** Inserts the entity; an existing entity with the same keys fails with 409. */
  public async createEntity(entity: TableEntity): Promise<TableEntityWriteResponse> {
    const response = await this.transport.send('Create entity', 'POST', this.url, {
      headers: { 'Content-Type': 'application/json', Prefer: 'return-no-content' },
      body: serializeEntity(entity),
    })
    return writeResponse(response)
  }

  /** Updates an existing entity; a missing entity fails with 404. */
  public async updateEntity(
    entity: TableEntity,
    mode: TableUpdateMode,
    options: TableEtagOptions = {},
  ): Promise<TableEntityWriteResponse> {
    return await this.writeEntity('Update entity', entity, mode, options.etag ?? '*')
  }

  /** Inserts the entity or updates an existing one with the same keys, replacing it by default. */
  public async upsertEntity(
    entity: TableEntity,
    mode: TableUpdateMode = 'Replace',
  ): Promise<TableEntityWriteResponse> {
    return await this.writeEntity('Upsert entity', entity, mode)
  }

  public async deleteEntity(
    partitionKey: string,
    rowKey: string,
    options: TableEtagOptions = {},
  ): Promise<TableDeleteResponse> {
    const url = entityUrl(this.url, partitionKey, rowKey)
    const response = await this.transport.send('Delete entity', 'DELETE', url, {
      allowStatus: 404,
      headers: { 'If-Match': options.etag ?? '*' },
    })
    if (response.status === 404) {
      return { succeeded: false, errorCode: 'ResourceNotFound' }
    }

    return { succeeded: true }
  }

  public listEntities(query: TableEntityQueryOptions = {}): {
    byPage: (options?: ListOptions) => AsyncIterable<TableEntityResponse>
  } {
    const select = query.select === undefined ? undefined : serializeSelect(query.select)
    return {
      byPage: (options = {}) =>
        paginate(async (continuationToken) => {
          const top =
            options.maxPageSize === undefined
              ? undefined
              : String(Math.min(options.maxPageSize, maxTablePageSize))
          const cursor = new URLSearchParams(continuationToken)
          const response = await this.transport.send(
            'List entities',
            'GET',
            extendUrlPath(this.url, '()'),
            {
              query: {
                $filter: query.filter,
                $select: select,
                $top: top,
                NextPartitionKey: cursor.get('NextPartitionKey') ?? undefined,
                NextRowKey: cursor.get('NextRowKey') ?? undefined,
              },
            },
          )

          const next = new URLSearchParams()
          for (const name of ['NextPartitionKey', 'NextRowKey']) {
            const value = response.headers.get(`x-ms-continuation-${name}`)
            if (value !== null && value !== '') {
              next.set(name, value)
            }
          }

          const nextToken = next.size > 0 ? next.toString() : undefined
          const value = parseEntityList(await response.json())
          return { value, continuationToken: nextToken }
        }, options.continuationToken),
    }
  }

  /** Runs all actions atomically; they must target one partition and distinct entities. */
  public async submitTransaction(
    actions: TableTransactionAction[],
  ): Promise<TableTransactionResponse> {
    const batch = multipartBoundary('batch')
    const changeset = multipartBoundary('changeset')
    const tableUrl = new URL(this.url)
    tableUrl.search = ''
    const lines = [`--${batch}`, `Content-Type: multipart/mixed; boundary=${changeset}`, '']

    for (const [index, action] of actions.entries()) {
      const { method, url, body, ifMatch } = transactionRequest(action, tableUrl.toString())
      lines.push(
        `--${changeset}`,
        'Content-Type: application/http',
        'Content-Transfer-Encoding: binary',
        `Content-ID: ${index + 1}`,
        '',
        `${method} ${url} HTTP/1.1`,
        'Accept: application/json;odata=nometadata',
        ...(body === undefined
          ? []
          : [
              'Content-Type: application/json',
              'Prefer: return-no-content',
              `Content-Length: ${encodeUtf8(body).byteLength}`,
            ]),
        ...(ifMatch ? ['If-Match: *'] : []),
        '',
        body ?? '',
      )
    }
    lines.push(`--${changeset}--`, `--${batch}--`, '')

    const response = await this.transport.send(
      'Table transaction',
      'POST',
      appendUrlPath(this.serviceUrl, '$batch'),
      {
        headers: {
          Accept: 'application/json',
          'Content-Type': `multipart/mixed; boundary=${batch}`,
        },
        body: lines.join('\r\n'),
      },
    )

    const subResponses = Array.from(
      (await response.text()).matchAll(subResponseStatusPattern),
      ([, status]) => ({ status: Number(status) }),
    )
    const failed = subResponses.find(({ status }) => status < 200 || status >= 300)
    if (failed !== undefined) {
      throw new AzureRequestError(
        `Table transaction failed: sub-response returned ${failed.status}`,
        failed.status,
      )
    }

    if (subResponses.length !== actions.length) {
      throw new Error(
        `Table transaction response contained ${subResponses.length} sub-responses; expected ${actions.length}`,
      )
    }

    return { status: response.status, subResponses }
  }

  private async writeEntity(
    operation: string,
    entity: TableEntity,
    mode: TableUpdateMode,
    ifMatch?: string,
  ): Promise<TableEntityWriteResponse> {
    const response = await this.transport.send(
      operation,
      updateMethods[mode],
      entityUrl(this.url, entity.partitionKey, entity.rowKey),
      {
        headers: {
          'Content-Type': 'application/json',
          ...(ifMatch === undefined ? {} : { 'If-Match': ifMatch }),
        },
        body: serializeEntity(entity),
      },
    )
    return writeResponse(response)
  }
}

function writeResponse(response: Response): TableEntityWriteResponse {
  return { etag: response.headers.get('ETag') ?? undefined }
}

function transactionRequest(
  action: TableTransactionAction,
  tableUrl: string,
): { method: string; url: string; body?: string; ifMatch: boolean } {
  if (action.action === 'delete') {
    return {
      method: 'DELETE',
      url: entityUrl(tableUrl, action.partitionKey, action.rowKey),
      ifMatch: true,
    }
  }

  const { entity } = action
  const body = serializeEntity(entity)
  if (action.action === 'create') {
    return { method: 'POST', url: tableUrl, body, ifMatch: false }
  }

  return {
    method: updateMethods[action.mode ?? 'Replace'],
    url: entityUrl(tableUrl, entity.partitionKey, entity.rowKey),
    body,
    ifMatch: action.action === 'update',
  }
}
