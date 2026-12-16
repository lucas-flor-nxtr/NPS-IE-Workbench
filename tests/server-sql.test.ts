// SQL text built by server/db.ts: identifiers only from the schema, values only as @parameters.
import { statementText as S } from "../server/db";
import { TABLES } from "../src/lib/data-schema";

let ok = 0, fail = 0;
const is = (cond: boolean, msg: string) => { if (cond) ok++; else { fail++; console.log("FALHA", msg); } };
const throws = (fn: () => unknown, msg: string) => { try { fn(); fail++; console.log("FALHA (não lançou)", msg); } catch { ok++; } };

const cad = TABLES.cadastros_048bfb;
is(S.deleteById(cad) === "DELETE FROM dbo.[Cadastros] WHERE [ID] = @id", "delete");
is(S.selectById(cad) === "SELECT * FROM dbo.[Cadastros] WHERE [ID] = @id", "select por id");
is(S.clear(cad) === "DELETE FROM dbo.[Cadastros]", "limpar tabela");
is(S.selectPage(cad, "([ID] > @after)") === "SELECT TOP (@size) * FROM dbo.[Cadastros] WHERE ([ID] > @after) ORDER BY [ID]", "página");
is(
  S.insert(cad, ["Title", "OEE"]) ===
    "INSERT INTO dbo.[Cadastros] ([Title], [OEE], [CreatedByEmail], [CreatedByName], [ModifiedByEmail], [ModifiedByName]) OUTPUT INSERTED.* VALUES (@v0, @v1, @byEmail, @byName, @byEmail, @byName)",
  "insert",
);
is(
  S.update(cad, ["Ativo"]) ===
    "UPDATE dbo.[Cadastros] SET [Ativo] = @v0, [Modified] = SYSUTCDATETIME(), [ModifiedByEmail] = @byEmail, [ModifiedByName] = @byName OUTPUT INSERTED.* WHERE [ID] = @id",
  "update",
);
throws(() => S.insert(cad, ["Title]; DROP TABLE x;--"]), "coluna fora do esquema é recusada");
throws(() => S.deleteById({ ...cad, table: "Usuarios]; --" }), "tabela fora do esquema é recusada");

console.log(`${ok} ok, ${fail} falha(s)`);
if (fail) process.exit(1);
