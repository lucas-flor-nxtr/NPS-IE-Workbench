import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { divisionOf, divisionsOf, plantLabel, plantsInDivision, useCatalog } from "@/lib/plants";
import { cn } from "@/lib/utils";

interface PlantPickerProps {
  /** Códigos das plantas que a pessoa pode escolher. */
  plants: string[];
  value: string;
  onChange: (plant: string) => void;
  className?: string;
  divisionClassName?: string;
  plantClassName?: string;
  /** Prefixo dos rótulos de acessibilidade, ex. "Active". */
  labelPrefix?: string;
}

// Escolha em duas etapas: Divisão e depois Planta (filtrada pela divisão).
// Quem só tem plantas de uma divisão não vê o seletor de Divisão.
export function PlantPicker({ plants, value, onChange, className, divisionClassName, plantClassName, labelPrefix }: PlantPickerProps) {
  useCatalog(); // re-renderiza quando o catálogo é carregado ou editado
  const divisions = divisionsOf(plants);
  const own = divisionOf(value);
  const division = divisions.includes(own) ? own : (divisions[0] ?? "");
  const inList = plantsInDivision(division, plants);
  const pre = labelPrefix ? `${labelPrefix} ` : "";
  return (
    <span className={cn("flex items-center gap-2", className)}>
      {divisions.length > 1 && (
        <NativeSelect
          aria-label={`${pre}division`}
          value={division}
          onChange={(e) => {
            const first = plantsInDivision(e.target.value, plants)[0];
            if (first) onChange(first);
          }}
          className={cn("w-32 font-semibold", divisionClassName)}
        >
          {divisions.map((d) => (
            <NativeSelectOption key={d} value={d}>
              {d}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <NativeSelect
        aria-label={`${pre}plant`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("w-52 font-semibold", plantClassName)}
      >
        {value && !plants.includes(value) && <NativeSelectOption value={value}>{plantLabel(value)}</NativeSelectOption>}
        {inList.map((p) => (
          <NativeSelectOption key={p} value={p}>
            {plantLabel(p)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </span>
  );
}
