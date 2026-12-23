# NPS/IE Workbench: resumo desta atualização para o TI

Base: o código que o TI publicou (zip de 21/12). Todas as mudanças foram feitas dentro dos arquivos do app. **Não mudaram:** `server/` (nenhum arquivo), login (MSAL), `Dockerfile`, `package.json`, `package-lock.json`, `vite.config.ts`, `eslint.config.js`, `tsconfig*`. Nenhuma biblioteca nova.

## 1. O que o TI precisa fazer

1. Publicar como das outras vezes (`npm ci`, `npx tsc -p tsconfig.app.json --noEmit`, `npx vite build`, imagem).
2. **Tabela nova `FluxoPlanta`** (ligações do fluxograma da planta, no Master data). **Não é preciso criá-la à mão**: o servidor a cria sozinho na primeira subida (`ensureSchema`, a partir de `src/lib/data-schema.ts`). Se a conta do banco não puder criar tabelas, rode `docs/sql/FluxoPlanta.sql` (pode rodar mais de uma vez).
3. Análise de vídeo com IA: configuração e decisão do TI (seção própria em `docs/ALTERACOES-WCT.md`). Sem isso configurado o recurso não aparece como disponível; o resto do app não depende dele.
4. Fazer o roteiro de teste da seção 5 no ambiente real (Azure SQL). Tudo abaixo foi verificado em prévia com dados de exemplo e testes automáticos, **não** no servidor real.

Nada de configuração nova (variáveis, permissões de API, App Registration).

## 2. O que mudou para o usuário

- **WIP Buffer:** "Modelo" virou "Família" em todo o app; cada etapa pode ser **máquina ou célula inteira**; fluxograma do processo; os cálculos de buffer **não mudaram** (ver seção 4).
- **Yamazumi / WCT:** aba WCT (linha do tempo por operador, com tempo de máquina separado), importar e exportar a tabela WCT Excel da Nexteer (modelo 07-1-5-F53), revisões com status e comparação visual, copiar cenário como base, visão da planta, busca, PDF.
- **Master data (Cadastros):** só **Células, Famílias e Máquinas** (a "Linha" saiu de todo o app; registros antigos continuam no banco, apenas não aparecem; a coluna `Linha` do Yamazumi fica vazia nos cenários novos). Novo **fluxograma da planta** (células e máquinas, compartilhada x dedicada, ligações com famílias, criar estudo já preenchido). Ligações desenhadas à mão são **compartilhadas** (tabela `FluxoPlanta`). **Carga em massa por Excel**, só administrador (modelo com 5 abas e listas suspensas: Células, Famílias, Máquinas, Fluxo de células e Fluxo de máquinas; o fluxo liga célula→célula ou máquina→máquina, sem família (a família de cada ligação é escolhida no fluxograma do app), e grava em `FluxoPlanta`; há também "baixar com os dados atuais"). **Dados de demonstração (nome começa com DEMO) nunca entram no Master data.**
- Textos em inglês e português revisados nas telas principais.

## 3. Arquivos

**Novos (36):** `docs/sql/FluxoPlanta.sql`; `generated/models/FluxoPlanta_048bfbModel.ts`; `generated/services/FluxoPlanta_048bfbService.ts`; `src/assets/wct-template.xlsm`; `src/components/print-pdf.tsx`; `src/lib/` demo-name, flow-layout, master-bulk, plant-flow-graph, plant-flow, plant-links-store, plant-links, plant-tree, wct-excel-export, wct-excel-import, wct-stations, wct-template, xlsx-read, yamazumi-overview, yamazumi-revisions, zip-write; `src/pages/` cadastros-bulk, cadastros-flowchart, dimensionamento-flowchart, yamazumi-compare, yamazumi-new, yamazumi-overview, yamazumi-stations, yamazumi-wct-export, yamazumi-wct-import; `tests/` flow-layout, master-bulk, plant-flow, revisions, wct-excel-export, wct-excel-import.

**Alterados (28):** `docs/ALTERACOES-WCT.md`; `generated/dataSources.ts`, `generated/index.ts`, `ms.config.json` (só a entrada da tabela nova); `src/lib/` buffer-engine, cells, data-schema (só a tabela nova), dictionary-sync, dictionary, flow-campaign, flow-engine, flow-recommend, scenario-store, translate-en, yamazumi-demo, yamazumi-domain, yamazumi-import, yamazumi-wct; `src/pages/` analysis-views, cadastros, dimensionamento, home, launcher, yamazumi-cenario, yamazumi-video, yamazumi-wct, yamazumi; `tests/yamazumi.test.ts`.

Detalhe de cada mudança: `docs/ALTERACOES-WCT.md`.

## 4. Verificações feitas

- `tsc`: sem erros além dos de `msal`/`auth-config`, que só aparecem sem as dependências de autenticação instaladas nesta máquina. ESLint: sem erros.
- Testes (por script, motor puro): buffer 70, layout do fluxograma 32, revisões 69, Yamazumi 51, importar WCT 51, exportar WCT 71, vídeo 32, fluxograma da planta 93, carga em massa 88, CSV 11, autorização do servidor 24. O teste `server-sql` precisa do pacote `mssql` e não foi executado aqui.
- **Cálculos de buffer iguais ao original do TI:** a planilha da jaqueta e 400 cenários aleatórios deram os mesmos números no motor original e no atual (401 cenários idênticos, cerca de 500 mil valores comparados). Os arquivos do motor diferem do original só em textos (modelo → família).
- Prévia (dados simulados, português e inglês): telas principais, perfis de acesso (visualizador, editor, responsável, admin), carga em massa com planilha real, ligações compartilhadas.

**Não verificado:** servidor real e Azure SQL; abrir no Excel desktop uma planilha exportada do WCT; análise de vídeo com o provedor de IA.

## 5. Roteiro de teste no ambiente real

1. Entrar como administrador; abrir **Master data**. Devem existir só as abas Células, Famílias e Máquinas.
2. **Fluxograma:** botão Conectar, ligar duas células, atualizar a página (F5): a ligação continua. Entrar com outro usuário editor da mesma planta: ele vê a mesma ligação. Entrar como visualizador: vê, mas não tem o botão Conectar.
3. **Carga em massa:** Bulk upload, baixar o modelo, preencher 3 linhas (uma célula, uma família, uma máquina com célula, OEE e troca) e, nas abas de fluxo, uma ligação entre duas células e uma entre duas máquinas, enviar. Depois, "Baixar com os dados atuais" e reenviar sem mexer: tudo deve aparecer como "Already there". Conferir na lista e no fluxograma (as setas aparecem nas visões Cells e Machines). Enviar o mesmo arquivo de novo: tudo aparece como "Already there". Como editor (não admin): o botão não aparece.
4. **WIP Buffer:** abrir o estudo Gear SD092 e a Jaqueta (criados pelo app na planta 89) e conferir os resultados; criar um estudo com uma etapa que seja célula inteira.
5. **Yamazumi:** criar cenário, aba WCT, **importar** a tabela Excel WCT (modelo 07-1-5-F53) e **exportar** de volta (abrir no Excel), criar revisão, comparar, aprovar (só responsável ou admin), copiar como base.
6. Salvar um estudo ou cenário e conferir que nada com nome DEMO aparece nos Cadastros.

## 6. Pontos de atenção

- Estudos Jaqueta e Gear SD092 da planta 89 continuam sendo criados pelo app (regra já existente, ver `NOTA-PARA-TI.md`).
- Quem já tinha ligações do fluxograma salvas só no navegador vê o aviso para compartilhá-las (uma vez).
- O arquivo `src/assets/wct-template.xlsm` é o modelo oficial em branco da tabela WCT, publicado como arquivo à parte e baixado só quando alguém clica.