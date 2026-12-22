// @vitest-environment jsdom
import { composeStories, type Meta } from '@storybook/react-vite'
import { cleanup, render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

// As stories também são teste: se um componente mudar de props ou de estado, a
// documentação quebra aqui em vez de apodrecer até alguém abrir o Storybook.
type StoryModule = { default: Meta } & Record<string, unknown>

const modules = import.meta.glob<StoryModule>('./*.stories.tsx', { eager: true })

const files = Object.entries(modules).map(([file, module]) => ({
  file,
  title: module.default.title ?? '',
  stories: composeStories(module) as unknown as Record<string, ComponentType>,
}))

const panels = files.filter(({ title }) => title.startsWith('Painéis/'))

function renderStory(stories: Record<string, ComponentType>, name: string): HTMLElement {
  const Story = stories[name]
  if (!Story) {
    throw new Error(`story ${name} não existe`)
  }
  return render(<Story />).container
}

afterEach(cleanup)

describe('stories', () => {
  it('encontra as stories dos painéis', () => {
    expect(panels.length).toBeGreaterThanOrEqual(5)
  })

  it.each(
    files.flatMap(({ file, stories }) =>
      Object.keys(stories).map((name) => ({ file, name, stories })),
    ),
  )('$file: $name renderiza', ({ name, stories }) => {
    expect(renderStory(stories, name).textContent).not.toBe('')
  })
})

describe.each(panels)('estados de $title', ({ stories }) => {
  it('documenta com dados, carregando, vazio e erro', () => {
    expect(Object.keys(stories)).toEqual(
      expect.arrayContaining(['Loaded', 'Loading', 'Empty', 'Failed']),
    )
  })

  it('carregando marca aria-busy e não mostra valor nenhum', () => {
    const container = renderStory(stories, 'Loading')

    expect(container.querySelector('[aria-busy="true"] .skeleton')).toBeTruthy()
    expect(container.textContent).not.toContain('R$')
  })

  it('erro não se passa por vazio, por zero nem por carregamento', () => {
    const failed = renderStory(stories, 'Failed')
    const failedText = failed.textContent

    expect(failed.querySelector('.skeleton')).toBeNull()
    expect(failedText).not.toContain('R$')
    cleanup()
    expect(renderStory(stories, 'Empty').textContent).not.toBe(failedText)
  })
})
