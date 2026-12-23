-- FluxoPlanta: ligações desenhadas à mão no fluxograma da planta (Master data -> Flowchart).
-- Uma linha por ligação. NÃO é obrigatório rodar este script: o servidor (server/db.ts, ensureSchema) cria a tabela
-- sozinho na primeira subida a partir de src/lib/data-schema.ts (entrada fluxoplanta_048bfb). Use este arquivo só se a
-- conta do banco do app não tiver permissão de criar tabelas, ou para conferir o que será criado. Pode rodar mais de
-- uma vez (cada comando só age se a tabela, coluna ou índice ainda não existir).
--
-- Colunas do negócio:
--   Planta         código da planta (ex.: 89)
--   De / Para      origem e destino da ligação: "C:<célula>" ou "M:<máquina>" (nome em minúsculas, como o app grava)
--   Familias       JSON com as famílias que passam pela ligação, ex. ["F1H","F2"]; vazio = todas
--   CriadoPorNome  quem desenhou
-- As demais colunas (Created, Modified, CreatedBy*, ModifiedBy*) são de auditoria, iguais às das outras tabelas.

IF OBJECT_ID(N'dbo.FluxoPlanta', N'U') IS NULL
CREATE TABLE dbo.[FluxoPlanta] (
  [ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
  [Title] NVARCHAR(450) NULL,
  [Planta] NVARCHAR(450) NULL,
  [De] NVARCHAR(450) NULL,
  [Para] NVARCHAR(450) NULL,
  [Familias] NVARCHAR(MAX) NULL,
  [CriadoPorNome] NVARCHAR(450) NULL,
  [Created] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  [Modified] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  [CreatedByEmail] NVARCHAR(450) NULL,
  [CreatedByName] NVARCHAR(450) NULL,
  [ModifiedByEmail] NVARCHAR(450) NULL,
  [ModifiedByName] NVARCHAR(450) NULL
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_FluxoPlanta_Planta' AND object_id = OBJECT_ID(N'dbo.FluxoPlanta'))
CREATE INDEX [IX_FluxoPlanta_Planta] ON dbo.[FluxoPlanta] ([Planta]);
GO

-- Conferência:
-- SELECT COUNT(*) FROM dbo.FluxoPlanta;