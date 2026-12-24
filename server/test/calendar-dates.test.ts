import type { FastifyInstance, InjectOptions } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { calendarDateSchema } from '../src/modules/transactions/schemas.js'

let app: FastifyInstance
let auth: string

beforeEach(async () => {
  app = await buildApp({ dbPath: ':memory:', rateLimit: false })
  await app.ready()
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'lucas@example.com', password: 'senha-forte-123' },
  })
  auth = `Bearer ${response.json().token}`
})

afterEach(async () => {
  await app.close()
})

async function inject(options: InjectOptions) {
  return app.inject({ ...options, headers: { authorization: auth, ...options.headers } })
}

async function itemsOf(url: string): Promise<unknown[]> {
  const response = await inject({ method: 'GET', url })
  expect(response.statusCode).toBe(200)
  return response.json().items
}

describe('calendarDateSchema', () => {
  it.each(['2026-01-31', '2026-12-24', '2028-02-29', '2000-02-29'])('aceita %s', (date) => {
    expect(calendarDateSchema.parse(date)).toBe(date)
  })

  it.each(['2026-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00'])(
    'recusa %s, que tem o formato certo mas não existe',
    (date) => {
      const result = calendarDateSchema.safeParse(date)
      expect(result.error?.issues.map((issue) => issue.message)).toEqual(['data inexistente'])
    },
  )

  it.each(['24/12/2026', '2026-1-5', '', '2026-12-24T00:00:00Z'])(
    'fora do formato (%j) relata só o formato, sem repetir o erro',
    (date) => {
      const result = calendarDateSchema.safeParse(date)
      expect(result.error?.issues.map((issue) => issue.message)).toEqual([
        'data esperada no formato YYYY-MM-DD',
      ])
    },
  )
})

describe('data inexistente nas rotas de escrita', () => {
  const transaction = { type: 'expense', description: 'Mercado', amountCents: 1000 }

  it.each([
    {
      url: '/api/transactions',
      path: 'occurredOn',
      payload: { ...transaction, occurredOn: '2026-02-30' },
    },
    {
      url: '/api/installments',
      path: 'firstDueOn',
      payload: {
        description: 'Notebook',
        totalCents: 300000,
        installmentCount: 3,
        firstDueOn: '2026-13-05',
      },
    },
    {
      url: '/api/goals',
      path: 'deadline',
      payload: { name: 'Viagem', targetCents: 500000, deadline: '2026-06-31' },
    },
  ])('POST $url responde 400 em $path e não grava nada', async ({ url, path, payload }) => {
    const response = await inject({ method: 'POST', url, payload })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({
      error: 'validation_error',
      issues: [{ path, message: 'data inexistente' }],
    })
    expect(await itemsOf(url)).toEqual([])
  })

  it('POST /api/transfers responde 400 e não grava nenhuma das duas pernas', async () => {
    const accountIds: number[] = []
    for (const name of ['Corrente', 'Poupança']) {
      const created = await inject({ method: 'POST', url: '/api/accounts', payload: { name } })
      expect(created.statusCode).toBe(201)
      accountIds.push(created.json().id)
    }
    const response = await inject({
      method: 'POST',
      url: '/api/transfers',
      payload: {
        fromAccountId: accountIds[0],
        toAccountId: accountIds[1],
        amountCents: 5000,
        occurredOn: '2026-02-29',
      },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json().issues).toEqual([{ path: 'occurredOn', message: 'data inexistente' }])
    expect(await itemsOf('/api/transactions')).toEqual([])
  })

  it('PUT /api/transactions/:id recusa a data e mantém a original', async () => {
    const created = await inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { ...transaction, occurredOn: '2026-02-28' },
    })
    const response = await inject({
      method: 'PUT',
      url: `/api/transactions/${created.json().id}`,
      payload: { ...transaction, occurredOn: '2026-02-30' },
    })
    expect(response.statusCode).toBe(400)
    expect(await itemsOf('/api/transactions')).toMatchObject([{ occurredOn: '2026-02-28' }])
  })

  it('import CSV aponta linha e coluna da data inexistente e não importa nada', async () => {
    const response = await inject({
      method: 'POST',
      url: '/api/transactions/import',
      headers: { 'content-type': 'text/csv' },
      payload: [
        'data;tipo;descricao;categoria;valor;recorrente',
        '2026-04-30;despesa;Aluguel;casa;1500,00;não',
        '2026-04-31;despesa;Mercado;casa;200,00;não',
      ].join('\n'),
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({
      errors: [{ line: 3, column: 'data', message: 'data inexistente' }],
    })
    expect(await itemsOf('/api/transactions')).toEqual([])
  })
})
