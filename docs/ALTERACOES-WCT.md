# Nova aba WCT no Yamazumi: nota para o TI

Esta nota vem **somando** à `ALTERACOES-BUFFER.md` (as 8 alterações do buffer continuam no zip). **Nenhuma dependência nova, nenhuma tabela nova, nenhuma mudança no login ou no `data-schema`.** O cenário já é gravado como JSON no campo `Dados` (`yamazumi-store.ts`), e o único dado novo é um campo opcional dentro desse JSON. **Única mudança no servidor (pedida pelo usuário): duas rotas novas para a análise automática de vídeo, descritas na seção "Análise automática de vídeo" abaixo. Sem a configuração do serviço de IA, elas ficam desligadas e o resto do app não muda.**

## O que é

Uma aba **WCT** (Work Combination Table) dentro da tela de cenário do Yamazumi, calculada com os mesmos dados do gráfico Yamazumi. Mostra **todos os operadores, um abaixo do outro** (ou só um, pelo seletor), para um modelo por vez, no estilo do modelo em Excel: cabeçalho (processo, célula, modelo, takt, CT máximo do operador, CT alvo), uma faixa por operador (ciclo, carga, folga ou excesso sobre o takt), tabela (nº, máquina/estação, elemento, tipo, colunas manual/máquina/caminhada/espera, relógio) e, ao lado, as barras no tempo com grade e a linha de takt. Todos os operadores usam a mesma escala. **Edição rápida:** tocar numa barra ou linha abre um painel fixo no pé da aba com o elemento (nome, tipo, categoria, máquina/estação, operador, tempo com −1/+1 s, mover para antes/depois, remover); o gráfico atualiza na hora e vale o desfazer (Ctrl+Z). Só edita se o cenário for rascunho com permissão de edição; nos outros casos só a troca de operador, como simulação (igual à tabela de elementos). Na visão de mix ponderado o tempo não é editável (é calculado). Sem mudança de dados: usa os mesmos campos do cenário. No fim da aba há o gráfico **"Balanceamento dos operadores por máquina / estação"**: uma barra empilhada por operador (tempo manual + caminhada + espera em cada máquina/estação, até ~20 máquinas), com a linha de takt; o tempo de máquina rodando não entra.

Regras:
- Manual, caminhada e espera avançam o relógio do operador.
- Elemento **Máquina** começa quando o elemento anterior do mesmo operador termina e roda em paralelo (não entra no ciclo do operador). Espera só existe se o usuário inserir um elemento "Wait".
- A barra de máquina que passa do takt continua a partir do início do ciclo.
- Takt = CT alvo do cenário; sem CT alvo, usa o maior ciclo de operador.
- Aviso quando o ciclo do operador é maior que o takt.

Novo campo opcional **"Máquina / Estação"** em cada elemento de trabalho (lista de sugestões = máquinas ativas do cadastro da planta; aceita digitar outro nome). O novo elemento herda o valor do elemento anterior do mesmo operador.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `src/lib/yamazumi-wct.ts` | **Novo.** Cálculo puro da linha do tempo (sem tela, sem acesso a dados). |
| `src/pages/yamazumi-wct.tsx` | **Novo.** Tela da aba WCT (só componentes que já existem em `@/components/ui`). |
| `src/pages/yamazumi-video.tsx` | **Novo.** Aba **"Video"**: a pessoa escolhe um arquivo de vídeo do próprio computador e clica **"Analyze video"**; o app cria sozinho a lista de elementos de um ciclo (ver seção abaixo), que a pessoa edita e adiciona ao cenário (operador e modelo à escolha; só grava ao clicar em Salvar). Alternativa sem IA: marcar o fim de cada elemento à mão num `<video>` local. Usa um `<canvas>` escondido marcado `data-aether-canvas-purpose="non-drawing"` só para ler os quadros. |
| `src/lib/yamazumi-video-ai.ts` | **Novo.** Contrato do pedido, prompt do modelo de visão, validação do pedido e leitura/validação da resposta (sem dependência de navegador nem de Node). |
| `src/lib/seen-names.ts` | **Novo.** Pequeno hook que guarda, enquanto a tela está aberta, os nomes de máquina já usados (inclusive os ainda fora dos Cadastros), para não sumirem da lista de escolha ao serem retirados de uma linha. |
| `src/lib/video-frames.ts` | **Novo.** Tira até 60 quadros do vídeo no navegador (JPEG ~512 px). |
| `server/video-ai.ts` | **Novo.** Chama o Azure OpenAI (chat completions com imagens), com limite de 10 análises por hora por usuário, tempo limite de 150 s, sem gravar nada. |
| `server/api.ts` | `GET /api/yamazumi/video-status` e `POST /api/yamazumi/video-analyze` (corpo até 16 MB; mesma autenticação das outras rotas); o `catch` final passou a repassar também 429, 501 e 502. |
| `server/config.ts` | Bloco `videoAi` com as variáveis abaixo (todas opcionais). |
| `src/lib/yamazumi-demo.ts` | Mais um cenário de demonstração ("DEMO SD77A / SD77B (video study)", prefixo DEMO, removível pelo botão existente) e o campo máquina/estação nas linhas de demonstração. |
| `src/lib/yamazumi-import.ts` | **Novo.** Leitura de um CSV de elementos de trabalho (função pura, sem dependência nova): colunas Operador, Elemento, Tipo, Categoria, Máquina / Estação e Tempo (ou uma coluna por nome de modelo); aceita `;` `,` ou tab, vírgula decimal e cabeçalhos em português ou inglês; cria os operadores que não existirem. |
| `src/lib/yamazumi-domain.ts` | Campo opcional `machine?: string` em `WorkElement` e `ViewElement`; `parseData` e `analyzeScenario` passam o campo adiante. |
| `src/pages/yamazumi-cenario.tsx` | Abas "Yamazumi / WCT" (conteúdo anterior fica na aba Yamazumi, sem alteração); coluna "Machine / Station" na tabela de elementos; botões **"Import elements (CSV)"** e **"CSV template"** ao lado de "Add element" (lê o arquivo no navegador, acrescenta os elementos ao cenário aberto e **não grava até clicar em Salvar**; sem upload para servidor). |
| `src/lib/translate-en.ts` | Traduções PT dos textos novos. |
| `tests/yamazumi.test.ts` | 22 verificações novas do WCT e da importação (39 ok, 0 falha no total do arquivo). |
| `tests/video-ai.test.ts` | **Novo.** 28 verificações da análise de vídeo com provedor simulado (pedido, resposta, erros, limite por hora, instantes dos quadros). |

Cenários já salvos continuam abrindo normalmente (sem o campo, a coluna aparece vazia).

## Verificação feita

- `tsc`: sem erros nos arquivos alterados (só os pacotes `@azure/msal-*`, ausentes na minha máquina).
- ESLint em todos os arquivos tocados (incl. `server/`): sem erros.
- `tests/yamazumi.test.ts`: 39 verificações ok, 0 falhas.
- `tests/video-ai.test.ts`: 28 verificações ok, 0 falhas.
- Prévia em navegador com conector simulado, em inglês e português: aba WCT, máquina que dá a volta no takt, coluna de máquina na tabela; aba Vídeo com um vídeo real de 2:36 (60 quadros extraídos, ~2 MB de corpo, lista de 6 elementos preenchida) e mensagem de "não configurado".

**Não testado:** contra o servidor real e o Azure SQL, nem com o login Microsoft. **Não testado com um serviço de IA de verdade**: na prévia e nos testes a resposta do modelo é simulada, e nenhum quadro de vídeo foi enviado a nenhum serviço externo. A qualidade dos elementos que o modelo devolve (nomes, tipos, tempos de ±1–2 s) só dá para avaliar depois de configurar o serviço.

## Fica para depois

Exportar um cenário já preenchido para o modelo Excel (o app só baixa o modelo em branco e importa a tabela preenchida; ver a seção abaixo).

## Máquina / Estação ligada aos Cadastros e tempo de máquina separado

- **Máquinas do sistema:** o campo agora é uma **lista de escolha** (componente novo `src/components/name-picker.tsx`, um `<select>` nativo; a opção "Other (type a name)…" abre um campo de texto para um nome novo; o mesmo componente é usado no campo **Cell** de "New scenario" em `yamazumi.tsx`, que antes era uma caixa de texto com sugestões). A lista do campo "Máquina / Estação" vem dos Cadastros da planta (máquinas ativas **só da(s) célula(s) do cenário**, pelo campo Pai da máquina; nomes novos usados no cenário entram no fim; se o cenário não tem célula, mostra todas). Nomes usados nos elementos que ainda **não existem** nos Cadastros aparecem num aviso no topo do cenário ("Not in Master data yet") com o botão **"Add to Master data"** (quem pode editar na planta); ao **Salvar** o cenário eles também entram sozinhos nos Cadastros (tipo máquina, com a célula como "pai"), como já acontecia com célula e modelo. Usa `ensureInDictionary` existente. Mudança em `yamazumi-cenario.tsx`.
- **Tempo do operador x tempo de máquina:** continuam sendo linhas separadas (Manual para o que o operador faz, Machine para a rodada automática, que não entra no ciclo do operador). Novo botão **"Machine time"** em cada linha da tabela de elementos **e na lista de elementos da aba Vídeo**: cria logo abaixo a linha Machine com a mesma máquina/estação e leva o foco ao campo de tempo (vazio até a pessoa preencher; nenhum número é inventado). Linhas Machine ficam com fundo verde-claro.
- **Análise de vídeo:** o prompt agora pede essa separação (elemento Manual + elemento Machine logo depois, mesma estação). Se o tempo da rodada automática não aparece no vídeo, a linha Machine vem com tempo vazio para preencher, e o app avisa quantas faltam. Mudança em `yamazumi-video-ai.ts`; testes em `tests/video-ai.test.ts` (32 ok).- **"Importar dos estudos" nos Cadastros:** botão novo em Master data (`cadastros.tsx` + `src/lib/dictionary-sync.ts`, novo) que acrescenta aos Cadastros da planta o que os estudos do WIP Buffer e os cenários do Yamazumi já usam e ainda não está lá (linhas, células, modelos e máquinas; por nome, sem duplicar). Para quem pode editar a planta. `dictionary.ts` só passou a exportar `plantRefs`/`PlantRefs`.
- **Aviso também na aba Vídeo:** máquinas da lista gerada que não estão nos Cadastros aparecem num aviso antes de "Add to scenario".
- **Demo:** os dados de demonstração (botão existente) **não entram mais nos Cadastros**: o gerador só cria cenários; linhas, células, modelos e máquinas "DEMO…" ficam só dentro desses cenários. Nomes "DEMO…" também são ignorados pelo aviso "Not in Master data yet", pelo cadastro automático ao salvar e pelo "Import from studies". Quem já gerou demonstração antes tem itens DEMO nos Cadastros: o botão "Remove demo data" apaga cenários e itens DEMO.
## Análise automática de vídeo: o que o TI precisa decidir e configurar

Como funciona: no navegador, o app tira até 60 quadros do vídeo escolhido (o arquivo em si nunca sai do computador) e envia **só esses quadros** (JPEG pequeno, ~2 MB no total) para `POST /api/yamazumi/video-analyze`. O servidor valida o pedido (formato, no máximo 80 quadros, 16 MB), chama o modelo de visão e devolve os elementos de um ciclo (nome, tipo Manual/Machine/Walk/Wait, categoria VA/NNVA/NVA, máquina/estação, início e fim). O app mostra a lista **editável**; nada é gravado até a pessoa clicar em Salvar. O servidor não guarda quadros nem respostas; só registra no log o código de erro do serviço.

**Decisão de segurança (precisa de aprovação do TI/segurança antes de ligar):** os quadros mostram operadores. O prompt manda descrever só o trabalho (sem identificar pessoas), mas as imagens são enviadas ao serviço configurado. Recomenda-se um recurso **Azure OpenAI da própria Nexteer** (dados dentro do tenant, sem treino com os dados), nunca um serviço público.

Variáveis de ambiente (todas opcionais; sem elas o botão fica desligado e o app avisa o usuário):

| Variável | Para que serve |
|---|---|
| `VIDEO_AI_ENDPOINT` | Endereço do recurso Azure OpenAI, ex.: `https://<recurso>.openai.azure.com` |
| `VIDEO_AI_KEY` | Chave do recurso (usar Key Vault, como as de SQL) |
| `VIDEO_AI_DEPLOYMENT` | Nome da implantação de um modelo com visão (ex.: GPT-4o) |
| `VIDEO_AI_API_VERSION` | Opcional; padrão `2024-10-21` |

Permissão: `POST /api/yamazumi/video-analyze` só aceita administradores e quem edita alguma planta (editor ou responsável); visualizador e usuário sem acesso recebem 403, porque a chamada à IA tem custo.

Pontos de atenção: o limite de 10 análises por hora por usuário fica na memória do processo (zera ao reiniciar e não é compartilhado entre instâncias); o corpo de 16 MB é lido na memória; se houver proxy na frente, ele precisa aceitar corpos desse tamanho em `/api/`.

## Importar o WCT direto da tabela Excel da Nexteer (modelo 07-1-5-F53)

O usuário preenche a tabela SWC oficial e importa no app. **Sem servidor, banco, login ou `package.json` alterados, e sem dependência nova**: o `.xlsx`/`.xlsm` é lido no navegador (a biblioteca `xlsx` não está no `package.json` do projeto e tem falha de segurança conhecida, então não foi usada).

**Como funciona**
- **Yamazumi > "Import WCT (Excel)"**: escolhe o arquivo; o app mostra o resumo (operadores, elementos, estações, ciclo de cada operador, avisos) e pede nome do cenário, **célula** (lista do Master data ou nova), **modelo** (começa com o Project ou o Process Name do arquivo) e descrição. Cria o cenário em **rascunho** com os operadores "Op 1…Op N". Célula e modelo entram no Master data (quem pode editar a planta), como no "New scenario".
- **Dentro de um cenário**: o botão de importar elementos aceita também `.xlsx`/`.xlsm` (entram no fim, no primeiro modelo, juntando aos operadores de mesmo nome; nada é gravado até clicar em Salvar).
- **"WCT Excel template"** (nos dois lugares) baixa o modelo oficial em branco `07-1-5-F53 WCT.xlsm`.
- **O que é lido:** Process Name, Project, Takt/Design CT (só se foi **digitado**; se é fórmula, o valor é ignorado), Machine No., descrição, Type (Manual / Machine / Walk / Wait) e as **leituras J a S** (média). Uma linha em branco separa um operador do próximo, como no Excel; uma linha de texto sem tipo e sem tempo no começo do bloco vira o título do operador (vai para a descrição). Para quando encontra "Non-cyclic Work Elements" ou "Total Times". Abas com "Example" no nome não são importadas. As colunas são achadas pelos títulos da linha 9, então servem as abas STD e NO STD.
- **Os totais do Excel não são usados**: tudo é recalculado a partir das leituras. Se uma linha tem leituras mas as células de total (colunas U a X) estão vazias, o Excel não a soma; o app avisa quantas linhas são assim e as soma (num arquivo de teste de 11 operadores isso mudava o gargalo de 34 s para 37 s).
- **Categorias:** o Excel não tem VA/NNVA/NVA. Padrão: Manual e Máquina = VA; Caminhada e Espera = NVA (o app avisa para revisar).
- **Estações provisórias:** o Excel só traz o número da estação ("Machine No."). Elas entram como "Estação N" (ou "Station N" no app em inglês) com uma marca `machinePending` (campo **opcional dentro do JSON do cenário**, sem coluna nova). Enquanto pendentes: **não são cadastradas no Master data** (nem ao salvar, nem pelo "Import from studies"); aparece uma faixa amarela no cenário com o botão **"Define machines"** (escolhe a máquina da célula, ou digita uma nova, para cada estação; a troca vale para todos os elementos dela) e a lista de cenários mostra a etiqueta **"Pending machines"**. Trocar a máquina de uma linha à mão também tira a pendência dessa linha.
- **Arquivo protegido** por rótulo de confidencialidade (criptografado) não pode ser lido por nenhum programa fora do Office: o app reconhece e pede uma cópia sem proteção.
- **Segurança:** o arquivo não sobe para servidor; macros nunca são executadas (só o XML das células é lido); limites de 25 MB no arquivo e 80 MB por parte descompactada; o XML não é interpretado por `DOMParser` (leitor próprio, sem entidades externas).

**Arquivos**

| Arquivo | O que é |
|---|---|
| `src/lib/xlsx-read.ts` | **Novo.** Leitor de zip/XML mínimo (usa `DecompressionStream` do navegador: Chrome/Edge atuais, Firefox 113+, Safari 16.4+). Não lê `.xls` antigo. |
| `src/lib/wct-excel-import.ts` | **Novo.** Leitura da tabela SWC e montagem de operadores e elementos. |
| `src/lib/wct-stations.ts` | **Novo.** Funções puras das estações pendentes. |
| `src/lib/wct-template.ts` | **Novo.** Baixa o modelo em branco. |
| `src/assets/wct-template.xlsm` | **Novo, binário (1 MB, com macros).** Cópia sem proteção do `07-1-5-F53 WCT.xlsm`. O Vite o publica como arquivo à parte em `assets/` (o servidor já entrega tipos desconhecidos como `application/octet-stream`); só é baixado quando alguém clica. Se a política de vocês não aceita arquivo com macro no repositório, remova o arquivo e o botão. |
| `src/pages/yamazumi-wct-import.tsx` | **Novo.** Janela "Import WCT (Excel)". |
| `src/pages/yamazumi-stations.tsx` | **Novo.** Faixa e janela "Define machines". |
| `src/pages/yamazumi.tsx` | Botão "Import WCT (Excel)" e etiqueta "Pending machines" na lista. |
| `src/pages/yamazumi-cenario.tsx` | Importação de Excel no botão existente, faixa/janela de estações pendentes, pendência fora do cadastro automático e limpa ao trocar a máquina. |
| `src/lib/yamazumi-domain.ts` | Campo opcional `machinePending?: boolean` em `WorkElement` (e em `parseData`). |
| `src/lib/dictionary-sync.ts` | "Import from studies" ignora estações pendentes. |
| `src/lib/translate-en.ts` | Traduções PT. |
| `tests/wct-excel-import.test.ts` | **Novo.** 50 verificações (zip armazenado e comprimido, arquivo protegido, arquivo grande, leitura do SWC, avisos, takt digitado, abas Example, estações pendentes). Os arquivos de teste são montados no próprio teste. |
## Setas de tempo livre e "Operadores mínimos"

Só interface, sem mudança de banco, servidor ou dependência:

- **WCT (`yamazumi-wct.tsx`)**: nova linha "Tempo livre (takt − ciclo)" ao fim de cada operador, com uma seta de duas pontas do fim do ciclo até a linha de takt (tracejada vermelha; o texto diz "Livre" ou "Acima"). A mesma seta aparece no gráfico "Balanceamento dos operadores por máquina / estação" e na legenda.
- **Gráfico Yamazumi (`yamazumi-cenario.tsx`)**: seta vertical tracejada vermelha entre o topo de cada coluna e a linha do CT alvo, com o rótulo "Livre x s" quando há espaço. Só aparece com CT alvo definido.
- **Cartão "Operadores mínimos"**: o mínimo teórico (conteúdo de trabalho ÷ CT alvo, já calculado antes) ganhou cartão próprio ("Hoje N · −k possível" ou "+k necessário"). O cartão "CT alvo" passa a mostrar "Alvo atingido / não atingido".
- `translate-en.ts`: novas traduções.

## Aviso de divergência, ocupação das máquinas e perdas (Walk + Wait)

Só interface e cálculo no navegador, sem mudança de banco, servidor ou dependência:

- **Importação do Excel (`wct-excel-import.ts`, `yamazumi-wct-import.tsx`)**: lê também o "Max Operator CT" que o Excel mostrava e, se diferir 0,5 s ou mais do maior ciclo calculado pelas leituras, avisa no diálogo ("O Excel mostra… mas as leituras dão…"). O aviso das linhas sem total passou a listar os números das linhas do Excel (até 10).
- **WCT (`yamazumi-wct.ts`, `yamazumi-wct.tsx`)**: novo gráfico "Ocupação das máquinas" (tempo dos elementos de máquina ÷ takt, com a folga de cada máquina/estação; vermelho quando passa de 100%), campo "Caminhada + Espera" (soma de todos os operadores, em s e em % dos ciclos) e, em cada operador, o total de Walk + Wait com a % do ciclo dele.
- Testes novos em `tests/yamazumi.test.ts` e `tests/wct-excel-import.test.ts`; traduções em `translate-en.ts`.

## Revisões, status e comparação (workshop de melhoria)

Usa os campos que **já existem** no cenário (`Revisao` e `Linhagem`, e os status `rascunho / revisao / aprovado / obsoleto`). Sem mudança de banco, servidor, login ou dependência. O servidor já exigia líder da planta ou admin para gravar `aprovado`.

- **Nova revisão** (botão no cenário; `yamazumi-cenario.tsx`, `yamazumi-revisions.ts`): copia o cenário (inclusive as alterações simuladas na tela, quando ele é só leitura) para a Rev. N+1 em Rascunho, na mesma linhagem. A revisão de origem não é alterada. Os ids de operadores e elementos são mantidos, para a comparação reconhecer cada elemento.
- **Status**: "Enviar para revisão" (editor), "Aprovar" (líder/admin; as outras revisões aprovadas da linhagem viram Obsoletas, com aviso na confirmação), "Marcar como obsoleto" (líder/admin) e "Voltar para Rascunho" (editor quando está em revisão; líder/admin nos demais). O texto de "Voltar para Rascunho" em cenário aprovado avisa que isso altera a versão aprovada e sugere Nova revisão.
- **Aba Comparar** (`yamazumi-compare.tsx`): compara a tela atual (mesmo sem salvar) com qualquer outra revisão da linhagem: CT, eficiência, conteúdo de trabalho, % valor agregado, operadores, mínimo teórico, ciclo de cada operador e a lista do que mudou nos elementos (movido, tempo, nome, tipo, categoria, máquina, novo, removido). Um selo no título ("vs Rev. 1 · CT −8,0 s") mostra o ganho ao vivo.
- **Lista de cenários**: as revisões da mesma linhagem aparecem juntas (a mais nova em destaque).
- Testes: `tests/revisions.test.ts` (69 verificações). Traduções em `translate-en.ts`.

## Comparação mais visual (gráfico espelho, barras fantasma e evolução)

Só interface: nenhum campo, tabela, servidor ou dependência novos. Os números continuam na tabela, agora acompanhados de gráficos.

- **Gráfico espelho** (aba Comparar, `yamazumi-compare.tsx`): o Yamazumi "Antes" e "Agora" lado a lado, na mesma escala e com as mesmas cores (VA / NNVA / NVA). Os elementos que mudaram entre as duas versões ficam com contorno preto.
- **Barras fantasma no WCT** (`yamazumi-wct.tsx`, ligado em `yamazumi-cenario.tsx`): chave "Mostrar revisão anterior" desenha, atrás das barras atuais, o contorno tracejado de onde o elemento estava na revisão escolhida na aba Comparar (ou a anterior, por padrão). Mostra também o selo "← Op N" no elemento que trocou de operador, uma marca tracejada do ciclo anterior e o chip "Antes … (± s)" no cabeçalho do operador.
- **Evolução por revisão** (aba Comparar): linhas de CT (com a linha do CT alvo) e de eficiência da Rev. 1 até a Rev. N da linhagem; a cor do ponto indica o status e a revisão aberta tem um anel. Funções novas `revisionSeries` e `movedFrom` em `yamazumi-revisions.ts`.
- Arquivos alterados: `yamazumi-compare.tsx`, `yamazumi-wct.tsx`, `yamazumi-cenario.tsx`, `yamazumi-revisions.ts`, `translate-en.ts`, `tests/revisions.test.ts`.

### Melhorias seguintes na aba Comparar
- **Resumo no topo**: CT, eficiência e quantos elementos mudaram (movidos, tempo alterado, editados, novos, removidos).
- **Gráfico espelho**: os elementos que mudaram mostram o nome dentro do bloco e de onde vieram ("← Op 3") ou para onde foram ("→ Op 1"); cada coluna do "Agora" mostra a diferença de ciclo do operador (+12,0 s / −12,0 s).
- **Composição do trabalho**: barras VA / NNVA / NVA em segundos, antes e agora na mesma escala, com a diferença de cada categoria (menos NNVA e NVA aparece em verde). A máquina não entra, como no gráfico Yamazumi.
- **Correção**: nas linhas de evolução, valores iguais ficavam colados no fundo; agora a escala tem margem.
- Novas funções em `yamazumi-revisions.ts`: `movedTo`, `changeCounts` e o campo `mix` da comparação. Sem mudança de banco, servidor ou dependência.

## Copiar cenário como base, busca, visão da planta, nota da revisão, PDF e Excel

Nada disto muda banco, servidor, login ou dependências. Arquivos **novos** (para o TI saber): `src/pages/yamazumi-new.tsx`, `src/pages/yamazumi-overview.tsx`, `src/lib/yamazumi-overview.ts`, `src/components/print-pdf.tsx`, `src/pages/yamazumi-wct-export.tsx`, `src/lib/wct-excel-export.ts`, `src/lib/zip-write.ts`, `tests/wct-excel-export.test.ts`. Arquivos alterados: `yamazumi.tsx`, `yamazumi-cenario.tsx`, `yamazumi-compare.tsx`, `yamazumi-domain.ts`, `yamazumi-revisions.ts`, `translate-en.ts`, `tests/revisions.test.ts`.

- **Copiar como base**: o diálogo "Novo cenário" ganhou "Começar de" (cenário em branco ou cópia de um da planta) e o cenário aberto ganhou o botão "Duplicar". A cópia é um cenário novo e independente (Rev. 1, Rascunho, linhagem própria, ids novos) com operadores, modelos, elementos, tempos e CT alvo; não copia nota nem histórico. O `NewScenario` saiu de `yamazumi.tsx` para `yamazumi-new.tsx`.
- **Busca e filtro** na lista (nome, célula, linha, descrição, nota; status).
- **Visão da planta** (aba na lista): uma linha por cenário (revisão aprovada, ou a mais recente), com operadores, mínimo, CT, alvo, distância do alvo e eficiência; ordena por distância do alvo, eficiência ou linha/célula. Calcula tudo a partir dos dados já carregados.
- **Nota da revisão**: campo opcional `note` dentro do JSON do cenário (`Dados`); a lista, o gráfico espelho da aba Comparar e a impressão mostram a nota. Nova revisão começa sem nota.
- **Exportar PDF**: sem biblioteca; abre a impressão do navegador (escolher "Salvar como PDF") com layout próprio (paisagem, sem menu e botões, com cabeçalho). Imprime a aba aberta do cenário ou a lista / visão da planta.
- **Exportar WCT para o Excel da Nexteer**: preenche o modelo 07-1-5-F53 (aba "SWC-NO STD MOTION Template", linhas 11 a 35) mantendo macros, gráficos e o resto do arquivo byte a byte; o Excel recalcula ao abrir. Os tempos vão direto para as colunas certas (Manual Work, Machine Element Time, Walk Time, Forced Wait, Operator #, Operator Clock e os totais), já calculados, sem depender de o Excel recalcular; as fórmulas do modelo continuam e dão o mesmo resultado ao habilitar a edição. Limite de 25 linhas: o que não couber é avisado, nunca cortado em silêncio. Testado ida e volta (exportar e reimportar) e aberto no Excel.

## WIP Buffer: Fluxograma do processo (primeira versão)

Sem mudança de banco, servidor, login ou dependências. A visão usa só os dados que o cenário do WIP Buffer já tem (etapas, máquinas, rotas por modelo e a análise). Arquivos **novos** (para o TI saber): `src/lib/flow-layout.ts` (cálculo das posições, sem tela), `src/pages/dimensionamento-flowchart.tsx` (a tela), `tests/flow-layout.test.ts` (32 verificações). Arquivos alterados: `src/pages/dimensionamento.tsx` (alternador "Matriz | Fluxograma" na seção "Mapa do fluxo") e `src/lib/translate-en.ts`.

- **Fluxograma**: máquinas em colunas (uma por etapa), supermercado/buffer entre as colunas e uma linha por família ligando máquina → buffer → máquina. Cada família tem cor e também traço diferente (contínuo, tracejado, pontilhado), para não depender só da cor (daltonismo). A legenda no topo liga/desliga cada família.
- **Navegar**: arrastar o fundo move; Ctrl + roda do mouse (ou os botões − / +) dá zoom; "Ajustar" enquadra tudo; "Tela cheia" amplia. Arrastar um bloco reorganiza.
- **Clique**: clicar numa máquina ou numa linha abre o mesmo painel de detalhe da matriz (e esmaece o que não está ligado).
- **Onde ficam as posições dos blocos**: só no navegador de quem arrumou (`localStorage`, chave `nps-flowchart:<nome do cenário>`), não vão para o banco. "Posição original" volta ao automático.
- **Limites desta fase**: a cor é por família (o item "Modelo" do cadastro é usado como família); sem fotos de subcomponentes; não é arquivo oficial nem exporta. Foto, edição pelo engenheiro e arquivo oficial pedem tabela nova e armazenamento de arquivos, decisão do TI (fase seguinte).

### Nome "Família" no lugar de "Modelo" (app inteiro)

Só mudou o **texto exibido** (português e inglês). Em **WIP Buffer**, **Yamazumi/WCT** e **Cadastros**, "Modelo / Model" passou a "Família / Family" (aba Famílias, tabelas, legenda do fluxograma, mensagens, diálogos de importar/exportar WCT, aba de cenário, dados de demonstração "DEMO Family …").

O que **não** mudou (de propósito, para nada quebrar no TI): banco e servidor; nomes de campos e chaves (`ChaveModelo`, `Modelos_048bfb`, `kind: "modelo"`, `modelos`, `model` dentro do JSON do cenário); formato dos CSV/Excel (as colunas de tempo continuam sendo o nome de cada família, e o Excel oficial da Nexteer não foi alterado); "modelo" no sentido de arquivo-modelo (modelo WCT, modelo de CSV) e "modelo de visão" (IA).

Arquivos tocados só nos textos: `dimensionamento.tsx`, `dimensionamento-flowchart.tsx`, `analysis-views.tsx`, `home.tsx`, `launcher.tsx`, `cadastros.tsx`, `buffer-engine.ts`, `flow-campaign.ts`, `flow-engine.ts`, `flow-recommend.ts`, `scenario-store.ts` (rótulo `LIST_LABEL` e nome padrão), `dictionary.ts` (rótulo "Family/Families"), `yamazumi.tsx`, `yamazumi-cenario.tsx`, `yamazumi-compare.tsx`, `yamazumi-new.tsx`, `yamazumi-video.tsx`, `yamazumi-wct.tsx`, `yamazumi-wct-import.tsx`, `yamazumi-wct-export.tsx`, `yamazumi-domain.ts`, `yamazumi-import.ts`, `yamazumi-demo.ts`, `wct-excel-export.ts`, `wct-excel-import.ts` e `translate-en.ts`. Dados já salvos continuam iguais (o que muda é só o rótulo na tela); cenários de demonstração antigos mantêm o nome "DEMO Model …" até serem removidos e gerados de novo. Testes: todos os conjuntos seguem sem falhas.

## Cadastros: Fluxograma da planta (células e máquinas) e "levar para um estudo"

Sem mudança de banco, servidor, login ou dependências. Nada novo é gravado: a tela **só lê** (tabelas Dimensionamentos, Etapas, Modelos, Maquinas, Fluxo e TemposCiclo da planta, com os serviços que o app já usa) e os Cadastros que já estavam carregados. Arquivos **novos** (para o TI saber): `src/lib/plant-flow-graph.ts` (grafo e posições, sem tela), `src/lib/plant-flow.ts` (leitura dos estudos salvos da planta), `src/pages/cadastros-flowchart.tsx` (a tela) e `tests/plant-flow.test.ts` (81 verificações). Arquivos alterados: `src/pages/cadastros.tsx` (alternador "Lista | Fluxograma"), `src/pages/dimensionamento.tsx` (o rascunho novo aceita um pré-preenchimento vindo do fluxograma, validado; aba "Máquinas e CT" aceita célula; salvar), `src/lib/dictionary.ts` (opção `skipIfKind`) e `src/lib/translate-en.ts`.

- **Dois níveis**: "Células" (visão tipo VSM/sequência, célula → célula) e "Máquinas" (máquina → máquina, desenhadas dentro do quadro de cada célula).
- **De onde vem a ordem**: dos **estudos salvos do WIP Buffer** (rotas por família; estudos obsoletos ficam de fora). A ordem das células **não** fica nos Cadastros, por isso só aparece o que já foi estudado; itens sem rota ficam na última coluna com "sem fluxo ainda". Célula e máquina vêm dos Cadastros (máquina pertence à célula); OEE e troca vêm dos Cadastros e, se faltarem, do estudo. Máquina que existe só em estudo entra pela célula do próprio estudo (se ele tiver uma só).
- **Famílias**: cor e traço diferentes por família (não depende só da cor); a legenda liga/desliga cada uma. Retrabalho (volta no fluxo) não trava o desenho.
- **Clique** em célula ou máquina: painel com linha, célula, OEE, troca, estações, famílias, "vem depois de / vai para", tempo de ciclo por família e estudos em que aparece.
- **Levar para um estudo** (quem pode adicionar nos Cadastros): marque células (todas as máquinas) e/ou máquinas e crie
  - **Novo estudo do WIP Buffer**: abre um rascunho (nada é salvo até "Criar no SharePoint") com uma etapa por coluna do fluxo, famílias, rotas, OEE, troca, tempos de ciclo e demanda copiados;
  - **Novo cenário do Yamazumi**: cria um cenário em Rascunho com um elemento de máquina por máquina (tempos por família); o trabalho dos operadores é adicionado depois.
- **Navegar**: arrastar o fundo, Ctrl + roda, botões − / +, "Ajustar", "Tela cheia".
- **Máquina ou célula como etapa do estudo** (ajuste pedido depois): na aba "Máquinas e CT" do WIP Buffer cada linha agora é "Máquina ou célula" (botão "Adicionar máquina ou célula"; a lista de sugestões traz máquinas e células dos Cadastros). A linha é tratada como **célula inteira** quando o nome é de uma célula dos Cadastros ou de uma das células do estudo; senão é máquina. Não há campo novo: quem decide é o nome escolhido. No fluxograma, a célula usada como etapa aparece como "Célula inteira" (dentro do quadro da própria célula, no nível Máquinas) e liga célula → célula direto. Marcar uma **célula** no nível Células leva a **célula como unidade** (uma etapa por célula); marcar no nível Máquinas leva máquinas (a caixa do quadro marca todas as máquinas da célula). O Yamazumi só usa máquinas: uma célula marcada vira as máquinas dela.
- **Ao salvar um estudo** (`dimensionamento.tsx` + `ensureInDictionary` em `dictionary.ts`): linha com nome de célula **não** é mais cadastrada como máquina, e uma máquina nova só recebe célula se o estudo tem uma única célula (antes recebia sempre a primeira, o que juntava células diferentes numa só). Máquinas já cadastradas por engano com nome de célula ficam como estão nos Cadastros (podem ser desativadas na Lista), mas o fluxograma já as esconde. O fluxograma também passou a reler os estudos toda vez que a aba é aberta.
- **Célula como item principal, máquina dentro** (revisto depois do uso): a linha deixou de ser um quadro, porque em Porto Alegre há células dedicadas a uma família, células compartilhadas e uma compartilhada que alimenta várias dedicadas (uma rede, não uma hierarquia). A **linha** aparece só como etiqueta na caixa da célula. Os atalhos "Células | Máquinas" recolhem ou abrem tudo; cada quadro tem a setinha para recolher/abrir só ele (recolhido vira uma caixa, e as setas de dentro passam a sair da caixa). Itens ainda sem ligação ficam soltos, em grade.
- **Compartilhada x dedicada**: calculado sozinho a partir das famílias que passam por cada célula/máquina (mais de uma = "Compartilhada", uma = "Dedicada"; selo na caixa e no painel). Esmaecer famílias na legenda deixa esmaecido o que só passa por elas, para ver o fluxo de uma família.
- **Conectar à mão**: botão "Conectar" (quem pode editar os Cadastros): clicar na origem e depois no destino, de célula com célula, máquina com máquina ou misturado. Cada ligação pode levar **só algumas famílias** (escolhidas antes de ligar; padrão: todas; ligação com famílias é desenhada nas cores delas). **Desligar**: clicar de novo no mesmo par origem → destino remove; no painel da célula/máquina há a lista "Ligações que você desenhou" com um ✕ em cada; clicar numa seta também permite remover; botão "Desfazer" volta os últimos passos. O botão "Ligações dos estudos" liga/desliga as setas que vêm das rotas dos estudos. A ordem desenhada à mão vale ao levar itens para um estudo. O painel lateral agora aparece ao lado a partir de telas médias e rola para a vista ao selecionar.
- **Onde as ligações ficam (versão antiga, substituída: ver "Ligações compartilhadas" mais abaixo)**: por enquanto **só no navegador de quem desenhou** (`localStorage`, chave `nps-plant-links:<planta>`), como as posições do fluxograma do WIP Buffer; não vão para o banco e outras pessoas não as veem. Para compartilhar, o TI precisaria criar uma tabela, sugestão: `FluxoPlanta` com `Planta`, `De` (texto, ex. `C:jaqueta`), `Para`, `Familias` (texto, opcional), `CriadoPor`, `Criado`, e o app passa a ler/gravar nela (a troca é só em `loadLinks`/`saveLinks` de `cadastros-flowchart.tsx`). Arquivo novo desta etapa: `src/lib/plant-tree.ts` (hierarquia, setas visíveis, posições e ligações); testes em `tests/plant-flow.test.ts` (81 verificações).
- **Conferência dos cálculos de buffer** (nada do motor foi alterado): os arquivos `buffer-engine.ts`, `flow-engine.ts`, `flow-campaign.ts` e `flow-recommend.ts` diferem da versão original do TI só em textos (modelo → família). Além disso, a análise, as recomendações, a campanha, as curvas e o "e se" da planilha da jaqueta e de 400 cenários aleatórios deram os mesmos números (cerca de 500 mil valores) no motor original e no atual.
- **Limites desta fase**: o fluxo mostra só o que já foi estudado; demanda, tempos e OEE copiados devem ser conferidos; ao abrir a tela são lidas as tabelas de estudos da planta inteira uma vez (filtro no navegador, como o "Importar dos estudos"); posições não são arrastáveis nem guardadas; sem fotos. Um fluxo oficial cadastrado (ordem das células, fotos) pede tabela nova: decisão do TI numa fase seguinte. Verificado na prévia (dados de exemplo, português e inglês); não testado no servidor real com Azure SQL.
- **Linha fora dos Cadastros** (ajuste pedido depois): a aba "Linhas" e o botão "Adicionar linha" saíram da tela de Cadastros; a célula não pede mais linha (só nome); "Importar dos estudos" não cria mais linhas nem liga a célula a uma linha; o fluxograma da planta não mostra a linha em lugar nenhum; no estudo do WIP Buffer o campo passou a se chamar "Células envolvidas" e a lista de sugestões traz só células. Nada foi apagado do banco: registros de linha que já existem continuam lá, só não aparecem. O mesmo vale para o Yamazumi (ver o item seguinte). Arquivos: `dictionary.ts` (`VISIBLE_KINDS`), `dictionary-sync.ts`, `cadastros.tsx`, `cadastros-flowchart.tsx`, `dimensionamento.tsx`, `translate-en.ts`.

- **Linha fora do Yamazumi também** (padrão único: o Master data é só células, famílias e máquinas, para todo o app): a lista de cenários agrupa só por **célula** (sem os títulos de linha nem "No line"); a busca não procura mais por linha; na "Visão da planta" saiu a linha embaixo da célula e a ordenação ficou "Célula e cenário"; cenários novos (novo, cópia, importação do WCT, criado pelo fluxograma, demonstração) gravam a coluna `Linha` vazia. **Sem mudança de banco**: a coluna `Linha` continua existindo e cenários antigos mantêm o valor que já tinham, só que não é mais mostrado nem usado. Textos do Master data/launcher/"Remover demonstração" sem a palavra "linha". Testes de `revisions.test.ts` ajustados (69 verificações).


## Master data: ligações compartilhadas (tabela FluxoPlanta), carga em massa por Excel e demonstração fora do Master data

- **Ligações do fluxograma da planta agora ficam no banco** (tabela nova **`FluxoPlanta`**, uma linha por ligação: `Planta`, `De`, `Para`, `Familias`, `CriadoPorNome` + colunas de auditoria). Todos que veem a planta enxergam as mesmas ligações; quem edita a planta cria e desfaz (regra `scope: "plant"` do servidor, como `Cadastros`). **O TI não precisa criar nada à mão**: o servidor cria a tabela sozinho na primeira subida (`ensureSchema`, a partir de `src/lib/data-schema.ts`, chave `fluxoplanta_048bfb`). O script `docs/sql/FluxoPlanta.sql` faz o mesmo e só é necessário se a conta do banco não puder criar tabelas. Arquivos novos: `src/lib/plant-links.ts` (conversões e diferença, testadas), `src/lib/plant-links-store.ts` (leitura e gravação), `generated/services/FluxoPlanta_048bfbService.ts`, `generated/models/FluxoPlanta_048bfbModel.ts`; alterados: `generated/dataSources.ts`, `generated/index.ts`, `ms.config.json`, `src/lib/data-schema.ts`, `src/pages/cadastros-flowchart.tsx`. Nada mais do servidor, do login ou das outras tabelas mudou.
- **Ligações antigas (do navegador)**: quem as desenhou antes vê um aviso no fluxograma com **Share** (grava na tabela) e **Discard**. Gravar de novo o mesmo par não duplica.
- **Carga em massa do Master data por Excel (só administrador)**: botão "Bulk upload" nos Cadastros. Baixa o modelo (`.xlsx`, em inglês ou português conforme o idioma), preenche (Tipo Célula/Família/Máquina, Nome, Célula da máquina, OEE %, Troca min) e envia. A tela mostra antes o que será adicionado, completado, já existe e as linhas com problema (por exemplo, célula que não existe, OEE fora de 1–100, nome DEMO); só grava depois de confirmar. As linhas novas vão pelo endpoint que já existia para carga do administrador (`POST /api/admin/import/cadastros_048bfb`, o servidor recusa quem não é admin); itens que já existem não são apagados nem sobrescritos, apenas têm campos vazios (célula, OEE, troca) completados. Vale para a planta ativa. Limite: 2.000 linhas por arquivo. Arquivos novos: `src/lib/master-bulk.ts`, `src/pages/cadastros-bulk.tsx`, `tests/master-bulk.test.ts` (88 verificações).
- **Dados de demonstração nunca entram no Master data**: regra única em `src/lib/demo-name.ts` (nome que começa com DEMO). Vale para o cadastro manual (a tela avisa), o cadastro automático ao salvar estudos e cenários, "Import from studies" e a carga em massa. Cenários de demonstração continuam existindo só como cenários, e "Remove demo data" apaga cenários e eventuais itens DEMO antigos.
- **Ajustes de tradução** achados na revisão EN/PT: rótulos "Abrir/Duplicar/Excluir <estudo>", "Diminuir/Aumentar estações da <máquina>", "Nenhuma máquina atende duas ou mais famílias ativas." e o título "Demanda (pcs/dia|semana)".
- **Perfis conferidos na prévia**: visualizador (só lê; sem adicionar, importar, conectar nem carga em massa), editor e responsável (adicionam e conectam; sem carga em massa nem botões de demonstração) e administrador (tudo).
- **Aba "Fluxo" na carga em massa (ligações do fluxograma)**: o modelo agora tem 3 abas: *Master data*, *Fluxo* (*Flow* em inglês) e *Instruções*. Na aba Fluxo, cada linha é uma ligação: **Tipo** (Célula ou Máquina), **De**, **Para** e **Famílias** (opcional, separadas por `;`; vazio = todas). Regra: a ligação é **de célula para célula ou de máquina para máquina**, nunca misturada (o Tipo vale para os dois lados). Os nomes precisam existir no Master data da planta ou estar na aba Master data da mesma planilha; as famílias também. A tela de conferência mostra uma linha de resumo por aba (a adicionar, a completar, já existem, com problemas) e uma tabela única de problemas com a coluna "Aba". Ao enviar, primeiro vão os itens do Master data e depois as ligações, gravadas na tabela `FluxoPlanta` (as mesmas ligações que o fluxograma mostra e que todos da planta enxergam). Ligação que já existe não é apagada: se o par já está ligado, as famílias são somadas ("A completar"). O arquivo pode ter só a aba Master data, só a aba Fluxo ou as duas. Sem novas tabelas nem endpoints.
- **Correção no fluxograma**: ligação com uma família que nenhum estudo usa (caso típico da carga em massa) derrubava o desenho ("Cannot read properties of undefined (reading 'color')"). Agora `buildPlantFlow` inclui na lista de famílias as que só aparecem nas ligações (cor e legenda próprias). Teste novo em `tests/plant-flow.test.ts` (93 verificações).
- **Exemplos na aba Instruções do modelo**: a aba Instruções (PT e EN) traz exemplos preenchidos das abas Master data e Fluxo, inclusive duas famílias na mesma ligação (F1H; F2K), famílias vazias (= todas) e caminhos diferentes por família. Ficam só nas instruções; as abas de preenchimento continuam em branco.
- **Modelo da carga em massa refeito (uma coisa por aba, com listas suspensas)**: o modelo agora tem *Instruções* + 5 abas na ordem de preenchimento: **1 Células** (Cell), **2 Famílias** (Family), **3 Máquinas** (Machine, Cell, OEE %, Changeover), **4 Fluxo de células** (From cell, To cell) e **5 Fluxo de máquinas** (From machine, To machine). Não há mais coluna "Tipo": célula só liga a célula e máquina só liga a máquina porque cada uma tem a sua aba. Os campos que apontam para outra coisa são **listas suspensas** alimentadas pelas outras abas (a célula da máquina vem da aba 1, De/Para do fluxo vêm da aba 1 ou 3, OEE aceita 1–100 e a troca 0–1440. Dois botões na tela: **Baixar com os dados atuais** (o modelo já vem com as células, famílias, máquinas e ligações ativas da planta; reenviar sem mexer dá tudo "Já existe") e **Baixar o modelo em branco**. A conferência mostra um resumo por lista (Células, Famílias, Máquinas, Fluxo de células, Fluxo de máquinas) e uma tabela de problemas com o nome real da aba. As abas são reconhecidas pelos títulos (não pelo nome da aba) e o **formato antigo** (Tipo/Nome e Tipo/De/Para) continua sendo aceito. Sem mudanças no servidor, nas tabelas nem nos arquivos novos (só `master-bulk.ts`, `cadastros-bulk.tsx`, tradução e teste).
- **Família fora das abas de fluxo (só no app)**: as abas 4 e 5 do modelo não têm mais coluna de família. Motivo: uma lista de pares não diz *em que ponto do caminho* uma família passa por cada máquina (passar pela máquina A num momento e pela B em outro, ou voltar à mesma máquina); isso fica errado em silêncio. Agora o Excel traz só a estrutura (células, famílias como nomes, máquinas com célula/OEE/troca e os caminhos físicos De → Para); **por quais famílias cada ligação vale é definido no fluxograma do app**, e a ordem por família continua vindo das rotas dos estudos do WIP Buffer. Ligação nova vinda do Excel vale para todas as famílias até ser restringida no app. **Reenviar nunca amplia nem muda uma ligação que já existe**: linha sem família em par já ligado é "Já existe" (antes, "sem família" tornava a ligação "todas"). "Baixar com os dados atuais" lista cada par uma vez, sem família. Planilhas antigas com coluna de família continuam sendo lidas (as famílias são somadas às da ligação existente).
