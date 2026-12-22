import type { Preview } from '@storybook/react-vite'
import { applyDocumentLocale } from '../src/i18n'
import '../src/styles.css'

applyDocumentLocale()

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Tema da interface',
      toolbar: {
        title: 'Tema',
        icon: 'contrast',
        items: [
          { value: 'light', title: 'Claro' },
          { value: 'dark', title: 'Escuro' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, { globals }) => {
      // Escreve o atributo direto, sem o store do app, para não gravar preferência no localStorage.
      document.documentElement.setAttribute('data-theme', String(globals.theme))
      return Story()
    },
  ],
  parameters: { layout: 'padded' },
}

export default preview
