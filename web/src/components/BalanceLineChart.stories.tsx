import type { Meta, StoryObj } from '@storybook/react-vite'
import type { DailyBalance } from '../lib/api'
import { BalanceLineChart } from './BalanceLineChart'

const meta = {
  title: 'Painéis/BalanceLineChart',
  component: BalanceLineChart,
  args: { loading: false },
} satisfies Meta<typeof BalanceLineChart>

export default meta
type Story = StoryObj<typeof meta>

/** Série diária coerente: o saldo de cada dia é a soma dos movimentos até ele. */
function series(netByDay: number[]): DailyBalance {
  let balanceCents = 0
  const items = netByDay.map((netCents, index) => {
    balanceCents += netCents
    return {
      date: `2026-10-${String(index + 1).padStart(2, '0')}`,
      incomeCents: Math.max(netCents, 0),
      expenseCents: Math.max(-netCents, 0),
      netCents,
      balanceCents,
    }
  })
  return { month: '2026-10', items }
}

export const Loaded: Story = {
  name: 'Com dados',
  args: { data: series([120000, -18000, 0, -35000, 480000, -160000, -22000, -9000, 0, -41000]) },
}

export const Negative: Story = {
  name: 'Saldo negativo',
  args: { data: series([80000, -45000, -60000, 0, -38000]) },
}

export const Loading: Story = { name: 'Carregando', args: { data: undefined, loading: true } }

export const Empty: Story = { name: 'Vazio', args: { data: series([]) } }

export const Failed: Story = { name: 'Erro', args: { data: undefined, error: true } }
