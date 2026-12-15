// Diagnóstico sanitizado para chamadas de conector: só operação, modo da ligação e status HTTP.
type DiagnosticBindingScope = "table" | "action";

export function diagnosticHttpStatus(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return value >= 100 && value <= 599 ? value : undefined;
}

export function logConnectorFailure(operation: string, bindingScope: DiagnosticBindingScope, error: unknown): void {
  const fields = typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  console.error("connector operation failed", {
    operation,
    bindingScope,
    status: diagnosticHttpStatus(fields.status),
  });
}

// Literal de texto OData: apóstrofos são duplicados. O campo e o operador ficam fixos no código.
export function escapeODataStringLiteral(value: string): string {
  return value.replaceAll("'", "''");
}

// Valor de exibição vindo do conector: só texto, número ou booleano; o resto não é renderizado.
export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "Não informado";
  if (typeof value === "string") return value.trim() || "Não informado";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "Indisponível";
}
