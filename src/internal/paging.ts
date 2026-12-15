export interface PageSettings {
  continuationToken?: string
}

export interface ListOptions extends PageSettings {
  maxPageSize?: number
}

/** Iterates items directly or page by page with `byPage`. */
export interface PagedAsyncIterableIterator<T, TPage> extends AsyncIterable<T> {
  byPage: (settings?: PageSettings) => AsyncIterable<TPage>
}

/**
 * Queue overlapping reads on one cursor. A failed page leaves the cursor available to retry.
 * An async generator would close permanently on rejection or early exit.
 */
export function paginate<T extends PageSettings>(
  fetchPage: (continuationToken: string | undefined) => Promise<T>,
  continuationToken?: string,
): AsyncIterableIterator<T> {
  let next = continuationToken
  let done = false
  let pending: Promise<IteratorResult<T>> | undefined

  async function read(
    previous: Promise<IteratorResult<T>> | undefined,
  ): Promise<IteratorResult<T>> {
    if (previous !== undefined) {
      // Only the caller who requested the failed page receives its error.
      await previous.catch(() => null)
    }
    if (done) {
      return { done: true, value: undefined }
    }

    const page = await fetchPage(next)
    next = page.continuationToken
    done = next === undefined
    return { done: false, value: page }
  }

  return {
    [Symbol.asyncIterator]() {
      return this
    },
    async next() {
      const result = read(pending)
      pending = result
      try {
        return await result
      } finally {
        if (pending === result) {
          pending = undefined
        }
      }
    },
  }
}

/** Adds item iteration on top of a page iterator. */
export function pagedItems<T, TPage extends { value: T[] }>(
  byPage: (settings?: PageSettings) => AsyncIterable<TPage>,
): PagedAsyncIterableIterator<T, TPage> {
  return {
    byPage,
    async *[Symbol.asyncIterator]() {
      for await (const page of byPage()) {
        yield* page.value
      }
    },
  }
}
