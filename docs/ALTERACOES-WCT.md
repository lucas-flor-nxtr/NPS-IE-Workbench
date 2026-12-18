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

Exportação para o modelo Excel (não está nesta entrega).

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








