// Cria sozinho, na planta 89, os estudos da Jaqueta e do Gear e os cadastros que eles usam.
// Roda uma vez por sessão, só para quem edita a planta 89, e nunca duplica: um estudo só é criado
// se a planta ainda não tem outro com a mesma chave, o mesmo nome ou a mesma célula.
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Dimensionamentos_048bfbService } from "../../generated/services/Dimensionamentos_048bfbService";
import { canEdit, type Me } from "./access";
import { hasCell } from "./cells";
import { addDictItem, dictKey, fetchDictionary, sameName } from "./dictionary";
import { analyzeFlow } from "./flow-engine";
import { recommendFlow } from "./flow-recommend";
import type { Scenario } from "./buffer-engine";
import {
  GEAR_KEY,
  GEAR_META,
  JAQUETA_KEY,
  JAQUETA_META,
  PLANT_89,
  gearScenario,
  jaquetaScenario,
  plant89Dictionary,
} from "./plant89-data";
import {
  buildSnapshot,
  emptyRows,
  headerFromRow,
  INDEX_QUERY_PREFIX,
  saveDimensionamento,
  summarize,
  type HeaderInfo,
  type Meta,
  type SpRow,
} from "./scenario-store";

const SESSION_FLAG = "plant89-seed-v1";
const BY = "Initial load";

interface SeedStudy {
  key: string;
  scenario: Scenario;
  meta: Meta;
}
const studies = (): SeedStudy[] => [
  { key: JAQUETA_KEY, scenario: jaquetaScenario(), meta: { planta: PLANT_89, status: "rascunho", ...JAQUETA_META } },
  { key: GEAR_KEY, scenario: gearScenario(), meta: { planta: PLANT_89, status: "rascunho", ...GEAR_META } },
];

async function plantHeaders(): Promise<HeaderInfo[]> {
  const r = await Dimensionamentos_048bfbService.getAll({ filter: `Planta eq '${PLANT_89}'`, top: 500 });
  if (!r.success) throw r.error;
  return (r.data ?? []).map((x) => headerFromRow(x as unknown as SpRow)).filter((h): h is HeaderInfo => h !== null);
}

/** Retorna true se criou alguma coisa. */
export async function ensurePlant89Seed(): Promise<boolean> {
  let changed = false;
  const headers = await plantHeaders();
  for (const s of studies()) {
    const exists = headers.some((h) => h.key === s.key || sameName(h.settings.name, s.scenario.name) || hasCell(h.meta.celula, s.meta.celula));
    if (exists) continue;
    const fa = analyzeFlow(s.scenario);
    const summary = summarize(s.scenario, fa, recommendFlow(s.scenario, fa));
    const report = await saveDimensionamento({ key: s.key, sc: s.scenario, meta: s.meta, summary, snapshot: buildSnapshot(emptyRows()), header: null });
    if (report.headerFailed) throw new Error("seed-failed");
    changed = true;
  }
  // Cadastros: só quando a planta ainda não tem nenhum, para não refazer o que alguém apagou ou juntou.
  const dict = await fetchDictionary(PLANT_89);
  if (dict.length === 0) {
    for (const it of plant89Dictionary()) await addDictItem(PLANT_89, it, BY);
    changed = true;
  }
  return changed;
}

let started = false;
/** Monta no shell: cria os estudos iniciais da planta 89 para quem pode editá-la. */
export function usePlant89Seed(me: Me | undefined) {
  const qc = useQueryClient();
  const allowed = !!me && canEdit(me, PLANT_89);
  useEffect(() => {
    if (!allowed || started) return;
    try {
      if (sessionStorage.getItem(SESSION_FLAG)) return;
    } catch {
      /* armazenamento indisponível */
    }
    started = true;
    ensurePlant89Seed()
      .then((changed) => {
        try {
          sessionStorage.setItem(SESSION_FLAG, "1");
        } catch {
          /* armazenamento indisponível */
        }
        if (changed) {
          void qc.invalidateQueries({ queryKey: INDEX_QUERY_PREFIX });
          void qc.invalidateQueries({ queryKey: dictKey(PLANT_89) });
        }
      })
      .catch(() => {
        started = false; // tenta de novo na próxima montagem
      });
  }, [allowed, qc]);
}
