// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BalanceLineChart } from './BalanceLineChart'
import { CategoryDonut } from './CategoryDonut'
import { ProjectionPanel } from './ProjectionPanel'
import { SummaryCards } from './SummaryCards'
import { YearlyBarsChart } from './YearlyBarsChart'

afterEach(cleanup)

const MESSAGE = 'Não foi possível carregar estes dados.'

describe('erro de carregamento nos painéis', () => {
  it.each([
    ['BalanceLineChart', <BalanceLineChart data={undefined} loading={false} error />],
    ['CategoryDonut', <CategoryDonut data={undefined} loading={false} error />],
    ['YearlyBarsChart', <YearlyBarsChart year="2026" data={undefined} loading={false} error />],
    ['ProjectionPanel', <ProjectionPanel data={undefined} loading={false} error />],
  ])('%s avisa a falha no lugar do conteúdo', (_name, panel) => {
    render(panel)

    expect(screen.getByRole('alert').textContent).toBe(MESSAGE)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('mantém os dados que já estavam na tela quando só a atualização falha', () => {
    render(
      <CategoryDonut
        data={{ items: [{ category: 'mercado', totalCents: 5000 }], totalCents: 5000 }}
        loading={false}
        error
      />,
    )

    expect(screen.getByText('mercado')).toBeTruthy()
    expect(screen.queryByText(MESSAGE)).toBeNull()
  })

  it('SummaryCards não inventa R$ 0,00 quando a API falha', () => {
    render(<SummaryCards summary={undefined} loading={false} error />)

    expect(screen.getAllByText('—')).toHaveLength(3)
    expect(screen.queryByText(/R\$/)).toBeNull()
  })
})
