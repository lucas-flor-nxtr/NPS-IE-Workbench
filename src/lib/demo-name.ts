// Dados de demonstração têm nomes que começam com "DEMO". Esses nomes nunca são guardados no Master data
// (cadastro manual, cadastro automático ao salvar, importação dos estudos e carga em massa).
export const DEMO = "DEMO";
export const isDemoName = (name: string): boolean => name.trim().toUpperCase().startsWith(DEMO);