# Gear (SD092): app × Excel "Buffer Simulator SD092"

Só as **entradas** foram tiradas do Excel. Todos os resultados da coluna "App" saem do motor do app
(`flow-engine.ts` + `flow-campaign.ts`), rodado em um teste fora da tela. Os resultados do Excel entram
só para comparar. O estudo está pré-criado na planta 89 como **Gear SD092**, aba **Campanha**.

## Entradas usadas

| Entrada | Valor | Origem |
|---|---|---|
| CT SD092 (281 e F1H) | 32 s | Excel |
| CT montagem final 281 / F1H | 42 s / 50 s | Excel |
| OEE SD092 / montagem 281 / montagem F1H | 95% / 90% / 85% | Excel |
| Troca 281→F1H e F1H→281 | 5 min cada (o app usa 5 min na SD092) | Excel |
| Campanha F1H | 1.000 peças | Excel |
| Fator de segurança | 10% | Excel; **o app não tem esse campo** |
| Demanda diária do 281 | 1.735,7 pç/dia | **premissa minha** (ver abaixo) |
| Horas por dia | 22,5 h | **premissa minha** |

## Resultado do cenário base (1.000 peças de F1H)

| Resultado | Excel | App | Diferença |
|---|---|---|---|
| Taxa efetiva da SD092 | 106,88 pç/h | 106,88 pç/h | igual |
| Taxa efetiva da montagem 281 | 77,14 pç/h | 77,14 pç/h | igual |
| Tempo da SD092 em F1H | 9,36 h | 9,36 h | igual |
| Consumo de 281 durante a janela | 735 pç | **735 pç** | igual |
| Buffer de 281 necessário | **808 pç** | **735 pç** | −73 pç (−9,1%): o Excel soma 10% de segurança |
| Taxa líquida de formação | 29,73 pç/h | 29,73 pç/h | igual |
| Horas prévias para formar o buffer | 27,18 h | 24,71 h | −2,47 h: mesma causa (808 ÷ 29,73 contra 735 ÷ 29,73) |

Sem o fator de segurança, os dois dão o mesmo número (735 pç e 24,7 h). Toda a diferença do cenário base é a margem de 10%.

## Sensibilidade ao CT da SD092

O Excel muda o CT da SD092 e usa esse CT também na taxa que forma o buffer. No app, o CT do F1H e o do 281 na SD092 são cadastros separados, então fiz as duas leituras.

| CT SD092 | Excel: buffer / horas prévias | Excel sem os 10% | App, muda só o CT do F1H: buffer / horas | App, muda o CT dos dois: buffer / horas |
|---|---|---|---|---|
| 38 s | 957 pç / 74,43 h | 870 pç / 67,66 h | 870 pç / 29,26 h | 870 pç / 67,66 h |
| 32 s | 808 pç / 27,18 h | 735 pç / 24,71 h | 735 pç / 24,71 h | 735 pç / 24,71 h |
| 26 s | 659 pç / 12,12 h | 599 pç / 11,02 h | 600 pç / 20,16 h | 600 pç / 11,02 h |
| 20 s | 510 pç / 5,44 h | 464 pç / 4,94 h | 464 pç / 15,61 h | 464 pç / 4,94 h |

- Com o CT dos dois modelos alterado, o app bate com o Excel sem os 10%. A diferença de 1 peça no CT 26 s vem de arredondamento.
- Com só o CT do F1H alterado, o buffer é o mesmo, mas as horas prévias mudam. O app forma o buffer produzindo **281** na SD092, no CT do 281 (32 s), e o Excel usa o CT do F1H nessa taxa. O comportamento do app me parece o mais fiel ao chão de fábrica, mas é uma diferença de modelo, não de conta.

## Sensibilidade à quantidade da campanha

| Quantidade F1H | Excel: buffer / horas prévias | Excel sem os 10% | App: buffer / horas prévias |
|---|---|---|---|
| 500 | 411 pç / 13,83 h | 374 pç / 12,57 h | 374 pç / 12,57 h |
| 1.000 | 808 pç / 27,18 h | 735 pç / 24,71 h | 735 pç / 24,71 h |
| 1.500 | 1.205 pç / 40,53 h | 1.096 pç / 36,85 h | 1.096 pç / 36,85 h |
| 2.000 | 1.602 pç / 53,88 h | 1.456 pç / 48,98 h | 1.457 pç / 48,98 h |

Sem a segurança, as horas prévias coincidem (diferença de 1 peça em 2.000 por arredondamento).

## O que o app mostra e o Excel não

- **Tempo total da campanha de ponta a ponta:** 41,1 h (horas prévias 24,7 h, mais a campanha, as duas trocas e o lado do F1H). O Excel para na formação do buffer.
- **Montagem final do F1H:** o app calcula também o estoque do lado do F1H na montagem final. O Excel não modela essa montagem na conta.
- **Caixas:** o Gear está sem múltiplo de embalagem, então o app mostra peças e não arredonda para caixas.
- **Carga das máquinas:** SD092 a 72,2%, montagem 281 a 100%.

## Premissas que eu adotei e você precisa confirmar

1. **Demanda diária do 281.** O Excel não tem demanda por dia: ele assume a montagem 281 consumindo no ritmo pleno (77,14 pç/h). Para o app pedir isso, usei 77,14 × 22,5 h = 1.735,7 pç/dia (arredondado para baixo na primeira casa decimal). Arredondar para 1.736 deixava a montagem do 281 "inviável" por 0,3 peça. Com a demanda real, o buffer cai ou muda de natureza (ver item 4).
2. **Horas por dia = 22,5.** O Excel não tem isso, e a conta de campanha em horas não depende dele. A demanda diária acima, sim.
3. **F1H sem demanda diária.** A aba de análise de regime mostra "dado faltando" para o F1H. A campanha funciona porque ela usa a quantidade informada. Se quiser que a SD092 apareça com a carga completa, informe a demanda do F1H.
4. **Montagem do 281 a 100% de carga** é consequência da premissa 1. Com a demanda real, a carga cai e o consumo durante a campanha fica menor que 735 pç.
5. **Fator de segurança de 10%.** Não existe no app. Se quiser, o buffer do app pode ser multiplicado por 1,1 na decisão final; hoje isso é manual.
