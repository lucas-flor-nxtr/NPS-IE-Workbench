import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Exportar para PDF sem biblioteca nova: usa a impressão do navegador ("Salvar como PDF").
 * O <style> só vale na impressão: esconde o menu, os botões e as abas e deixa a página em paisagem.
 */
const PRINT_CSS = `
@media print {
  @page { size: landscape; margin: 8mm; }
  html, body { background: #fff !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header, footer, [role="tablist"], [data-print-hide], [data-sonner-toaster] { display: none !important; }
  [data-slot="tabs-list"] { display: none !important; }
  .overflow-x-auto, .overflow-auto { overflow: visible !important; }
  .sticky { position: static !important; }
  section, [data-print-keep] { break-inside: avoid; }
  #conteudo { max-width: none !important; padding: 0 !important; }
}
`;

export function PrintStyles() {
  return <style>{PRINT_CSS}</style>;
}

/** Cabeçalho que só aparece no papel/PDF (o menu do app fica escondido). */
export function PrintHeader({ title, lines, raw = [], titleIsData = true }: { title: string; lines: string[]; raw?: string[]; titleIsData?: boolean }) {
  return (
    <div className="hidden border-b-2 border-primary pb-2 print:block" data-print-keep>
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">NPS/IE Workbench · Nexteer</p>
      <p className="text-lg font-semibold" {...(titleIsData ? { "data-no-translate": true } : {})}>
        {title}
      </p>
      <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        {lines.filter(Boolean).map((l) => (
          <span key={l}>{l}</span>
        ))}
        <span data-no-translate>{[...raw.filter(Boolean), new Date().toLocaleDateString()].join(" · ")}</span>
      </p>
    </div>
  );
}

/** Botão que abre a impressão do navegador; na janela, escolha "Salvar como PDF". */
export function PdfButton({ label = "Export PDF", size = "sm" }: { label?: string; size?: "sm" | "default" }) {
  return (
    <Button
      variant="outline"
      size={size}
      data-print-hide
      title="Opens the print window: choose Save as PDF as the destination."
      onClick={() => {
        toast.info("In the print window, choose “Save as PDF” as the destination.");
        // dá tempo de o aviso aparecer e de o layout de impressão ser aplicado
        window.setTimeout(() => window.print(), 250);
      }}
    >
      <Printer aria-hidden="true" /> {label}
    </Button>
  );
}
