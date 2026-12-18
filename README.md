# NPS/IE Workbench

Aplicação web da engenharia industrial (NPS/IE) da Nexteer para **dimensionar buffers de WIP** entre células e **balancear operações com Yamazumi**, por planta e divisão.

## Funcionalidades

| Área | O que faz |
|---|---|
| **WIP Buffer** (`/buffer`) | Estudos de dimensionamento por célula ou fluxo: calcula o WIP necessário por modelo e etapa, explica cada parcela (ciclo, setup, lote, OEE, horas/dia) e recomenda ações. |
| **Yamazumi** (`/yamazumi`) | Cenários de balanceamento: elementos de trabalho por operador, takt × ciclo, eficiência de balanceamento e sugestões de movimentação. |
| **Master data** (`/cadastros`) | Cadastros de células, linhas, modelos e máquinas; administração de divisões e plantas (Admin). |
| **Usuários e acessos** (`/acessos`) | Papéis por planta ou divisão inteira (Admin/Owner). |

O usuário escolhe divisão e planta na entrada; o app lembra a última planta usada.

## Arquitetura

- **Frontend SPA:** React 19 + TypeScript + Vite 7, Tailwind CSS 4, shadcn/ui (só as primitivas Radix usadas), TanStack Query, zustand, recharts.
- **Autenticação:** Microsoft Entra ID com MSAL (`@azure/msal-browser` + `@azure/msal-react`). Nenhuma tela renderiza antes do login. Veja [Autenticação](#autenticação).
- **Backend:** servidor Node (`server/`, sem framework) no mesmo contêiner. Serve o `dist/` e a API `/api`, que valida o ID token do Entra ID (`jose`) e aplica no servidor as regras de papel e planta (`server/authz.ts`).
- **Dados:** **Azure SQL** (`mssql`). As tabelas substituem as antigas listas do SharePoint e estão descritas em `src/lib/data-schema.ts`; o servidor as cria (e acrescenta colunas novas) sozinho ao iniciar. Os serviços tipados em `generated/` continuam os mesmos: no build, o `vite.config.ts` direciona `@microsoft/managed-apps/data` para o cliente da API (`src/lib/api/managed-apps-data.ts`).
- **Importação:** tela **Importar dados** (só admin, `/importar`) carrega os CSVs exportados das listas do SharePoint.
- **Motores de cálculo** (sem dependência de UI, cobertos por testes): `src/lib/buffer-engine.ts`, `flow-engine.ts`, `flow-campaign.ts`, `flow-recommend.ts`, `yamazumi-domain.ts`.
- **Entrega:** imagem Docker Node 22 (usuário `node`, sem root) na porta 8080 (`Dockerfile`), com `/healthz` para liveness.

```
src/
  main.tsx, App.tsx      entrada, providers e roteador (envolvidos por <AuthGate>)
  routes.tsx             rotas e itens de navegação
  components/            app-shell, auth-gate, plant-picker, states, ui/ (shadcn)
  hooks/                 use-confirm, use-sign-out
  lib/                   motores de cálculo, acesso (access.ts), plantas, auth-config, store,
                         data-schema.ts (tabelas), api/ (cliente da API), csv-import.ts
  pages/                 telas (dimensionamento, yamazumi, cadastros, acessos, plantas, importar…)
server/                  API + arquivos estáticos (index, api, auth, authz, db, rows, static, config)
generated/               cliente tipado dos conectores (gerado; não editar)
tests/                   testes dos motores, da autorização do servidor e da importação CSV
scripts/run-tests.mjs    executor dos testes
```

## Autenticação

Login obrigatório com Microsoft Entra ID (fluxo de redirecionamento, PKCE). Configuração em `src/lib/auth-config.ts`, por variáveis de build do Vite:

| Variável | Obrigatória | Valor |
|---|---|---|
| `VITE_AZURE_AD_CLIENT_ID` | sim | Client ID do App Registration `catalyst-nps-ie-workbench` |
| `VITE_AZURE_AD_TENANT_ID` | sim | Tenant da Nexteer (só contas desse tenant entram) |
| `VITE_AZURE_AD_REDIRECT_URI` | não | Padrão: a origem da página |

- O `Dockerfile` já traz os ids do App Registration criado pelo Catalyst como padrão (são identificadores públicos, não segredos). O app **não usa client secret**.
- No Entra ID, a origem do app publicado precisa estar cadastrada como redirect URI da plataforma **Single-page application**.
- Escopos pedidos: só `openid`, `profile` e `email` (login padrão, sem consentimento de administrador). O app envia o **ID token** à própria API, que confere assinatura, emissor (tenant), audiência (o client id) e validade. Nenhuma permissão do Microsoft Graph é necessária.
- Sem ids válidos, o app mostra "Sign-in is not configured" e fica bloqueado (fail closed).
- Papéis e plantas ficam na tabela `Acessos`. A tela usa `src/lib/access.ts`; o servidor repete as mesmas regras em `server/authz.ts` e é ele quem decide (leitura filtrada por planta, gravação recusada com 403).

## Desenvolvimento

Pré-requisito: Node.js 22 ou superior.

```bash
npm install
cp .env.example .env.local   # ids do Entra ID
npm run build:server
SQL_USER=… SQL_PASSWORD=… npm start   # API em http://localhost:8080
npm run dev                           # Vite; /api vai por proxy para a porta 8080
```

O Azure SQL costuma aceitar conexões só da rede do Azure; sem acesso local ao banco, a API responde 503 e o teste é feito no ambiente publicado.

| Script | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento Vite |
| `npm run build` | Build de produção do frontend em `dist/` |
| `npm run build:server` | Build do servidor em `dist-server/` |
| `npm start` | Sobe o servidor (`dist-server/index.mjs`) |
| `npm test` | Testes (`tests/*.test.ts`) |
| `npm run typecheck` | Checagem de tipos (`tsc`) |
| `npm run lint` | ESLint |
| `npm run check` | typecheck + build de verificação + lint + testes |

## Build e deploy

```bash
docker build -t nps-ie-workbench .
docker run -p 8080:8080 -e SQL_USER=… -e SQL_PASSWORD=… nps-ie-workbench
```

Variáveis de ambiente do contêiner:

| Variável | Obrigatória | Padrão |
|---|---|---|
| `SQL_USER` | sim | — |
| `SQL_PASSWORD` | sim (**segredo**) | — |
| `SQL_SERVER` | não | `nxtusnc-ea-app.database.windows.net` |
| `SQL_DATABASE` | não | `nps-ie-workbench-0e4c29` |
| `AZURE_AD_CLIENT_ID` / `AZURE_AD_TENANT_ID` | não | ids do App Registration do Catalyst |
| `PORT` | não | `8080` |
| `VIDEO_AI_ENDPOINT`, `VIDEO_AI_KEY` (**segredo**) e `VIDEO_AI_MODEL` (AI Gateway da empresa, formato OpenAI) ou `VIDEO_AI_DEPLOYMENT` (+ `VIDEO_AI_API_VERSION`, Azure OpenAI direto) | não | Análise de vídeo do Yamazumi. Sem elas, a função fica desligada. Veja [docs/ALTERACOES-WCT.md](docs/ALTERACOES-WCT.md). |

O build da imagem roda os testes antes do `vite build`. Para outro App Registration, passe `--build-arg VITE_AZURE_AD_CLIENT_ID=… --build-arg VITE_AZURE_AD_TENANT_ID=…`.

## Segurança

- Dependências sem CVE conhecida no último scan; o lockfile é o `package-lock.json`.
- Servidor com `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` e HSTS em todas as respostas.
- API: toda chamada exige ID token válido do tenant; SQL só com parâmetros; filtros limitados a `Coluna eq 'valor'` em colunas conhecidas; tamanho de corpo limitado; senha do banco só por variável de ambiente (segredo).
- Dados vindos da API são tratados como não confiáveis: renderizados como texto, links passam por `safeUrl()`.
- Os endpoints `__dev/*` existem só no servidor de desenvolvimento (não entram no build) e aceitam apenas requisições de mesma origem.

## Documentação relacionada

- [NOTA-PARA-TI.md](NOTA-PARA-TI.md): notas de entrega, lista `Plantas-048bfb` no SharePoint e migração de dados.
- [COMPARACAO-GEAR.md](COMPARACAO-GEAR.md): comparação do estudo Gear SD092 com o Excel de origem.
- [docs/design/dashboard-time-zone.md](docs/design/dashboard-time-zone.md): fuso horário nos dashboards.
- [docs/APP-BUILDER-TEMPLATE.md](docs/APP-BUILDER-TEMPLATE.md): README original do template do App Builder.
- [AGENTS.md](AGENTS.md): regras do template para agentes de código.
