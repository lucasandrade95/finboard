import type { Meta, StoryObj } from '@storybook/react-vite'
import { SummaryCards } from './SummaryCards'

const meta = {
  title: 'Painéis/SummaryCards',
  component: SummaryCards,
  args: { loading: false },
} satisfies Meta<typeof SummaryCards>

export default meta
type Story = StoryObj<typeof meta>

const summary = {
  incomeCents: 650000,
  expenseCents: 412350,
  balanceCents: 237650,
  previous: {
    month: '2026-09',
    incomeCents: 620000,
    expenseCents: 438000,
    balanceCents: 182000,
  },
  accounts: [
    { id: 1, name: 'Conta corrente', balanceCents: 312050 },
    { id: 2, name: 'Cartão', balanceCents: -74400 },
  ],
}

export const Loaded: Story = { name: 'Com dados', args: { summary } }

export const Loading: Story = { name: 'Carregando', args: { summary: undefined, loading: true } }

export const Empty: Story = {
  name: 'Vazio',
  args: { summary: { incomeCents: 0, expenseCents: 0, balanceCents: 0 } },
}

export const Failed: Story = { name: 'Erro', args: { summary: undefined, error: true } }

export const Offline: Story = {
  name: 'Sem conexão (resumo salvo)',
  args: { summary: { ...summary, offlineSavedAt: '2026-10-25T14:30:00Z' } },
}
