# NPS/IE Workbench: nota de entrega para o TI

Versão: código-fonte do app SharePoint (React + Vite + `@microsoft/managed-apps`), com Divisão, plantas editáveis e acessos por divisão.

## O que mudou nesta versão

1. **Divisão → Planta.** O app tem 28 plantas em 4 divisões: APAC, EMEASA, US e Mexico. A escolha é em duas etapas (Divisão, depois Planta já filtrada) em:
   - tela de entrada;
   - seletor do topo;
   - parâmetros do estudo de buffer.

   Quem só tem plantas de uma divisão não vê o seletor de Divisão. Nomes no formato `89/Porto Alegre`.
2. **Acessos por divisão.** Em *Users and access*, as plantas aparecem agrupadas por divisão. Cada divisão tem a caixa "whole division", que marca ou desmarca todas as plantas dela. Dá para combinar divisões inteiras com plantas avulsas de outras divisões.
3. **Administração de divisões e plantas** (só Admin): *Master data → Divisions and plants*. Permite adicionar planta, criar divisão (digitando um nome novo), editar nome ou divisão, desativar (esconde, mantém os dados) e excluir (só remove da lista; estudos e cadastros ficam guardados). O número da planta não pode ser alterado, porque estudos, cenários e acessos se ligam a ele.
4. **Owner e Admin fixos.** `enzo.londero@nexteer.com` e `lucas.flor@nexteer.com` são Admin de todas as plantas e Owner, definido no código (`OWNERS` em `src/lib/access.ts`). Ninguém consegue rebaixar, editar ou remover esse acesso pela tela, nem apagando a linha na lista Acessos. Em uma instalação nova, a lista Acessos vazia deixa só essas pessoas com acesso. A lista vale para a tela (`OWNERS`) e para o servidor (`OWNER_EMAILS` em `src/lib/data-schema.ts`); mantenha as duas iguais.

5. **Novo dimensionamento simplificado.** O diálogo pede só Nome e Descrição. A planta é a ativa no menu e o ponto de partida é sempre em branco (sem exemplo e sem botão "usar dados da planilha v3"). As **células e linhas envolvidas** são escolhidas dentro do estudo, na aba Parameters, em vários itens: a lista vem do Master data e aceita texto novo. Os itens ficam na mesma coluna `Celula` do SharePoint, separados por vírgula, então não há coluna nova. Busca de uso, renomear e juntar cadastros já entendem a lista.
6. **Abre na última planta usada.** A tela de entrada (Divisão e planta) só aparece na primeira vez, quando o navegador ainda não tem planta lembrada.
7. **Estudos da planta 89 criados pelo app.** Ao abrir o app, quem edita a planta 89 faz o app criar sozinho, uma vez por sessão:
   - **Jaqueta** (chave `jaqueta-v3`) e **Gear SD092** (chave `gear-sd092`), com as máquinas, modelos e células deles no Master data;
   - só se a planta ainda não tem estudo com a mesma chave, o mesmo nome ou a mesma célula, então não duplica;
   - o Master data só é preenchido se a planta 89 ainda não tem nenhum cadastro;
   - código em `src/lib/plant89-data.ts` e `src/lib/plant89-seed.ts`.

   **Cuidado:** se alguém excluir um desses estudos, ele volta na próxima sessão (a regra de "já existe" olha a lista). Para parar de vez, remova a chamada `usePlant89Seed` em `src/components/app-shell.tsx`.

   **Premissas, para conferir com quem conhece a célula:**
   - **Jaqueta** reconstruída a partir da planilha v3 e da tela que existia (SD224B no F1H, SD217 com OEE 90%), com a demanda real por dia (1281 / 400 / 450 / 150 / 150). As horas por dia (20,4 h) são estimadas: reproduzem as cargas por máquina da tela (MF281 86%, SD217 97%). Resultado do app: 22 caixas e ciclo de 12,7 h, contra 21 caixas e 12,9 h na tela original. Confirme as horas por dia em *Parameters*. Se já houver o estudo original salvo no SharePoint, o app o mantém e **não cria** este.
   - **Gear SD092**: todas as entradas vêm do Excel `Buffer Simulator SD092`; os resultados são calculados pelo app. A demanda do 281 (1.735,7 pç/dia) e as 22,5 h/dia são premissas, porque o Excel não as traz. O F1H fica sem demanda diária. O comparativo com o Excel está em `COMPARACAO-GEAR.md`.

## Obrigatório antes de usar: criar a lista "Plantas" no SharePoint

No mesmo site SharePoint das outras listas do app, crie a lista **`Plantas-048bfb`** com estas colunas (nomes internos exatos):

| Coluna | Tipo |
|---|---|
| `Title` | Texto, já existe (guarda o número da planta, ex. `89`) |
| `Nome` | Uma linha de texto |
| `Divisao` | Uma linha de texto |
| `Ativo` | Sim/Não |

O vínculo já está em `ms.config.json` (`plantas_048bfb` → `Plantas-048bfb`) e em `generated/` (arquivos `Plantas_048bfb*`).

**Primeiro uso:** entre como Admin em *Master data → Divisions and plants* e clique em **Load the default list**. Isso grava as 28 plantas. Enquanto a lista estiver vazia ou indisponível, o app usa a mesma lista embutida em `src/lib/plants.ts` (só leitura).

**Atenção:** os arquivos `generated/*/Plantas_048bfb*` e a entrada `plantas_048bfb` em `generated/dataSources.ts` foram criados a mão, copiando o padrão da lista Acessos, porque a ferramenta de geração não estava disponível. Se a plataforma regenerar `generated/` ao ligar a lista, o resultado equivalente pode substituí-los.

## Dados da planta 89

Estudos, cenários Yamazumi e Master data se ligam à planta só pelo código (`89`), e nada neles foi alterado. Se o app for publicado sobre as mesmas listas SharePoint de hoje, os dados da 89 continuam como estão.

Se for publicado sobre listas novas, é preciso importar os dados. Os exports CSV recebidos (`Yamazumi-048bfb.csv`, `Cadastros-048bfb.csv`) **não estão completos**:

- falta a coluna `Title` (nomes de linhas, células, modelos e máquinas);
- falta a coluna `Dados` do Yamazumi (os elementos de trabalho de cada cenário);
- não vieram as listas Dimensionamentos, Modelos, Maquinas, Etapas, Fluxo, TemposCiclo e Setups.

Para migrar, exporte as listas completas, com todas as colunas.

## Como gerar e conferir

```
npm install
npx tsc -p tsconfig.app.json --noEmit
npx vite build
```

`tsc` sem erros; ESLint sem erros; `vite build` concluído.

**Não foi verificado:** o app não foi aberto no navegador com SharePoint conectado (a conexão só existe no ambiente publicado). Faça um teste visual dos fluxos acima depois de publicar.

## Fora desta versão

- Filtro e etiqueta de divisão nas listas de estudos e cenários.
- Ciclo de aprovação do Yamazumi (Rascunho → Em revisão → Aprovado → Obsoleto), ligação do Yamazumi ao Buffer, tradução das telas novas e exportação para PDF/Excel.

## Ajustes para a avaliação do Catalyst

1. **Login obrigatório com Microsoft Entra ID (MSAL).** O app inteiro fica atrás de `<AuthGate>` (`src/components/auth-gate.tsx`, configuração em `src/lib/auth-config.ts`). Nada renderiza antes do login. Há botão **Sair** no topo.
   - Crie um App Registration do tipo **Single-page application** com o redirect URI do app publicado.
   - Defina na build (variáveis Vite, veja `.env.example`): `VITE_AZURE_AD_CLIENT_ID`, `VITE_AZURE_AD_TENANT_ID` e, opcionalmente, `VITE_AZURE_AD_REDIRECT_URI` (padrão: a origem da página).
   - Sem client id e tenant id válidos, o app mostra "Sign-in is not configured" e fica bloqueado.
2. **Dependências com CVE atualizadas:** `react-router-dom`/`react-router` 7.18.7, `dompurify` 3.5.1 (via `overrides`) e `xlsx` 0.20.3 (pacote oficial da SheetJS em `cdn.sheetjs.com`, o npm parou na 0.18.5). O `bun.lock` foi removido; o lockfile é o `package-lock.json`.
3. **Dockerfile** (build Node 22 + nginx sem root na porta 8080, `/healthz`), `nginx.conf` e `.dockerignore`. Os ids do Entra ID entram como `--build-arg`.
4. **Correções de código apontadas pelo scan:** regex fixas em `aether-sdk-sqlfix.ts`; leitura de caminho sem acesso a protótipo em `src/lib/dashboard-charts.ts`; logs com string de formato constante; endpoints de diagnóstico do servidor de dev (`vite-dev-reload.ts`) sem CORS `*`, só mesma origem, só POST JSON e com validação do registro.

### Enxugamento do template (segunda rodada)

- Componentes do template que o app não usa (kit de dashboard, visualizador 3D, mapa, PDF, assinatura, câmera, código de barras, Markdown, chat de IA e 29 componentes `ui/`) saíram do projeto. Estão guardados em `../nps-ie-workbench-backup-template`.
- Saíram 18 bibliotecas sem uso (`three`, `leaflet`, `jspdf`, `html2canvas-pro`, `unpdf`, `xlsx`, `react-markdown`, `remark-gfm`, `react-webcam`, `@zxing/library`, `signature_pad`, `cmdk`, `date-fns`, `react-day-picker`, `@tanstack/react-table`, `@dnd-kit/*`). O pacote `radix-ui` foi trocado pelas 9 primitivas que o app usa. Bibliotecas de produção no lock: de cerca de 287 para 106.
- ESLint sem erros nem avisos.

### Dados pelo Microsoft Graph (versão para Azure/Catalyst)

Fora do Power Apps o conector do Power Platform não existe, e o app parava em "Could not check your access". Agora as listas do SharePoint e o perfil do usuário são acessados pelo **Microsoft Graph**, com o login do próprio usuário (`src/lib/graph/`). As telas e os arquivos de `generated/` não mudaram.

- **App Registration** `catalyst-nps-ie-workbench` → *API permissions* → Microsoft Graph → *Delegated*: `User.Read`, `User.ReadBasic.All`, `Sites.ReadWrite.All`. Se o tenant exigir, peça *Grant admin consent* a um administrador.
- Site padrão: `https://nexteerautomotive.sharepoint.com/sites/dimensionamento-de-buffer-wip-048bfb-e2e958` (troque com `VITE_SHAREPOINT_SITE_URL` no build).
- Cada usuário precisa de acesso de leitura/edição a esse site do SharePoint, como já precisava no Power Apps.
- Recomendado: indexar as colunas usadas em filtros (`Planta`, `Chave`, `ChaveDimensionamento`) nas listas, para que os filtros funcionem quando as listas passarem de 5.000 itens.

### Azure SQL e backend próprio (substitui a versão Graph)

A versão Graph dependia de consentimento de administrador (`Sites.ReadWrite.All`), que não foi liberado. Agora o app tem **backend próprio** (`server/`, Node no mesmo contêiner) e grava no **Azure SQL** provisionado pelo Catalyst. O cliente Graph foi para `../nps-ie-workbench-backup-template`.

- **Login:** só `openid profile email` (sem consentimento de administrador). A API confere o ID token do Entra ID. As permissões do Microsoft Graph no App Registration podem ser removidas.
- **Banco:** `nxtusnc-ea-app.database.windows.net` / `nps-ie-workbench-0e4c29`. As tabelas são criadas pelo próprio servidor na primeira subida (`src/lib/data-schema.ts`), com colunas de auditoria (criado/modificado por e em).
- **Variáveis do contêiner no deploy:** `SQL_USER=u16f362401c4a1b2f` e `SQL_PASSWORD` como **segredo** (valor do Key Vault, nunca no código). `SQL_SERVER` e `SQL_DATABASE` já têm padrão. Porta 8080; modo "My app integrates Entra itself".
- **Autorização no servidor:** as regras de papel e planta (`server/authz.ts`) valem na API, não só na tela. O proprietário (`OWNER_EMAILS`) é sempre admin.
- **Migração dos dados:** em cada lista do SharePoint, *Exportar → Exportar para CSV*. No app, como admin, **Importar dados** → escolha a tabela e o arquivo, confira a correspondência de colunas e importe. Ordem sugerida: Plantas, Acessos, Cadastros, Dimensionamentos e depois as demais. Marque "substituir" para não duplicar ao repetir.
- O banco começa vazio: no primeiro acesso só os proprietários (Enzo e Lucas) entram. Ele importa a tabela Acessos (ou cadastra os usuários) para liberar os demais.
