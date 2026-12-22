import type { Meta, StoryObj } from '@storybook/react-vite'
import type { BalanceProjection } from '../lib/api'
import { ProjectionPanel } from './ProjectionPanel'

const meta = {
  title: 'Painéis/ProjectionPanel',
  component: ProjectionPanel,
  args: { loading: false },
} satisfies Meta<typeof ProjectionPanel>

export default meta
type Story = StoryObj<typeof meta>

const upcoming: BalanceProjection = {
  from: '2026-10-08',
  to: '2026-11-07',
  startingBalanceCents: 270000,
  endingBalanceCents: 530000,
  lowestBalanceCents: 30000,
  lowestBalanceOn: '2026-10-25',
  events: [
    {
      date: '2026-10-20',
      type: 'expense',
      description: 'Aluguel',
      category: 'moradia',
      amountCents: 200000,
      source: 'recurring',
    },
    {
      date: '2026-10-25',
      type: 'expense',
      description: 'Notebook (2/3)',
      category: 'eletrônicos',
      amountCents: 40000,
      source: 'installment',
    },
    {
      date: '2026-11-05',
      type: 'income',
      description: 'Salário',
      category: 'salário',
      amountCents: 500000,
      source: 'recurring',
    },
  ],
  items: [
    {
      date: '2026-10-20',
      incomeCents: 0,
      expenseCents: 200000,
      netCents: -200000,
      balanceCents: 70000,
    },
    {
      date: '2026-10-25',
      incomeCents: 0,
      expenseCents: 40000,
      netCents: -40000,
      balanceCents: 30000,
    },
    {
      date: '2026-11-05',
      incomeCents: 500000,
      expenseCents: 0,
      netCents: 500000,
      balanceCents: 530000,
    },
  ],
}

/** Mesmos lançamentos partindo de um saldo R$ 1.000,00 menor: fura o zero antes do salário. */
const shortfall: BalanceProjection = {
  ...upcoming,
  startingBalanceCents: upcoming.startingBalanceCents - 100000,
  endingBalanceCents: upcoming.endingBalanceCents - 100000,
  lowestBalanceCents: upcoming.lowestBalanceCents - 100000,
  items: upcoming.items.map((item) => ({ ...item, balanceCents: item.balanceCents - 100000 })),
}

export const Loaded: Story = { name: 'Com dados', args: { data: upcoming } }

export const NegativeAlert: Story = {
  name: 'Alerta de saldo negativo',
  args: { data: shortfall },
}

export const Loading: Story = { name: 'Carregando', args: { data: undefined, loading: true } }

export const Empty: Story = {
  name: 'Vazio',
  args: {
    data: {
      ...upcoming,
      endingBalanceCents: upcoming.startingBalanceCents,
      lowestBalanceCents: upcoming.startingBalanceCents,
      lowestBalanceOn: upcoming.from,
      events: [],
      items: [],
    },
  },
}

export const Failed: Story = { name: 'Erro', args: { data: undefined, error: true } }
