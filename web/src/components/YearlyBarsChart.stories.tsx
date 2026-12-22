import type { Meta, StoryObj } from '@storybook/react-vite'
import type { YearlySummary } from '../lib/api'
import { YearlyBarsChart } from './YearlyBarsChart'

const meta = {
  title: 'Painéis/YearlyBarsChart',
  component: YearlyBarsChart,
  args: { year: '2026', loading: false },
} satisfies Meta<typeof YearlyBarsChart>

export default meta
type Story = StoryObj<typeof meta>

/** Sempre 12 meses, como a API devolve; mês sem par informado fica zerado. */
function yearly(totals: Array<[incomeCents: number, expenseCents: number]>): YearlySummary {
  const items = Array.from({ length: 12 }, (_, index) => {
    const [incomeCents, expenseCents] = totals[index] ?? [0, 0]
    return {
      month: `2026-${String(index + 1).padStart(2, '0')}`,
      incomeCents,
      expenseCents,
      netCents: incomeCents - expenseCents,
    }
  })
  const incomeCents = items.reduce((sum, item) => sum + item.incomeCents, 0)
  const expenseCents = items.reduce((sum, item) => sum + item.expenseCents, 0)
  return { year: '2026', items, incomeCents, expenseCents, netCents: incomeCents - expenseCents }
}

export const Loaded: Story = {
  name: 'Com dados',
  args: {
    data: yearly([
      [600000, 420000],
      [600000, 455000],
      [620000, 610000],
      [620000, 398000],
      [620000, 702000],
      [650000, 431000],
    ]),
  },
}

export const Loading: Story = { name: 'Carregando', args: { data: undefined, loading: true } }

export const Empty: Story = { name: 'Vazio', args: { data: yearly([]) } }

export const Failed: Story = { name: 'Erro', args: { data: undefined, error: true } }
