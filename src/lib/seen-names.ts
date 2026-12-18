import { useEffect, useState } from "react";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Nomes que já apareceram nesta tela (por exemplo, máquinas ainda fora dos Cadastros). Ficam na lista de escolha
 * mesmo depois de a pessoa tirar o nome de uma linha, para poder voltar a escolhê-lo. Só vale enquanto a tela está aberta.
 */
export function useSeenNames(current: string[]): string[] {
  const [seen, setSeen] = useState<string[]>([]);
  const key = current.map((n) => n.trim()).filter(Boolean).join("\u0001");
  useEffect(() => {
    const names = key ? key.split("\u0001") : [];
    setSeen((prev) => {
      const add = names.filter((n, i) => names.findIndex((x) => same(x, n)) === i && !prev.some((p) => same(p, n)));
      return add.length ? [...prev, ...add] : prev;
    });
  }, [key]);
  return seen;
}
