import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { RECURRING_CHECK_INTERVAL_MS, startRecurringJob } from '../src/jobs/recurring.js'
import type { MailMessage } from '../src/mail/mailer.js'
import type { RecurringBatch } from '../src/modules/transactions/repository.js'

beforeEach(() => {
  // Só relógio e intervalo: o Fastify precisa dos outros temporizadores de verdade.
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('agendamento das recorrentes', () => {
  function startJob(
    generate: (month: string) => RecurringBatch[],
    onGenerated: (batch: RecurringBatch) => void = () => {},
  ) {
    const clock = { month: '2026-11' }
    const log = { info: vi.fn(), error: vi.fn() }
    const stop = startRecurringJob({ currentMonth: () => clock.month, generate, onGenerated, log })
    return { clock, log, stop }
  }

  it('gera na subida e uma vez a cada mês novo', () => {
    const generate = vi.fn<(month: string) => RecurringBatch[]>(() => [{ userId: 1, created: [] }])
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
    const generate = vi.fn<(month: string) => RecurringBatch[]>(() => [])
    const { clock, stop } = startJob(generate)
    clock.month = '2026-10'
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)
    clock.month = '2026-11'
    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)
    expect(generate).toHaveBeenCalledTimes(1)
    stop()
  })

  it('registra a falha na virada e tenta de novo na verificação seguinte', () => {
    const generate = vi.fn<(month: string) => RecurringBatch[]>(() => [])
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

  it('falha no aviso de uma conta não impede o das outras nem refaz a geração', () => {
    const batches: RecurringBatch[] = [
      { userId: 1, created: [] },
      { userId: 2, created: [] },
    ]
    const generate = vi.fn<(month: string) => RecurringBatch[]>(() => batches)
    const notified: number[] = []
    const { clock, log, stop } = startJob(generate, ({ userId }) => {
      if (userId === 1) throw new Error('aviso falhou')
      notified.push(userId)
    })
    // Na subida a falha do aviso também não derruba o boot.
    expect(notified).toEqual([2])

    clock.month = '2026-12'
    vi.advanceTimersByTime(3 * RECURRING_CHECK_INTERVAL_MS)
    expect(notified).toEqual([2, 2])
    expect(generate.mock.calls).toEqual([['2026-11'], ['2026-12']])
    expect(log.error).toHaveBeenCalledTimes(2)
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
  let outbox: MailMessage[]

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 23, 30))
    outbox = []
    app = await buildApp({
      dbPath: ':memory:',
      mailer: {
        send(message) {
          outbox.push(message)
          return Promise.resolve()
        },
      },
    })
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

  async function createRent(
    authorization: string,
    amountCents: number,
    description = 'Aluguel',
  ): Promise<void> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      headers: { authorization },
      payload: {
        type: 'expense',
        description,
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

  async function setHousingBudget(authorization: string, amountCents: number): Promise<void> {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/budgets/moradia',
      headers: { authorization },
      payload: { amountCents },
    })
    expect(response.statusCode).toBe(200)
  }

  it('avisa por e-mail, uma vez, só a conta em que a recorrente gerada estoura o orçamento', async () => {
    const lucas = await register('lucas@example.com')
    const maria = await register('maria@example.com')
    await createRent(lucas, 150_000)
    await createRent(maria, 90_000)
    // Orçamentos criados depois do aluguel de novembro: nada foi avisado até aqui.
    await setHousingBudget(lucas, 120_000)
    await setHousingBudget(maria, 200_000)
    expect(outbox).toEqual([])

    vi.advanceTimersByTime(3 * RECURRING_CHECK_INTERVAL_MS)

    expect(outbox.map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: 'lucas@example.com', subject: 'Finboard: orçamento de moradia estourado' },
    ])
    expect(outbox[0]?.text).toContain('em dezembro de 2026')
    expect(outbox[0]?.text).toContain('Gasto até agora: R$ 1.500,00 de R$ 1.200,00 (125%).')
  })

  it('duas recorrentes da mesma categoria somam num aviso só', async () => {
    const lucas = await register('lucas@example.com')
    await createRent(lucas, 50_000)
    await createRent(lucas, 50_000, 'Condomínio')
    await setHousingBudget(lucas, 120_000)

    vi.advanceTimersByTime(RECURRING_CHECK_INTERVAL_MS)

    expect(outbox.map((message) => message.subject)).toEqual([
      'Finboard: orçamento de moradia em 80%',
    ])
    expect(outbox[0]?.text).toContain('Gasto até agora: R$ 1.000,00 de R$ 1.200,00 (83%).')
  })

  it('fechar a API para o agendamento', async () => {
    const before = vi.getTimerCount()
    expect(before).toBeGreaterThan(0)
    await app.close()
    expect(vi.getTimerCount()).toBeLessThan(before)
  })
})
