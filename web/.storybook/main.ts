import type { StorybookConfig } from '@storybook/react-vite'

// Sem addons: a barra de tema fica no preview e as stories são testadas pelo Vitest do projeto.
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  core: { disableTelemetry: true },
}

export default config
