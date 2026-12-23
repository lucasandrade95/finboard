# Finboard

Dashboard de finanças pessoais full-stack. Projeto de portfólio de Lucas Andrade.

**Stack:** Node.js 22 · Fastify 5 · TypeScript (strict) · SQLite (better-sqlite3) · Zod · React 19 · Vite · TanStack Query · Vitest · MSW · Storybook · ESLint 9 (flat) · Prettier · GitHub Actions

## Arquitetura

Monorepo com npm workspaces:

```
finboard/
├── server/   # API REST — Fastify + TypeScript ESM
│   ├── src/
│   │   ├── app.ts                    # buildApp(): instância Fastify testável (injeta dbPath)
│   │   ├── server.ts                 # entrypoint (listen)
│   │   ├── config.ts                 # config via env (PORT, DB_PATH, JWT_SECRET, APP_URL)
│   │   ├── db/connection.ts          # abre SQLite + roda o runner de migrações
│   │   ├── db/migrations.ts          # lista versionada + runner (schema_migrations)
│   │   ├── docs/openapi.ts           # @fastify/swagger + UI em /docs
│   │   ├── docs/schemas.ts           # descrição das rotas (OpenAPI), sem validar nada
│   │   ├── mail/                     # porta Mailer (adaptador de log em dev) + template pt-BR de recuperação de senha
│   │   └── modules/                  # auth, transactions, budgets, goals — rotas → repositório, schemas Zod
│   └── test/                         # Vitest + app.inject (sem rede)
└── web/      # SPA — React 19 + Vite
    └── src/
        ├── lib/api.ts                # client tipado + formatBRL/parseReaisToCents
        ├── lib/auth.ts               # store do token (memória + localStorage + listeners)
        ├── lib/theme.ts              # store do tema (system/light/dark, data-theme no <html>)
        ├── lib/donut.ts              # geometria do donut SVG (pura, testável sem render)
        ├── lib/balance-line.ts       # geometria da linha de saldo (pura, testável sem render)
        ├── hooks/use-auth.ts         # token atual via useSyncExternalStore
        ├── hooks/use-theme.ts        # tema em uso via useSyncExternalStore
        ├── hooks/use-finance.ts      # TanStack Query (cache por mês)
        ├── test/msw.ts               # API falsa dos testes (MSW) + gravação dos requests
        └── components/               # AuthScreen, ThemeToggle, SummaryCards, BalanceLineChart, CategoryDonut, BudgetPanel, TransactionForm, TransactionList, Export/ImportCsvButton
Dockerfile                            # multi-stage: targets `api` (Node) e `web` (nginx)
docker-compose.yml                    # api + web, SQLite em volume nomeado
docker/nginx.conf                     # SPA + proxy /api → api:3000
```

Decisões:

- **Dinheiro em centavos (inteiro)** — nunca float. Formatação BRL só na borda (UI).
- **`buildApp()` separado do `listen`** — testes usam `app.inject()` com banco `:memory:`, zero rede.
- **Validação Zod na borda** — handler faz `schema.parse`; error handler central converte `ZodError` em 400 com detalhes por campo.
- **Migrações versionadas no boot** — cada passo tem id fixo e é registrado em `schema_migrations`; roda uma vez só, dentro de uma transação (falhou, nada entra). Bancos antigos, sem a tabela de controle, são adotados na primeira subida porque os passos continuam idempotentes.
- **Auth com argon2id + JWT stateless** — senha só existe como hash argon2id; login devolve JWT HS256 de 15 minutos e rotas protegidas usam o preHandler `authenticate`. A sessão longa fica num refresh token opaco de 30 dias e uso único (só o SHA-256 vai para o banco): cada `/refresh` troca por outro da mesma família, e um token já trocado que reaparece é tratado como roubo e derruba aquela família inteira. O SPA renova sozinho no primeiro 401, com um único `/refresh` para todas as queries que falharam juntas. Senha errada e e-mail inexistente respondem o mesmo 401, com o mesmo custo de hash.
- **Tudo escopado por usuário** — transações, orçamentos e metas: o `user_id` entra no `WHERE` de toda consulta do repositório, inclusive nas de escrita, e id de outra conta responde 404 (e não 403, que confirmaria a existência). Em orçamento a chave é o par `(user_id, category)`, então duas contas podem ter teto para "mercado" sem uma sobrescrever a outra. O token guardado no SPA é o que libera as rotas; 401 derruba a sessão e devolve a tela de login.
- **Cabeçalhos de segurança e rate limit por IP** — helmet é o primeiro plugin registrado, então `nosniff`, anti-clickjacking e HSTS valem inclusive nas respostas de erro; o CORP fica em `cross-origin` porque a API é consumida de outra origem. O rate limit tem dois níveis: teto global folgado (300/min por IP — uma tela do dashboard já dispara meia dúzia de chamadas) e teto apertado em registro e login (10/min por rota), que é onde força bruta bate. Cada rota conta no próprio balde, e o 429 sai no formato de erro do resto da API (`{ error: 'rate_limit_exceeded' }`) com `retry-after`.

- **GET condicional com ETag, sem versão no banco** — um hook `onSend` único calcula o ETag (SHA-1 dos bytes) de toda leitura JSON 200 e responde 304 sem corpo quando o `If-None-Match` bate (lista, `W/` e `*` aceitos). Hash do corpo em vez de `updated_at` porque resumo e gráficos são agregados, sem registro único para versionar. Sai com `Cache-Control: private, no-cache` (o navegador guarda, proxy compartilhado não, e sempre revalida — nunca mostra saldo velho) e `Vary: Authorization`; rotas que já pedem `no-store` (comprovante, PDF, export) e respostas que não são JSON ficam de fora. O `fetch` do SPA não muda: o navegador revalida sozinho e entrega o 200 do cache.

- **Direitos do titular (LGPD) num repositório só** — exportar e excluir moram no mesmo `PrivacyRepository` porque os dois precisam conhecer toda tabela com dono: tabela nova com `user_id` entra ali nos dois lados. O export é uma fotografia lida dentro de uma transação; a exclusão apaga na ordem das FKs, também numa transação (ou some tudo, ou nada). Excluir pede a senha de novo — um JWT roubado não basta — e senha errada é 403, não 401, para o SPA não confundir com sessão vencida.

- **Tema em variáveis CSS, preferência em três estados** — o `styles.css` guarda só tokens (`--bg`, `--surface`, `--text`…); o tema escuro troca os valores, nenhuma regra de componente repete cor crua. A preferência persistida é `system` (padrão), `light` ou `dark` — nunca o tema já resolvido, senão entrar uma vez com o SO no escuro congelaria a página no escuro para sempre. Com `system`, o `prefers-color-scheme` manda e continua mandando se o SO virar com a página aberta. O CSS reage sozinho (media query) e o JS só escreve `data-theme` no `<html>` quando a escolha é explícita: como o CSS chega antes do JS rodar, quem usa o SO no escuro não vê o flash branco na carga.

- **Request id até o repositório, sem mudar assinatura** — o primeiro hook abre um `AsyncLocalStorage` com o logger da requisição (já com o `reqId`); o `verbose` do better-sqlite3 consulta esse contexto a cada SQL executado, então a linha de log da consulta sai com o id da requisição que a disparou sem passar `request` por nenhum repositório. Como o SQLite entrega a consulta com os parâmetros expandidos, textos, blobs e números viram `?` antes do log — hash de senha e token não vazam. Só liga em `LOG_LEVEL=debug`; em `info` o callback nem é registrado.

- **Health que olha o banco e métricas sem `prom-client`** — o `/health` faz um `SELECT 1` de verdade e responde 503 se o SQLite não responde, então o `HEALTHCHECK` do Docker pega banco fechado ou disco com problema em vez de dizer "ok" fixo; sai com `no-store` (fora do ETag). O `/metrics` publica, no formato de texto do Prometheus, contador de requisições por método/rota/status, histograma de latência, `finboard_db_up`, uptime e memória — escrito à mão (dois tipos de métrica, sem dependência nova). O label `route` é o molde registrado (`/api/transactions/:id`) e URL que não casa vira `unmatched`: id na série explodiria a cardinalidade. O hook é o `onResponse`, então 4xx, 5xx e o 429 do rate limit entram na conta; o scrape fica fora do rate limit e, com `METRICS_TOKEN`, exige bearer comparado em tempo constante.

- **OpenAPI gerado das rotas, validação continua no Zod** — cada rota declara um `schema` que só descreve a operação (tags, resumo, corpo, respostas, `bearerAuth`); o `@fastify/swagger` monta o documento a partir disso e a UI fica em `/docs`. Para o JSON Schema não virar um segundo validador — recusando requisição com outro formato de erro e recortando campos da resposta —, o `buildApp` registra um `validatorCompiler` e um `serializerCompiler` neutros: quem valida é o Zod no handler, com o 400 detalhado por campo.

## Rodando

```bash
npm install
JWT_SECRET=... npm run dev:server   # API em http://localhost:3000 (sem JWT_SECRET usa segredo de dev; em produção é obrigatório)
npm run dev:web      # SPA em http://localhost:5173 (proxy /api → 3000)
# E-mails em dev (recuperação de senha, alerta de orçamento): sem provedor, saem no log da API. APP_URL muda a origem dos links.
# GET /metrics expõe métricas Prometheus; METRICS_TOKEN=... passa a exigir Authorization: Bearer.
# Log JSON do pino; LOG_LEVEL=debug inclui cada SQL executado (só a forma, sem valores) com o reqId da requisição.
npm run seed         # conta demo (demo@finboard.dev / demo-finboard-123) com 3 meses de dados; rodar de novo recria
npm run verify       # lint + format + typecheck + testes + build (mesmo gate do CI)
npm run test:e2e     # Playwright: sobe API (:3100, banco em memória) + SPA (:5174) e roda o fluxo no Chromium
```

### Storybook

```bash
npm run storybook         # http://localhost:6006, com botão de tema claro/escuro
npm run build-storybook   # versão estática em web/storybook-static
```

Cada painel de leitura (resumo, saldo do mês, barras do ano, projeção e donut) tem as stories **Com dados**, **Carregando**, **Vazio** e **Erro**, sem precisar da API no ar. As mesmas stories rodam no Vitest (`stories.test.tsx`): o `npm run verify` quebra se uma delas parar de renderizar ou se um painel ficar sem algum dos quatro estados.

### Com Docker

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose up --build   # SPA em http://localhost:8080 (WEB_PORT muda a porta)
docker compose exec api node server/dist/seed.js --force        # opcional: popula a conta demo no volume
```

O `Dockerfile` é multi-stage: um estágio instala o workspace e compila API (`tsc`) e SPA (`vite build`); a imagem `api` leva só `dist/` e as dependências de produção (sem TypeScript, Vite nem código-fonte), roda como usuário `node` e tem `HEALTHCHECK` no `/health`; a imagem `web` é um nginx servindo o build estático e repassando `/api` para a API — mesma origem, sem CORS. O banco fica no volume `finboard-data` e sobrevive a `docker compose down` (só `down -v` apaga). A API sobe com `TRUST_PROXY=true`, então o rate limit conta pelo IP do cliente que o nginx repassa, e não pelo IP do próprio nginx.

Todo push na `main` que passa no CI inteiro (verify, typecheck, e2e e build das imagens) publica `ghcr.io/lucasandrade95/finboard-api` e `finboard-web` no GHCR, com as tags `latest` e `sha-<commit>`. Para rodar sem compilar nada:

```bash
export JWT_SECRET=$(openssl rand -hex 32)
docker compose pull && docker compose up --no-build             # FINBOARD_TAG=sha-<commit completo> fixa uma versão
```

As imagens são `linux/amd64`; em Mac com Apple Silicon, use `export DOCKER_DEFAULT_PLATFORM=linux/amd64` antes (roda emulado) ou compile localmente com `--build`. Pacote novo nasce privado no GHCR: enquanto a visibilidade não for trocada para pública nas configurações do pacote, o `pull` exige `docker login ghcr.io`.

### Teste de carga

```bash
npm run loadtest                                     # 10 conexões, 10 s por cenário
npm run loadtest -- --duration=30 --connections=50   # carga maior
```

O script (`server/bench/`) sobe a API de verdade numa porta livre, com banco SQLite em arquivo temporário e a conta demo do seed, e dispara o [autocannon](https://github.com/mcollina/autocannon) em cinco cenários, um de cada vez: healthcheck, resumo do mês, o mesmo resumo revalidado por ETag (304), listagem paginada e criação de transação. Só o rate limit fica desligado — com ele ligado, o teto de 300/min responderia 429 no primeiro segundo e a medição seria do limitador. Cada cenário declara o status esperado e o script sai com código 1 se qualquer resposta vier diferente (401, 500, erro de conexão): número de req/s de resposta errada não é baseline.

Baseline (2026-10-24, Apple M1 8 núcleos, Node 24, 10 conexões, 10 s por cenário):

| Cenário                | Req/s (média) |  p50 | p97,5 |  p99 | Fora do esperado |
| ---------------------- | ------------: | ---: | ----: | ---: | ---------------: |
| GET /health            |        21.906 | 0 ms |  0 ms | 1 ms |                0 |
| GET /api/summary       |         8.573 | 1 ms |  1 ms | 4 ms |                0 |
| GET /api/summary (304) |         8.779 | 1 ms |  1 ms | 4 ms |                0 |
| GET /api/transactions  |         6.937 | 1 ms |  1 ms | 4 ms |                0 |
| POST /api/transactions |         3.860 | 2 ms |  5 ms | 9 ms |                0 |

Leitura: o custo das rotas autenticadas (~8,5 mil req/s contra ~22 mil do `/health`) é JWT + consulta + serialização; a escrita cai para ~3,9 mil req/s porque cada POST grava o lançamento e a linha de auditoria numa transação do SQLite em disco e depois confere o orçamento da categoria. O 304 quase não ganha em req/s porque o ETag é o hash da resposta montada — ele economiza banda e trabalho do cliente, não consulta no servidor. Os números valem para comparar antes × depois na mesma máquina, não como promessa de produção.

## API

Fora `/health`, `/metrics` e `/api/auth/register|login|refresh|logout|forgot-password|reset-password`, toda rota exige `Authorization: Bearer <token>` e responde só com os dados da conta do token (401 sem token válido). Toda leitura JSON (GET 200) sai com `ETag` e `Cache-Control: private, no-cache`; reenviar a etiqueta em `If-None-Match` devolve 304 sem corpo enquanto os dados não mudam. Toda resposta leva `X-Request-Id` (reaproveita o recebido se for curto e seguro, senão um UUID novo) — é o `reqId` de todas as linhas de log daquela requisição, e o 500 devolve `{ error: 'internal_error', requestId }` para o relato apontar a linha certa. Qualquer rota responde 429 `rate_limit_exceeded` quando o IP passa do teto da janela de 1 minuto — 300 requisições no geral, 10 em registro, login, refresh, nas duas rotas de recuperação de senha e na exclusão de conta.

Documentação interativa em [`/docs`](http://localhost:3000/docs) (documento OpenAPI cru em `/docs/json`): dá para autenticar com o token do login e disparar as chamadas pela própria página.

| Método | Rota                               | Descrição                                                                                                                                                                                                        |
| ------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`                          | Health check com `SELECT 1` no banco: 200 `{ status, uptimeSeconds, checks }`, 503 se o banco não responde                                                                                                       |
| GET    | `/metrics`                         | Métricas Prometheus (texto 0.0.4); com `METRICS_TOKEN`, exige `Authorization: Bearer <token>`                                                                                                                    |
| POST   | `/api/auth/register`               | Cria conta (`email`, `password` 8–128) e devolve `{ user, token, refreshToken }` (201; 409 `email_taken`)                                                                                                        |
| POST   | `/api/auth/login`                  | Troca e-mail/senha por `{ user, token, refreshToken }` (401 `invalid_credentials`, igual para e-mail inexistente e senha errada)                                                                                 |
| GET    | `/api/auth/me`                     | Usuário do token (`Authorization: Bearer <token>`; 401 sem token ou token inválido)                                                                                                                              |
| POST   | `/api/auth/refresh`                | Troca `refreshToken` por um par novo (rotação: o antigo deixa de valer; reapresentar um já trocado revoga a sessão do dispositivo; 401 `invalid_refresh_token`)                                                  |
| POST   | `/api/auth/logout`                 | Revoga o `refreshToken` deste dispositivo, sem exigir JWT (204, também para token desconhecido)                                                                                                                  |
| POST   | `/api/auth/logout-all`             | Revoga as sessões de todos os dispositivos da conta e devolve `{ revokedSessions }`                                                                                                                              |
| GET    | `/api/auth/me/export`              | Baixa todos os dados da conta em JSON (LGPD): contas, categorias, transações com tags, comprovantes em base64, transferências, parcelamentos, orçamentos, metas e histórico. Nunca leva hash de senha nem tokens |
| DELETE | `/api/auth/me`                     | Exclui a conta e tudo dela numa transação só, sessões incluídas (`{ password }` atual; 204; 403 `invalid_password`). Irreversível; mesmo teto de 10/min do login                                                 |
| POST   | `/api/auth/forgot-password`        | Envia o e-mail pt-BR com o link `APP_URL/#reset=<token>` (30 min, uso único; pedir de novo invalida o anterior). Sempre 202, exista a conta ou não                                                               |
| POST   | `/api/auth/reset-password`         | Troca a senha com `token` + `password` (8–128) e encerra as sessões de todos os dispositivos (204; 400 `invalid_reset_token`)                                                                                    |
| GET    | `/api/transactions?month=`         | Lista paginada (`limit`/`offset`, período `from=`/`to=` no lugar de `month`, filtros `type=`/`category=`/`tag=`, busca `q=` na descrição, ordenação `sort=date                                                   | amount | category`+`order=asc | desc`, devolve `{ items, total, limit, offset }`) |
| POST   | `/api/transactions`                | Cria transação (`amountCents` inteiro > 0; `recurring` gera cópia mensal no boot; `accountId` opcional, da própria conta; `tags` livres, até 10)                                                                 |
| PUT    | `/api/transactions/:id`            | Atualiza transação (200; 404 se não existe; 409 `transfer_leg`/`installment_part`)                                                                                                                               |
| DELETE | `/api/transactions/:id`            | Exclui transação (204; 404 se não existe; 409 `transfer_leg`/`installment_part`)                                                                                                                                 |
| GET    | `/api/transactions/export.csv`     | Exporta as transações do mês em CSV (`month` obrigatório; `;` + vírgula decimal + BOM, abre direto no Excel pt-BR)                                                                                               |
| POST   | `/api/transactions/import`         | Importa CSV no formato do export (corpo `text/csv`; 201 `{ imported }`; tudo ou nada — 400 `invalid_csv` com erros por linha/coluna)                                                                             |
| PUT    | `/api/transactions/:id/attachment` | Anexa/troca o comprovante (corpo binário PNG/JPEG/WebP/PDF até 2 MB; 413 acima, 415 tipo fora da lista, 400 `invalid_file` se os bytes não batem com o tipo)                                                     |
| GET    | `/api/transactions/:id/attachment` | Baixa o comprovante (`Content-Type` do arquivo, `inline`, `Cache-Control: private, no-store`; 404 se não há)                                                                                                     |
| DELETE | `/api/transactions/:id/attachment` | Remove o comprovante (204; 404 se não há). Excluir a transação apaga o comprovante junto                                                                                                                         |
| GET    | `/api/transactions/:id/history`    | Histórico de alterações (criada/editada/excluída, quem, quando e o antes → depois de cada campo), do mais recente ao mais antigo; continua disponível após a exclusão; 404 sem histórico ou de outra conta       |
| GET    | `/api/categories?month=`           | Categorias distintas usadas no período (`{ categories: string[] }`)                                                                                                                                              |
| GET    | `/api/tags`                        | Tags em uso nas transações da conta (`{ tags: string[] }`), em ordem alfabética                                                                                                                                  |
| GET    | `/api/categories/catalog`          | Catálogo de categorias da conta (`{ items }`: `name`, `color` #rrggbb, `icon` opcional), em ordem alfabética                                                                                                     |
| POST   | `/api/categories/catalog`          | Cadastra categoria (201; 409 `category_exists` se o nome já existe na conta, sem diferenciar maiúsculas)                                                                                                         |
| PUT    | `/api/categories/catalog/:id`      | Atualiza categoria; renomear leva o nome novo para as transações e o orçamento da conta (404/409)                                                                                                                |
| DELETE | `/api/categories/catalog/:id`      | Remove do catálogo (204); as transações mantêm o nome                                                                                                                                                            |
| GET    | `/api/accounts`                    | Contas/carteiras do usuário (`{ items }`: `name`, `openingBalanceCents`, `balanceCents` atual), em ordem alfabética                                                                                              |
| POST   | `/api/accounts`                    | Cadastra conta (`name`, `openingBalanceCents` opcional, pode ser negativo; 201; 409 `account_exists`)                                                                                                            |
| PUT    | `/api/accounts/:id`                | Renomeia conta ou ajusta o saldo inicial (404/409)                                                                                                                                                               |
| DELETE | `/api/accounts/:id`                | Remove conta (204); os lançamentos dela ficam sem conta, nada é apagado                                                                                                                                          |
| GET    | `/api/transfers?month=`            | Transferências entre contas, mais recentes primeiro (`{ items }`: `fromAccountId`, `toAccountId`, `amountCents`, `occurredOn`)                                                                                   |
| POST   | `/api/transfers`                   | Transfere entre duas contas do usuário (201): par de lançamentos vinculados, fora de receita/despesa; 400 se a conta não é sua                                                                                   |
| DELETE | `/api/transfers/:id`               | Desfaz a transferência (204), removendo os dois lançamentos juntos                                                                                                                                               |
| GET    | `/api/installments`                | Compras parceladas do usuário (`{ items }`: `totalCents`, `installmentCount`, `firstDueOn`, `lastDueOn`)                                                                                                         |
| POST   | `/api/installments`                | Registra compra parcelada (201): gera uma despesa por mês (2–48 parcelas, soma exata, sobra de centavos na 1ª)                                                                                                   |
| DELETE | `/api/installments/:id`            | Cancela o parcelamento (204), removendo todas as parcelas juntas                                                                                                                                                 |
| GET    | `/api/projection`                  | Saldo previsto dia a dia (`from`=hoje, `days`=30, até 90): saldo de hoje + lançamentos futuros, parcelas e próximas recorrentes                                                                                  |
| GET    | `/api/daily-balance?month=`        | Saldo acumulado dia a dia do mês (`month` obrigatório; um ponto por dia, inclusive dias sem movimento)                                                                                                           |
| GET    | `/api/yearly-summary?year=`        | Receitas e despesas de cada mês do ano (`year` obrigatório; sempre 12 meses, sem transferências) + totais do ano                                                                                                 |
| GET    | `/api/reports/monthly.pdf?month=`  | Relatório do mês em PDF de uma página (`month` obrigatório): resumo com variação vs mês anterior, receitas × despesas, saldo dia a dia e top 5 categorias                                                        |
| GET    | `/api/summary?month=`              | Receitas, despesas e saldo (com `month`, `previous` do mês anterior); `accounts`: saldo de cada conta no fim do período                                                                                          |
| GET    | `/api/expenses-by-category?month=` | Total de despesas por categoria, maior primeiro (`{ items, totalCents }`; aceita `from=`/`to=` no lugar de `month`)                                                                                              |
| GET    | `/api/budgets?month=`              | Orçamentos com gasto do mês por categoria (`month` obrigatório; `{ month, items: [{ category, budgetCents, spentCents }] }`)                                                                                     |
| PUT    | `/api/budgets/:category`           | Define/atualiza orçamento mensal da categoria (upsert; `{ amountCents }` inteiro > 0). Despesa que leva a 80% e a 100% manda e-mail, uma vez por mês                                                             |
| DELETE | `/api/budgets/:category`           | Remove orçamento da categoria (204; 404 se não existe)                                                                                                                                                           |
| GET    | `/api/goals`                       | Metas de economia (`{ items }`), prazo mais próximo primeiro e sem prazo por último                                                                                                                              |
| POST   | `/api/goals`                       | Cria meta (`name`, `targetCents` > 0, `savedCents` ≥ 0 opcional, `deadline` YYYY-MM-DD ou null)                                                                                                                  |
| PUT    | `/api/goals/:id`                   | Atualiza meta (200; 404 se não existe)                                                                                                                                                                           |
| POST   | `/api/goals/:id/contributions`     | Registra aporte (`{ amountCents }` > 0) somando ao guardado no banco; devolve a meta atualizada                                                                                                                  |
| DELETE | `/api/goals/:id`                   | Remove meta (204; 404 se não existe)                                                                                                                                                                             |

## Roadmap

Uma fatia por dia, sempre com teste e build verde.

- [x] DELETE `/api/transactions/:id` + botão de excluir na lista
- [x] PUT `/api/transactions/:id` (edição) + formulário de edição inline
- [x] Paginação na listagem (`limit`/`offset` + total) e na tabela
- [x] Filtro por categoria (query param + select na UI)
- [x] Filtro por tipo (receita/despesa) na UI
- [x] Busca textual por descrição (`q=`)
- [x] Endpoint `/api/categories` (distintas usadas) + datalist no formulário
- [x] Gráfico de despesas por categoria (donut SVG próprio, sem lib)
- [x] Gráfico de evolução diária do saldo no mês (linha SVG)
- [x] Comparativo mês atual × mês anterior no summary
- [x] Transações recorrentes (flag + geração automática no boot)
- [x] Orçamento mensal por categoria + barra de progresso na UI
- [x] Alerta visual quando orçamento estoura (>100%)
- [x] Metas de economia (tabela goals + CRUD + card na UI)
- [x] Export CSV das transações do mês
- [x] Import CSV (upload + validação linha a linha + relatório de erros)
- [x] Migrações versionadas (tabela schema_migrations + runner próprio)
- [x] Autenticação: registro/login com JWT (argon2)
- [x] Multiusuário: escopo de transações por usuário
- [x] Multiusuário: escopo de orçamentos e metas por usuário
- [x] Rate limiting (@fastify/rate-limit) e helmet
- [x] OpenAPI via @fastify/swagger + UI
- [x] Dark mode (prefers-color-scheme + toggle persistido)
- [x] Skeleton loaders no lugar de "Carregando…"
- [x] Testes de componente para TransactionForm (fluxo de erro incluído)
- [x] Testes de componente para TransactionList
- [x] MSW nos testes do front (mock da API por request)
- [x] E2E com Playwright (fluxo criar → listar → resumo)
- [x] Docker: Dockerfile multi-stage + docker-compose
- [x] Seed script com dados realistas de demonstração
- [x] CI: job de typecheck dos testes do server (tsc --noEmit incluindo test/)
- [x] Acessibilidade: navegação por teclado + aria-labels auditados
- [x] i18n preparada (strings centralizadas, pt-BR default)
- [x] Categorias como entidade (tabela categories: nome, cor, ícone) + CRUD e select no formulário
- [x] Contas/carteiras (tabela accounts) e saldo por conta no summary
- [x] Transferência entre contas (par de lançamentos vinculados, fora de receita/despesa)
- [x] Tags livres nas transações (N:N) + filtro por tag
- [x] Compras parceladas (parcelamento gera N transações futuras vinculadas)
- [x] Projeção de saldo dos próximos 30 dias (recorrentes + parcelas)
- [x] Gráfico anual receitas × despesas por mês (barras SVG)
- [x] Filtro por período customizado (data inicial/final) na listagem e nos gráficos
- [x] Ordenação da tabela por coluna (data, valor, categoria) com indicador visual
- [x] Atalhos de teclado (n = nova transação, / = busca, ? = ajuda)
- [x] Anexo de comprovante na transação (upload local, limite de tamanho, preview)
- [x] Relatório mensal em PDF (resumo, gráficos, top categorias)
- [x] Auditoria: histórico de alterações por transação (quem, quando, o quê)
- [x] Refresh token com rotação + logout de todos os dispositivos
- [x] Recuperação de senha por e-mail (token expirável, template pt-BR)
- [x] Exportar todos os meus dados (JSON) e excluir conta (LGPD)
- [x] Notificação por e-mail quando orçamento passa de 80% e 100%
- [x] Cache HTTP com ETag/If-None-Match nos endpoints de leitura
- [x] Logs estruturados (pino) com request id propagado até o repositório
- [x] Healthcheck `/health` e métricas `/metrics` (Prometheus)
- [x] Teste de carga com autocannon e baseline documentado no README
- [x] PWA: manifest + service worker com leitura offline do último resumo
- [x] Storybook dos componentes de UI com estados (loading, vazio, erro)
- [x] CI: publicar imagem Docker no GHCR a cada merge na main

## Progresso

Histórico diário em [PROGRESS.md](PROGRESS.md).
