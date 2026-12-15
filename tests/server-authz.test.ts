// Server-side authorization and row validation (server/authz.ts, server/rows.ts).
import { canEditPlant, canSetStatus, canViewPlant, canWriteAccessRow, principalFrom, viewablePlants } from "../server/authz";
import { parseCursor, parseFilter, toColumnValues, toRecord, pageSize } from "../server/rows";
import { TABLES } from "../src/lib/data-schema";

let ok = 0, fail = 0;
const is = (cond: boolean, msg: string) => { if (cond) ok++; else { fail++; console.log("FALHA", msg); } };
const throws = (fn: () => unknown, msg: string) => { try { fn(); fail++; console.log("FALHA (não lançou)", msg); } catch { ok++; } };

const owner = principalFrom("Enzo.Londero@nexteer.com", "Enzo", null);
const nobody = principalFrom("x@nexteer.com", "X", null);
const lead = principalFrom("l@nexteer.com", "L", { Perfil: "responsavel", Plantas: "89,12" });
const editor = principalFrom("e@nexteer.com", "E", { Perfil: "editor", Plantas: "89" });
const viewer = principalFrom("v@nexteer.com", "V", { Perfil: "visualizador", Plantas: "89" });

is(owner.role === "admin", "proprietário é admin sem linha");
is(principalFrom("Lucas.Flor@nexteer.com", "Lucas", null).role === "admin", "segundo proprietário é admin");
is(nobody.role === null && viewablePlants(nobody)?.length === 0, "sem linha não vê nada");
is(viewablePlants(owner) === null, "admin vê todas");
is(canViewPlant(viewer, "89") && !canEditPlant(viewer, "89"), "visualizador só vê");
is(canEditPlant(editor, "89") && !canEditPlant(editor, "12"), "editor só edita a sua planta");
is(!canSetStatus(editor, "aprovado") && canSetStatus(lead, "aprovado") && canSetStatus(editor, "rascunho"), "aprovação");
is(!canWriteAccessRow(owner, { Title: "enzo.londero@nexteer.com" }, null), "linha do proprietário é imutável");
is(!canWriteAccessRow(owner, null, { Title: "ENZO.LONDERO@nexteer.com", Perfil: "visualizador" }), "não cria linha do proprietário");
is(canWriteAccessRow(lead, null, { Title: "a@n.com", Perfil: "editor", Plantas: "89" }), "responsável cria editor na sua planta");
is(!canWriteAccessRow(lead, null, { Title: "a@n.com", Perfil: "editor", Plantas: "77" }), "responsável não cria fora da sua planta");
is(!canWriteAccessRow(lead, null, { Title: "a@n.com", Perfil: "admin", Plantas: "89" }), "responsável não cria admin");
is(!canWriteAccessRow(editor, null, { Title: "a@n.com", Perfil: "visualizador", Plantas: "89" }), "editor não gere acessos");

const cad = TABLES.cadastros_048bfb;
const f = parseFilter(cad, "Planta eq '89'");
is(f?.column === "Planta" && f.value === "89", "filtro simples");
is(parseFilter(cad, "Planta eq 'O''Brien'")?.value === "O'Brien", "aspas escapadas no filtro");
throws(() => parseFilter(cad, "Planta eq '89' or 1 eq 1"), "filtro composto é recusado");
throws(() => parseFilter(cad, "Inexistente eq '1'"), "coluna desconhecida é recusada");
const v = toColumnValues(cad, { Title: "Torno", OEE: "0,85", Ativo: "Sim", Tipo: { Value: "maquina" }, Lixo: 1 });
is(v.OEE === 0.85 && v.Ativo === true && v.Tipo === "maquina" && !("Lixo" in v), "conversão de valores");
throws(() => toColumnValues(cad, { OEE: "abc" }), "número inválido");
throws(() => toColumnValues(cad, { Title: "x".repeat(451) }), "texto longo demais");
const rec = toRecord(cad, { ID: 7, Title: "T", Tipo: "maquina", Ativo: true, Created: new Date("2026-01-02T00:00:00Z"), Modified: new Date("2026-01-02T00:00:00Z"), CreatedByEmail: "a@b", CreatedByName: "A", ModifiedByEmail: "a@b", ModifiedByName: "A" } as never);
is((rec.Tipo as { Value: string }).Value === "maquina" && rec.ID === 7, "registro no formato do conector");
is(pageSize(undefined, undefined) === 200 && pageSize(5000, undefined) === 1000, "tamanho de página");
is(parseCursor(undefined) === 0 && parseCursor("42") === 42, "cursor");
throws(() => parseCursor("1;DROP"), "cursor inválido");

console.log(`${ok} ok, ${fail} falha(s)`);
if (fail) process.exit(1);
