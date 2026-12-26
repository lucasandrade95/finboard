import type { FastifyInstance } from 'fastify'
import type { AccountsRepository } from '../accounts/repository.js'
import { ownerId, protectedRoute } from '../auth/authenticate.js'
import type { BudgetAlertNotifier, BudgetScope } from '../budgets/alerts.js'
import { installmentDocs } from '../../docs/schemas.js'
import { idParamSchema } from '../transactions/schemas.js'
import type { InstallmentRecord, InstallmentsRepository } from './repository.js'
import { createInstallmentSchema } from './schemas.js'

/**
 * Mês avaliado no orçamento ao registrar a compra: o da próxima parcela a vencer (a do
 * mês vigente conta). Um só, e não todos: 48 parcelas acima do limite seriam 48 e-mails
 * de uma vez. Compra que já terminou de ser paga não avisa nada.
 */
export function installmentAlertScope(
  { category, firstDueOn, lastDueOn }: InstallmentRecord,
  currentMonth: string,
): BudgetScope[] {
  const firstMonth = firstDueOn.slice(0, 7)
  // YYYY-MM compara como texto; há uma parcela em todo mês entre a primeira e a última.
  const month = firstMonth > currentMonth ? firstMonth : currentMonth
  return month <= lastDueOn.slice(0, 7) ? [{ category, month }] : []
}

export function registerInstallmentRoutes(
  app: FastifyInstance,
  repository: InstallmentsRepository,
  accounts: AccountsRepository,
  budgetAlerts: BudgetAlertNotifier,
  currentMonth: () => string,
): void {
  // Sem filtro de mês: um parcelamento atravessa vários meses e é listado inteiro.
  app.get(
    '/api/installments',
    { ...protectedRoute, schema: installmentDocs.list },
    async (request) => ({ items: repository.list(ownerId(request)) }),
  )

  app.post(
    '/api/installments',
    { ...protectedRoute, schema: installmentDocs.create },
    async (request, reply) => {
      const input = createInstallmentSchema.parse(request.body)
      const userId = ownerId(request)
      // Mesmo 400 de `accountId` da transação: não distingue inexistente de alheia.
      if (input.accountId !== null && !accounts.belongsTo(userId, input.accountId)) {
        return reply.code(400).send({
          error: 'validation_error',
          issues: [{ path: 'accountId', message: 'conta não encontrada' }],
        })
      }
      const created = repository.create(userId, input)
      budgetAlerts.check(userId, installmentAlertScope(created, currentMonth()), request.log)
      return reply.code(201).send(created)
    },
  )

  app.delete(
    '/api/installments/:id',
    { ...protectedRoute, schema: installmentDocs.remove },
    async (request, reply) => {
      const { id } = idParamSchema.parse(request.params)
      if (!repository.deleteById(ownerId(request), id)) {
        return reply.code(404).send({ error: 'not_found' })
      }
      return reply.code(204).send()
    },
  )
}
