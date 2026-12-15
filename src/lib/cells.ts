// Um estudo pode envolver várias células e linhas. Ficam na mesma coluna "Celula" do SharePoint,
// separadas por vírgula; um estudo antigo, com um só nome, continua valendo.
export const splitCells = (s: string): string[] =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export const joinCells = (list: string[]): string => list.join(", ");

export const hasCell = (value: string, name: string): boolean => {
  const n = name.trim().toLowerCase();
  return splitCells(value).some((c) => c.toLowerCase() === n);
};

/** Troca um nome dentro da lista (renomear ou juntar duplicados), sem repetir nomes. */
export const replaceCell = (value: string, from: string, to: string): string => {
  const f = from.trim().toLowerCase();
  const out: string[] = [];
  for (const c of splitCells(value)) {
    const next = c.toLowerCase() === f ? to.trim() : c;
    if (!out.some((o) => o.toLowerCase() === next.toLowerCase())) out.push(next);
  }
  return joinCells(out);
};
