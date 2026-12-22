import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountsPanel } from './components/AccountsPanel'
import { AuthScreen } from './components/AuthScreen'
import { BalanceLineChart } from './components/BalanceLineChart'
import { BudgetPanel } from './components/BudgetPanel'
import { CategoriesPanel } from './components/CategoriesPanel'
import { CategoryDonut } from './components/CategoryDonut'
import { CategoryFilter } from './components/CategoryFilter'
import { ExportCsvButton } from './components/ExportCsvButton'
import { GoalsPanel } from './components/GoalsPanel'
import { ImportCsvButton } from './components/ImportCsvButton'
import { MonthlyReportButton } from './components/MonthlyReportButton'
import { SearchFilter } from './components/SearchFilter'
import { PrivacyPanel } from './components/PrivacyPanel'
import { SessionControls } from './components/SessionControls'
import { ShortcutsHelp } from './components/ShortcutsHelp'
import { SummaryCards } from './components/SummaryCards'
import { TagFilter } from './components/TagFilter'
import { ThemeToggle } from './components/ThemeToggle'
import { TransactionForm } from './components/TransactionForm'
import { TransactionList } from './components/TransactionList'
import { InstallmentsPanel } from './components/InstallmentsPanel'
import { PeriodFilter } from './components/PeriodFilter'
import { ResetPasswordScreen } from './components/PasswordRecovery'
import { ProjectionPanel } from './components/ProjectionPanel'
import { YearlyBarsChart } from './components/YearlyBarsChart'
import { TransfersPanel } from './components/TransfersPanel'
import { TypeFilter } from './components/TypeFilter'
import { useToken } from './hooks/use-auth'
import { useDebouncedValue } from './hooks/use-debounced-value'
import { useKeyboardShortcuts } from './hooks/use-keyboard-shortcuts'
import {
  useAccounts,
  useBudgets,
  useCategories,
  useCategoryCatalog,
  useDailyBalance,
  useYearlySummary,
  useExpensesByCategory,
  useGoals,
  useInstallments,
  useProjection,
  useSummary,
  useTags,
  useTransactions,
  useTransfers,
} from './hooks/use-finance'
import { t } from './i18n'
import { PAGE_SIZE, type TransactionType } from './lib/api'
import { clearResetHash, readResetToken } from './lib/password-reset'
import { type DateRange, EMPTY_RANGE, isRangeInverted } from './lib/period'
import { localToday } from './lib/projection'
import { DEFAULT_SORT, type TransactionSort } from './lib/sort'

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7)
}

/**
 * Porteiro da aplicação. O dashboard só monta com token — assim nenhuma query
 * sai antes da sessão existir e o 401 leva de volta para o login sozinho.
 */
export function App() {
  const token = useToken()
  const queryClient = useQueryClient()

  // Fim de sessão (logout ou 401 da API): o cache do usuário anterior não pode
  // reaparecer para quem entrar depois nesta mesma aba.
  useEffect(() => {
    if (!token) {
      queryClient.clear()
    }
  }, [token, queryClient])

  // Link de recuperação (`#reset=`) tem prioridade: quem o abre quer trocar a senha,
  // mesmo que esta aba ainda tenha uma sessão aberta.
  const [resetToken, setResetToken] = useState(() => readResetToken(location.hash))
  if (resetToken) {
    return (
      <ResetPasswordScreen
        token={resetToken}
        onDone={() => {
          clearResetHash()
          setResetToken(null)
        }}
      />
    )
  }

  return token ? <Dashboard /> : <AuthScreen />
}

function Dashboard() {
  const [month, setMonth] = useState(currentMonth)
  const [page, setPage] = useState(1)
  const [category, setCategory] = useState('')
  const [type, setType] = useState<TransactionType | ''>('')
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState('')
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE)
  const [sort, setSort] = useState<TransactionSort>(DEFAULT_SORT)
  const [helpOpen, setHelpOpen] = useState(false)
  const descriptionRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // Intervalo invertido não vai para a API (seria 400): lista e donut seguem no mês até corrigir.
  const appliedRange = isRangeInverted(range) ? EMPTY_RANGE : range
  // Digitar não dispara requisição a cada tecla: a busca só vai para a API após a pausa.
  const searchTerm = useDebouncedValue(search.trim(), 300)
  const transactions = useTransactions(month, page, {
    from: appliedRange.from || undefined,
    to: appliedRange.to || undefined,
    type: type || undefined,
    category: category || undefined,
    q: searchTerm || undefined,
    tag: tag || undefined,
    sort,
  })
  const summary = useSummary(month)
  const categories = useCategories(month)
  const expensesByCategory = useExpensesByCategory(month, appliedRange)
  const dailyBalance = useDailyBalance(month)
  // O gráfico anual segue o ano do mês escolhido no seletor.
  const year = month.slice(0, 4)
  const yearlySummary = useYearlySummary(year)
  // A projeção parte sempre de hoje, não do mês escolhido no seletor.
  const [today] = useState(localToday)
  const projection = useProjection(today)
  const budgets = useBudgets(month)
  const goals = useGoals()
  const catalog = useCategoryCatalog()
  const accounts = useAccounts()
  const transfers = useTransfers(month)
  const installments = useInstallments()
  const tags = useTags()
  const categoryOptions = categories.data ?? []

  // Excluir o último item de uma página deixa a página além do total: volta para a última válida.
  const total = transactions.data?.total
  useEffect(() => {
    if (total !== undefined) {
      const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
      if (page > pageCount) {
        setPage(pageCount)
      }
    }
  }, [total, page])

  // Um novo termo de busca muda o recorte inteiro: volta para a primeira página.
  useEffect(() => {
    setPage(1)
  }, [searchTerm])

  function handleMonthChange(value: string) {
    setMonth(value)
    setPage(1)
  }

  function handleCategoryChange(value: string) {
    setCategory(value)
    setPage(1)
  }

  function handleTypeChange(value: TransactionType | '') {
    setType(value)
    setPage(1)
  }

  function handleTagChange(value: string) {
    setTag(value)
    setPage(1)
  }

  function handleRangeChange(value: DateRange) {
    setRange(value)
    setPage(1)
  }

  // Nova ordem embaralha as páginas: a página 3 de antes não é a 3 de agora.
  function handleSortChange(value: TransactionSort) {
    setSort(value)
    setPage(1)
  }

  const closeHelp = useCallback(() => setHelpOpen(false), [])

  // Com a ajuda aberta, "n" e "/" ficam desligados: focar algo atrás do modal
  // deixaria o usuário perdido. O "?" segue alternando a ajuda.
  useKeyboardShortcuts({
    newTransaction: helpOpen ? undefined : () => descriptionRef.current?.focus(),
    search: helpOpen ? undefined : () => searchRef.current?.focus(),
    help: () => setHelpOpen((open) => !open),
  })

  return (
    <div className="layout">
      {/* Primeiro item do Tab: pula o topo e vai direto ao dashboard. */}
      <a className="skip-link" href="#conteudo">
        {t.dashboard.skipToContent}
      </a>
      <header className="topbar">
        <h1>{t.common.appName}</h1>
        <label className="month-picker">
          {t.dashboard.month}
          <input type="month" value={month} onChange={(e) => handleMonthChange(e.target.value)} />
        </label>
        <ThemeToggle />
        <button
          type="button"
          className="shortcuts-toggle"
          aria-label={t.shortcuts.open}
          aria-keyshortcuts="?"
          title={t.shortcuts.open}
          onClick={() => setHelpOpen(true)}
        >
          <span aria-hidden="true">?</span>
        </button>
        <SessionControls />
      </header>

      <main id="conteudo" tabIndex={-1}>
        <SummaryCards summary={summary.data} loading={summary.isPending} error={summary.isError} />
        {(transactions.isError || summary.isError) && (
          <p className="form-error" role="alert">
            {t.dashboard.loadError}
          </p>
        )}
        <BalanceLineChart
          data={dailyBalance.data}
          loading={dailyBalance.isPending}
          error={dailyBalance.isError}
        />
        <YearlyBarsChart
          year={year}
          data={yearlySummary.data}
          loading={yearlySummary.isPending}
          error={yearlySummary.isError}
        />
        <ProjectionPanel
          data={projection.data}
          loading={projection.isPending}
          error={projection.isError}
        />
        {/* Período customizado vale para o donut e para a lista; os demais gráficos são do mês/ano. */}
        <PeriodFilter value={range} onChange={handleRangeChange} />
        <CategoryDonut
          data={expensesByCategory.data}
          loading={expensesByCategory.isPending}
          error={expensesByCategory.isError}
        />
        <BudgetPanel data={budgets.data} loading={budgets.isPending} categories={categoryOptions} />
        <GoalsPanel goals={goals.data} loading={goals.isPending} />
        <CategoriesPanel categories={catalog.data} loading={catalog.isPending} />
        <AccountsPanel accounts={accounts.data} loading={accounts.isPending} />
        <TransfersPanel
          transfers={transfers.data}
          accounts={accounts.data}
          loading={transfers.isPending || accounts.isPending}
        />
        <InstallmentsPanel
          installments={installments.data}
          accounts={accounts.data}
          loading={installments.isPending}
        />
        <TransactionForm
          categories={categoryOptions}
          catalog={catalog.data}
          accounts={accounts.data}
          descriptionRef={descriptionRef}
        />
        <div className="list-toolbar">
          <SearchFilter value={search} onChange={setSearch} inputRef={searchRef} />
          <TypeFilter value={type} onChange={handleTypeChange} />
          <CategoryFilter
            value={category}
            options={categoryOptions}
            onChange={handleCategoryChange}
          />
          <TagFilter value={tag} options={tags.data ?? []} onChange={handleTagChange} />
          <ExportCsvButton month={month} />
          <MonthlyReportButton month={month} />
          <ImportCsvButton />
        </div>
        <TransactionList
          transactions={transactions.data?.items}
          loading={transactions.isPending}
          page={page}
          total={transactions.data?.total ?? 0}
          onPageChange={setPage}
          sort={sort}
          onSortChange={handleSortChange}
        />
        <PrivacyPanel />
      </main>
      {helpOpen && <ShortcutsHelp onClose={closeHelp} />}
    </div>
  )
}
