import type { YStatus } from "@/lib/yamazumi-store";

// Status badges and number formats shared by the Yamazumi list and scenario pages.
export const Y_STATUS: Record<YStatus, { label: string; cls: string }> = {
  rascunho: { label: "Draft", cls: "border-neutral-300 bg-neutral-50 text-neutral-700" },
  revisao: { label: "In review", cls: "border-amber-300 bg-amber-50 text-amber-800" },
  aprovado: { label: "Approved", cls: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  obsoleto: { label: "Obsolete", cls: "border-neutral-200 bg-neutral-100 text-neutral-500 line-through" },
};
export const fmtS = (v: number | null | undefined) => (v == null ? "—" : `${v.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`);
export const fmtPct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`);
