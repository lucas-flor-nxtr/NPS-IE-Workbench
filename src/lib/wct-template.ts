// Modelo oficial em branco da tabela WCT da Nexteer (07-1-5-F53), para o usuário baixar, preencher e importar de volta.
// O arquivo fica em src/assets e o Vite o publica como um arquivo à parte (baixado só quando alguém clica).
import templateUrl from "@/assets/wct-template.xlsm?url";

export const WCT_TEMPLATE_NAME = "07-1-5-F53 WCT.xlsm";

export async function downloadWctTemplate(): Promise<void> {
  const res = await fetch(templateUrl);
  if (!res.ok) throw new Error("template");
  const blob = new Blob([await res.arrayBuffer()], { type: "application/vnd.ms-excel.sheet.macroEnabled.12" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = WCT_TEMPLATE_NAME;
  a.click();
  URL.revokeObjectURL(url);
}
