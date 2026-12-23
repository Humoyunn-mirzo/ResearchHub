/**
 * lib/api/client.ts — the shared axios pipeline:
 * bearer token injection, FormData handling, one 401 refresh + replay,
 * and backend error bodies -> core/domain DomainError subclasses.
 * A fake adapter replaces the network: every response is scripted in-test.
 */
import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { createApiClient } from '@/lib/api/client'
import { DomainError, NotFoundError, UnauthorizedError, ValidationError } from '@/core/domain'

type ApiClientConfig = Parameters<typeof createApiClient>[0]

type AdapterCall = {
  url: string
  method: string
  config: InternalAxiosRequestConfig
}

function ok<T>(data: T, config: InternalAxiosRequestConfig, status = 200): AxiosResponse<T> {
  return { data, status, statusText: 'OK', headers: {}, config }
}

function httpError(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown = {}
): AxiosError {
  const response: AxiosResponse = { data, status, statusText: 'ERROR', headers: {}, config }
  return new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_RESPONSE',
    config,
    undefined,
    response
  )
}

function adapterFrom(handler: (call: AdapterCall) => AxiosResponse | Promise<AxiosResponse>) {
  const calls: AdapterCall[] = []
  const adapter: AxiosAdapter = async (config) => {
    const call: AdapterCall = {
      url: config.url ?? '',
      method: (config.method ?? 'get').toLowerCase(),
      config,
    }
    calls.push(call)
    return handler(call)
  }
  return { adapter, calls }
}

function clientWith(adapter: AxiosAdapter, overrides: Partial<ApiClientConfig> = {}) {
  // createApiClient accepts injectable deps; swapping defaults.adapter is the
  // only way to observe what axios finally sends without touching the network.
  const client = createApiClient({ baseUrl: '/api', ...overrides })
  client.defaults.adapter = adapter
  return client
}

describe('createApiClient – request pipeline', () => {
  it('attaches the bearer token from getToken', async () => {
    const { adapter, calls } = adapterFrom((call) => ok({ data: [] }, call.config))
    const client = clientWith(adapter, { getToken: () => 'token-123' })

    await client.get('/projects')

    expect(calls).toHaveLength(1)
    expect(calls[0]?.config.headers.get('Authorization')).toBe('Bearer token-123')
  })

  it('does not attach an Authorization header when there is no token', async () => {
    const { adapter, calls } = adapterFrom((call) => ok({ data: [] }, call.config))
    const client = clientWith(adapter, { getToken: () => null })

    await client.get('/projects')

    expect(calls[0]?.config.headers.get('Authorization')).toBeUndefined()
  })

  it('never sends a JSON Content-Type with FormData uploads', async () => {
    const { adapter, calls } = adapterFrom((call) => ok({ data: {} }, call.config))
    const client = clientWith(adapter)
    const form = new FormData()
    form.append('file', new Blob(['cv']), 'cv.pdf')

    await client.post('/professors/1/cv', form)

    // The interceptor removes the JSON default so the browser can set the
    // multipart boundary. axios's dispatchRequest may re-add a placeholder
    // content type for POST/PUT/PATCH, so assert "not JSON" + raw FormData.
    expect(calls[0]?.config.headers.get('Content-Type')).not.toBe('application/json')
    expect(calls[0]?.config.data).toBe(form)
  })
})

describe('createApiClient – 401 handling', () => {
  it('refreshes once and replays the original request', async () => {
    let attempt = 0
    const { adapter, calls } = adapterFrom((call) => {
      attempt += 1
      if (attempt === 1) throw httpError(call.config, 401, { message: 'expired' })
      return ok({ data: [{ id: 'p1' }] }, call.config)
    })
    const refreshSession = vi.fn().mockResolvedValue(true)
    const client = clientWith(adapter, { refreshSession })

    const response = await client.get('/projects')

    expect(refreshSession).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(2)
    expect(calls[1]?.config).toMatchObject({ _authRetried: true })
    expect(response.data).toEqual({ data: [{ id: 'p1' }] })
  })

  it('does not try to refresh on the auth endpoints themselves', async () => {
    const { adapter, calls } = adapterFrom((call) => {
      throw httpError(call.config, 401, { message: 'bad credentials' })
    })
    const refreshSession = vi.fn().mockResolvedValue(true)
    const onUnauthorized = vi.fn()
    const client = clientWith(adapter, { refreshSession, onUnauthorized })

    await expect(client.post('/auth/login', { email: 'a@b.c' })).rejects.toBeInstanceOf(
      UnauthorizedError
    )

    expect(refreshSession).not.toHaveBeenCalled()
    expect(calls).toHaveLength(1)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('rejects with UnauthorizedError when the refresh fails', async () => {
    const { adapter, calls } = adapterFrom((call) => {
      throw httpError(call.config, 401, { message: 'expired' })
    })
    const refreshSession = vi.fn().mockResolvedValue(false)
    const onUnauthorized = vi.fn()
    const client = clientWith(adapter, { refreshSession, onUnauthorized })

    await expect(client.get('/projects')).rejects.toBeInstanceOf(UnauthorizedError)

    expect(refreshSession).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(1)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })
})

describe('createApiClient – error mapping', () => {
  const clientFor = (status: number, body: unknown) =>
    clientWith(
      adapterFrom((call) => {
        throw httpError(call.config, status, body)
      }).adapter
    )

  it('maps 403 to a Forbidden DomainError', async () => {
    const error = await clientFor(403, { message: 'nope', code: 'FORBIDDEN' })
      .get('/admin')
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(DomainError)
    expect(error).toMatchObject({ code: 'FORBIDDEN', statusCode: 403, message: 'nope' })
  })

  it('maps 404 to NotFoundError', async () => {
    await expect(clientFor(404, { message: 'missing' }).get('/projects/x')).rejects.toBeInstanceOf(
      NotFoundError
    )
  })

  it('maps 422 to ValidationError', async () => {
    const error = await clientFor(422, { message: 'invalid tags' })
      .post('/projects', {})
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ValidationError)
    expect(error).toMatchObject({ statusCode: 422, message: 'invalid tags' })
  })

  it('keeps the backend error code on other statuses', async () => {
    const error = await clientFor(500, { message: 'boom', code: 'PROJECT_STATE' })
      .get('/projects')
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(DomainError)
    expect(error).toMatchObject({ code: 'PROJECT_STATE', statusCode: 500, message: 'boom' })
  })

  it('falls back to UNKNOWN when the backend omits a code', async () => {
    const error = await clientFor(500, { message: 'boom' })
      .get('/projects')
      .catch((e: unknown) => e)

    expect(error).toMatchObject({ code: 'UNKNOWN', statusCode: 500 })
  })

  it('maps transport failures to NETWORK_ERROR', async () => {
    const client = clientWith((config) => {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config, {})
    })

    const error = await client.get('/projects').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(DomainError)
    expect(error).toMatchObject({ code: 'NETWORK_ERROR', statusCode: 0 })
  })
})
