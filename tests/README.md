# Testes do motor de buffers

Casos com resultado calculado à mão (linha dedicada, máquina compartilhada com troca, lote mínimo,
estações com recurso comum, falta de capacidade com e sem horas extras, contenedores, lote → lote).

    node_modules/.bin/esbuild tests/flow-engine.test.ts --bundle --platform=node --outfile=/tmp/flow-test.js && node /tmp/flow-test.js
