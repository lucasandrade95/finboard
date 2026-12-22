import type { Meta, StoryObj } from '@storybook/react-vite'
import { Skeleton } from './Skeleton'

const meta = {
  title: 'Base/Skeleton',
  component: Skeleton,
} satisfies Meta<typeof Skeleton>

export default meta
type Story = StoryObj<typeof meta>

export const Text: Story = { name: 'Texto', args: { shape: 'text', lines: 3 } }
export const Value: Story = { name: 'Valor de card', args: { shape: 'value', lines: 1 } }
export const Chart: Story = { name: 'Gráfico', args: { shape: 'chart', lines: 1 } }
export const Circle: Story = { name: 'Donut', args: { shape: 'circle', lines: 1 } }
