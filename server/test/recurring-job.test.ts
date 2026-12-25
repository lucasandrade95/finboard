import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { RECURRING_CHECK_INTERVAL_MS, startRecurringJob } from '../src/jobs/recurring.js'

beforeEach(() => {
  // Só relógio e intervalo: o Fastify precisa dos outros temporizadores de verdade.
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('agendamento das recorrentes', () => {
  function startJob(generate: (month: string) => number) {
    const clock = { month: '2026-11' }
    const log = { info: vi.fn(), error: vi.fn() }
    const stop = startRecurringJob({ currentMonth: () => clock.month, generate, log })
    return { clock, log, stop }
  }

  it('gera na subida e uma vez a cada mês novo', () => {
    const generate = vi.fn<(month: string) => number>(() => 1)
    const { clock, stop } = startJob(generate)
    expect(generate.mock.calls).toEqual([['2026-11']])

    vi.advanceTimersByTime(5 * RECURRING_CHECK_INTERVAL_MS)
    expect(generate).toHaveBeenCalledTimes(1)

    clock.month = '2026-12'
    vi.advanceTimersByTime(5 * RECURRING_CHECK_INTERVAL_MS)
    clock.month = '2027-01'
    vi.advanceTimersByTime(5 * RECURRING_CHECK_INTERVAL_MS)
    expect(generate.mock.calls).toEqual([['2026-11'], ['2026-12'], ['2027-01']])
    stop()
  })

  it('não gera de novo se o relógio voltar para o mês anterior', () => {
    const generate = vi.fn<(month: string) => number>(() => 0)
    const { clock, stop } = startJob(generate)
    clock.month = '2026-10'
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)
    clock.month = '2026-11'
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)
    expect(generate).toHaveBeenCalledTimes(1)
    stop()
  })

  it('registra a falha na virada e tenta de novo na verificação seguinte', () => {
    const generate = vi.fn<(month: string) => number>(() => 0)
    const { clock, log, stop } = startJob(generate)
    clock.month = '2026-12'
    generate.mockImplementationOnce(() => {
      throw new Error('database is locked')
    })
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)
    expect(log.error).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(3 * RECURRING_CHECK_INTERVAL_MS)
    expect(generate.mock.calls).toEqual([['2026-11'], ['2026-12'], ['2026-12']])
    expect(log.error).toHaveBeenCalledTimes(1)
    stop()
  })

  it('falha na subida interrompe o boot', () => {
    expect(() =>
      startJob(() => {
        throw new Error('banco quebrado')
      }),
    ).toThrow('banco quebrado')
  })
})

describe('virada de mês com a API no ar', () => {
  let app: FastifyInstance

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 23, 30))
    app = await buildApp({ dbPath: ':memory:' })
  })

  afterEach(async () => {
    await app.close()
  })

  async function register(email: string): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email, password: 'senha-forte-123' },
    })
    return `Bearer ${response.json().token}`
  }

  /** O token de acesso vence em 15 min: depois de avançar o relógio é preciso entrar de novo. */
  async function login(email: string): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'senha-forte-123' },
    })
    return `Bearer ${response.json().token}`
  }

  async function createRent(authorization: string, amountCents: number): Promise<void> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      headers: { authorization },
      payload: {
        type: 'expense',
        description: 'Aluguel',
        amountCents,
        category: 'moradia',
        occurredOn: '2026-11-05',
        recurring: true,
      },
    })
    expect(response.statusCode).toBe(201)
  }

  async function december(authorization: string) {
    const response = await app.inject({
      method: 'GET',
      url: '/api/transactions?month=2026-12',
      headers: { authorization },
    })
    expect(response.statusCode).toBe(200)
    return response.json().items as Array<{ id: number; occurredOn: string; amountCents: number }>
  }

  it('lança a recorrente do mês novo em cada conta, sem reiniciar', async () => {
    const lucas = await register('lucas@example.com')
    const maria = await register('maria@example.com')
    await createRent(lucas, 150_000)
    await createRent(maria, 90_000)
    expect(await december(lucas)).toEqual([])

    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)

    expect(await december(await login('lucas@example.com'))).toMatchObject([
      { occurredOn: '2026-12-05', amountCents: 150_000 },
    ])
    expect(await december(await login('maria@example.com'))).toMatchObject([
      { occurredOn: '2026-12-05', amountCents: 90_000 },
    ])
  })

  it('não recria no mesmo mês a cópia que a pessoa excluiu', async () => {
    await createRent(await register('lucas@example.com'), 150_000)
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)

    const authorization = await login('lucas@example.com')
    const [copy] = await december(authorization)
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/transactions/${copy?.id}`,
      headers: { authorization },
    })
    expect(removed.statusCode).toBe(204)

    vi.advanceTimersByTime(3 * RECURRING_CHECK_INTERVAL_MS)
    expect(await december(await login('lucas@example.com'))).toEqual([])
  })

  it('fechar a API para o agendamento', async () => {
    const before = vi.getTimerCount()
    expect(before).toBeGreaterThan(0)
    await app.close()
    expect(vi.getTimerCount()).toBeLessThan(before)
  })
})
