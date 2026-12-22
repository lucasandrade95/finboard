import { t } from '../i18n'

/**
 * Falha ao carregar um painel. Ocupa o lugar do conteúdo para não ser confundida
 * com o estado vazio: "nenhuma despesa" e "não deu para saber" são coisas diferentes.
 */
export function PanelError() {
  return (
    <p className="list-empty panel-error" role="alert">
      {t.common.panelError}
    </p>
  )
}
