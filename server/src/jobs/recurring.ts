import type { FastifyBaseLogger } from 'fastify'
import type { RecurringBatch } from '../modules/transactions/repository.js'

/** De hora em hora basta: a cópia do mês novo aparece no máximo 1 h depois da virada. */
export const RECURRING_CHECK_INTERVAL_MS = 60 * 60 * 1000

export interface RecurringJobOptions {
  /** Mês vigente (YYYY-MM), consultado a cada verificação. */
  currentMonth: () => string
  /** Gera as recorrentes do mês para todas as contas, tudo ou nada; devolve o que criou por conta. */
  generate: (month: string) => RecurringBatch[]
  /** Chamado uma vez por conta que ganhou cópias, com a geração já gravada. */
  onGenerated: (batch: RecurringBatch) => void
  log: Pick<FastifyBaseLogger, 'info' | 'error'>
}

/**
 * Gera as recorrentes do mês na subida e de novo a cada virada de mês, enquanto o
 * processo viver: sem isso, um container que não reinicia nunca lançaria o aluguel
 * do mês seguinte. Devolve a função que para o agendamento.
 *
 * Só roda quando o mês avança, não a cada verificação: a geração recriaria uma cópia
 * que a pessoa excluiu de propósito no meio do mês.
 */
export function startRecurringJob({
  currentMonth,
  generate,
  onGenerated,
  log,
}: RecurringJobOptions) {
  const run = (month: string) => {
    const batches = generate(month)
    if (batches.length === 0) {
      return
    }
    const count = batches.reduce((total, { created }) => total + created.length, 0)
    log.info({ count, month }, 'transações recorrentes geradas para o mês')
    for (const batch of batches) {
      try {
        onGenerated(batch)
      } catch (error) {
        // As cópias já estão gravadas: falhar no aviso de uma conta não impede o das outras,
        // não derruba o boot nem refaz a geração.
        log.error({ err: error, month }, 'falha ao processar recorrentes geradas')
      }
    }
  }

  // Na subida o erro sobe: melhor falhar no boot do que servir com o banco quebrado.
  let lastMonth = currentMonth()
  run(lastMonth)

  const timer = setInterval(() => {
    const month = currentMonth()
    // YYYY-MM compara como texto; `<=` também ignora relógio ajustado para trás.
    if (month <= lastMonth) {
      return
    }
    try {
      run(month)
      lastMonth = month
    } catch (error) {
      // Com a API no ar, falhar aqui não derruba o processo: a próxima verificação tenta de novo.
      log.error({ err: error, month }, 'falha ao gerar transações recorrentes')
    }
  }, RECURRING_CHECK_INTERVAL_MS)
  // O agendamento sozinho não segura o processo vivo.
  timer.unref()

  return () => clearInterval(timer)
}
