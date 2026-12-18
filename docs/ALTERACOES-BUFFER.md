# Alterações no módulo WIP Buffer: nota para o TI

Base: `NPS-IE-Workbench-main.zip` (a versão publicada no SQL Server). **Nenhum arquivo novo, nenhuma dependência nova, nenhuma mudança de estrutura, de tabela, de servidor ou de login.** São 8 arquivos editados, todos em `src/` e `tests/`. Os demais arquivos são idênticos aos do zip original.

## O que mudou e por quê

| Arquivo | Mudança |
|---|---|
| `src/lib/flow-engine.ts` | O total do supermercado passa a ser a **soma por modelo**, cada um arredondado a contenedores (`capacityPcs`, `containers`). O máximo simultâneo continua calculado, nos campos novos `simultaneousCapacityPcs` e `simultaneousContainers`, só como comparação. Efeito: os totais (`fa.totals`, resumo salvo dos estudos) sobem quando há vários modelos no mesmo supermercado (ex.: Jaqueta 22 → 24 caixas), porque cada modelo tem o seu espaço. |
| `src/lib/flow-campaign.ts` | Curvas e "onde atacar primeiro" passam a usar **peças sem arredondar** (as caixas ficam no tooltip). Antes, o arredondamento a caixas deixava o gráfico "Impacto por máquina" plano. Nova função `campaignBuffers()`: compara o que a campanha pede em cada buffer com o que o estudo já dimensionou. |
| `src/pages/analysis-views.tsx` | Os 4 gráficos da aba Análise reescritos (todas as máquinas com nome visível, resumo em uma frase, nota do que cada gráfico mostra, "Impacto por máquina" abre na máquina que define o ciclo). Aba **Campanha** reescrita: explica o que é campanha, mostra "começar a preparar / montagem final começa com / duração" e a tabela "O que a campanha pede dos buffers" (cabe ou faltam N caixas). |
| `src/pages/dimensionamento.tsx` | Dois textos do cálculo do supermercado, para refletir a soma por modelo. |
| `src/lib/translate-en.ts` | Traduções: frases novas em inglês, correção de "box(es)" e de "dia(s)", regras do rodapé que nunca casavam (espaço à esquerda), "Sair" → "Sign out". **Novo:** quando o idioma é Português, o tradutor também traduz as telas que estavam fixas em inglês (Acessos, Master data, Plantas, Importar, Yamazumi, perfis e situações). Continua só em `translate-en.ts`; o idioma padrão segue sendo inglês. |
| `src/pages/yamazumi-cenario.tsx`, `src/pages/cadastros.tsx` | Só o nome de um atributo em 4 elementos: `data-no-translate` → `data-no-translate-en` (recomendações do Yamazumi, subtítulo "Plant … · célula", contagem "N cells/studies"). Em inglês o comportamento é idêntico; em português esses textos agora são traduzidos. O atributo é tratado em `skip()` de `translate-en.ts`. |
| `tests/flow-engine.test.ts` | Caso 8 ajustado ao total por modelo; verificações novas das curvas e de `campaignBuffers`. |

## Como aplicar

Substituir os 8 arquivos acima. Nenhuma migração: os resumos já salvos (lista de estudos) mostram o valor antigo até o estudo ser salvo de novo.

## Verificação feita

- `tsc -p tsconfig.app.json`: sem erros nos arquivos alterados (os únicos erros são os pacotes `@azure/msal-*`, que não estavam instalados na minha máquina).
- ESLint nos 8 arquivos: sem erros.
- `tests/flow-engine.test.ts`: 70 verificações ok, 0 falhas.
- Prévia em navegador com conector simulado (sem login e sem SQL): telas de análise e campanha, nos dois idiomas, e as telas de Acessos, Master data, Plantas, Importar e Yamazumi em português.

**Não testado:** contra o servidor real e o Azure SQL, nem com o login Microsoft.

## Deliberadamente não feito

- Margem de capacidade, variabilidade, quebras e estoque de segurança (decisão do Enzo: manter só o OEE).
- Os ajustes `maxUtil`, `premise` e "tipo do modelo" continuam sem efeito no motor novo; o motor antigo (`buffer-engine.ts`, `analyze`/`recommend`) segue no código sem uso. Ficam como estão, para não mexer na estrutura.
- Números do Yamazumi em português continuam com ponto decimal (`yamazumi-format.ts` usa `en-US`).
