import type { Meta, StoryObj } from '@storybook/react-vite'
import { CategoryDonut } from './CategoryDonut'

const meta = {
  title: 'Painéis/CategoryDonut',
  component: CategoryDonut,
  args: { loading: false },
} satisfies Meta<typeof CategoryDonut>

export default meta
type Story = StoryObj<typeof meta>

export const Loaded: Story = {
  name: 'Com dados',
  args: {
    data: {
      items: [
        { category: 'moradia', totalCents: 200000 },
        { category: 'mercado', totalCents: 98000 },
        { category: 'transporte', totalCents: 42000 },
        { category: 'lazer', totalCents: 27500 },
      ],
      totalCents: 367500,
    },
  },
}

export const Loading: Story = { name: 'Carregando', args: { data: undefined, loading: true } }

export const Empty: Story = { name: 'Vazio', args: { data: { items: [], totalCents: 0 } } }

export const Failed: Story = { name: 'Erro', args: { data: undefined, error: true } }
