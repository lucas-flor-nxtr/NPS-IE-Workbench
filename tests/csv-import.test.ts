// CSV import (src/lib/csv-import.ts).
import { autoMatch, buildRows, convertCell, parseCsv } from "../src/lib/csv-import";

let ok = 0, fail = 0;
const is = (cond: boolean, msg: string) => { if (cond) ok++; else { fail++; console.log("FALHA", msg); } };

const t = parseCsv('﻿Título;Planta;OEE;Ativo\r\n"Torno; CNC";89;"0,85";Sim\r\n"Diz ""oi""\nlinha 2";12;1.234,5;Não\r\n\r\n');
is(t.headers.join("|") === "Título|Planta|OEE|Ativo", "cabeçalhos com BOM e ;");
is(t.rows.length === 2, "linhas (vazias ignoradas)");
is(t.rows[0][0] === "Torno; CNC", "separador dentro de aspas");
is(t.rows[1][0] === 'Diz "oi"\nlinha 2', "aspas escapadas e quebra de linha");
const c = parseCsv("Title,Nome\na,b\n");
is(c.headers[1] === "Nome" && c.rows[0][1] === "b", "vírgula");
const m = autoMatch(["Title", "Planta", "OEE", "Ativo", "Pai"], t.headers);
is(m.Title === 0 && m.Planta === 1 && m.OEE === 2 && m.Ativo === 3 && m.Pai === -1, "correspondência automática");
is(convertCell("number", "1.234,5") === 1234.5 && convertCell("number", "1,234.5") === 1234.5 && convertCell("number", "12,5") === 12.5, "números");
is(convertCell("bool", "Não") === false && convertCell("bool", "Sim") === true, "sim/não");
is(convertCell("text", "  ") === null, "vazio vira nulo");
const rows = buildRows(t, { Title: "text", OEE: "number", Ativo: "bool" }, m);
is(rows[0].OEE === 0.85 && rows[1].Ativo === false && rows[0].Title === "Torno; CNC", "linhas montadas");

is(parseCsv("A\tB\n1\t2\n").rows[0][1] === "2", "tabulação");
console.log(`${ok} ok, ${fail} falha(s)`);
if (fail) process.exit(1);
