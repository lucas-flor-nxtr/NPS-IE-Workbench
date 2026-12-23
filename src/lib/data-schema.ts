// Single source of truth for the app's tables (formerly SharePoint lists).
// Shared by the API server (DDL, validation, authorization scope) and the
// browser (CSV import mapping). Keys are the data-source names generated/ uses.

export type ColumnType = "text" | "longtext" | "number" | "bool" | "choice";

// How a table's rows are tied to a plant, for authorization:
//   plant    — the row has its own `Planta` column
//   study    — the row belongs to a study (`ChaveDimensionamento` → Dimensionamentos.Chave → Planta)
//   access   — the Acessos table (users and roles)
//   catalog  — the Plantas table (divisions and plants; admin-managed)
export type Scope = "plant" | "study" | "access" | "catalog";

export interface TableDef {
  table: string; // SQL table name
  label: string; // SharePoint list it replaces (for the import screen)
  scope: Scope;
  columns: Record<string, ColumnType>; // writable columns, Title included
  indexed: string[]; // columns used in filters
}

const T = "text" as const;
const L = "longtext" as const;
const N = "number" as const;
const B = "bool" as const;

export const TABLES: Record<string, TableDef> = {
  acessos_048bfb: {
    table: "Acessos",
    label: "Acessos-048bfb",
    scope: "access",
    columns: { Title: T, Nome: T, Perfil: T, Plantas: L },
    indexed: ["Title"],
  },
  plantas_048bfb: {
    table: "Plantas",
    label: "Plantas-048bfb",
    scope: "catalog",
    columns: { Title: T, Nome: T, Divisao: T, Ativo: B },
    indexed: [],
  },
  cadastros_048bfb: {
    table: "Cadastros",
    label: "Cadastros-048bfb",
    scope: "plant",
    columns: { Title: T, Planta: T, Tipo: "choice", Pai: T, Ativo: B, OEE: N, ChangeoverMin: N, CriadoPorNome: T },
    indexed: ["Planta"],
  },
  fluxoplanta_048bfb: {
    table: "FluxoPlanta",
    label: "FluxoPlanta-048bfb",
    scope: "plant",
    // uma linha por ligação desenhada no fluxograma da planta (Master data): célula/máquina de origem (De), destino (Para)
    // e as famílias que passam por ela (JSON, vazio = todas)
    columns: { Title: T, Planta: T, De: T, Para: T, Familias: L, CriadoPorNome: T },
    indexed: ["Planta"],
  },
  dimensionamentos_048bfb: {
    table: "Dimensionamentos",
    label: "Dimensionamentos-048bfb",
    scope: "plant",
    columns: {
      Title: T, Chave: T, Planta: T, Celula: L, Descricao: L, Premissa: L, HorasDia: N, UtilMax: N,
      TotalPecas: N, TotalContenedores: N, PicoPecas: N, CicloHoras: N, Gargalo: L, NumModelos: N,
      NumMaquinas: N, AlertasAlta: N, ResumoFluxo: L, Anotacoes: L, TrocaHoras: N, SegurancaHoras: N,
      DemandaUnidade: T, DiasSemana: N, Status: T, CampanhaModelo: T, CampanhaQtd: N,
    },
    indexed: ["Planta", "Chave"],
  },
  yamazumi_048bfb: {
    table: "Yamazumi",
    label: "Yamazumi-048bfb",
    scope: "plant",
    columns: {
      Title: T, Chave: T, Planta: T, Linha: T, Celula: T, Descricao: L, Status: T, Revisao: N, Linhagem: L,
      CTAlvo: N, CTCenario: N, Eficiencia: N, Operadores: N, Dados: L, ModificadoPorNome: T,
    },
    indexed: ["Planta", "Chave"],
  },
  etapas_048bfb: {
    table: "Etapas",
    label: "Etapas-048bfb",
    scope: "study",
    columns: { Title: T, Chave: T, Ordem: N, CodigoBuffer: T, NomeBuffer: T, ChaveDimensionamento: T },
    indexed: ["ChaveDimensionamento"],
  },
  fluxo_048bfb: {
    table: "Fluxo",
    label: "Fluxo-048bfb",
    scope: "study",
    columns: { Title: T, ChaveModelo: T, ChaveEtapa: T, ChaveMaquina: T, PecasContenedor: N, ChaveDimensionamento: T },
    indexed: ["ChaveDimensionamento"],
  },
  maquinas_048bfb: {
    table: "Maquinas",
    label: "Maquinas-048bfb",
    scope: "study",
    columns: {
      Title: T, Chave: T, Ordem: N, OEE: N, SetupPadrao: N, LotesPorCiclo: N, Observacao: L,
      ChaveDimensionamento: T, Estacoes: N, HorasExtras: N,
    },
    indexed: ["ChaveDimensionamento"],
  },
  modelos_048bfb: {
    table: "Modelos",
    label: "Modelos-048bfb",
    scope: "study",
    columns: { Title: T, Chave: T, Ordem: N, Ativo: B, Continuo: B, Campanha: N, DemandaDia: N, ChaveDimensionamento: T },
    indexed: ["ChaveDimensionamento"],
  },
  setups_048bfb: {
    table: "Setups",
    label: "Setups-048bfb",
    scope: "study",
    columns: { Title: T, ChaveMaquina: T, De: T, Para: T, Minutos: N, ChaveDimensionamento: T },
    indexed: ["ChaveDimensionamento"],
  },
  temposciclo_048bfb: {
    table: "TemposCiclo",
    label: "TemposCiclo-048bfb",
    scope: "study",
    columns: { Title: T, ChaveMaquina: T, ChaveModelo: T, CT: N, ChaveDimensionamento: T },
    indexed: ["ChaveDimensionamento"],
  },
};

/** Max length of a `text`/`choice` column (NVARCHAR(450), indexable). */
export const TEXT_MAX = 450;

/** App owners: permanent admins of every plant; not editable from the app. */
export const OWNER_EMAILS: readonly string[] = ["enzo.londero@nexteer.com", "lucas.flor@nexteer.com"];
