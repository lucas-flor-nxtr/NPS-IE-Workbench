import { useEffect, useRef, useState } from "react";
import { Check, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

const OTHER = "__other__";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface Props {
  value: string;
  /** máquinas/estações dos Cadastros (a lista que a pessoa escolhe) */
  options: string[];
  /** texto da última opção, que abre o campo de texto */
  otherLabel?: string;
  /** texto de ajuda do campo de texto */
  placeholder?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
}

/**
 * Lista de escolha com os itens dos Cadastros (máquina / estação, célula…). Um nome que ainda não está lá
 * entra pela última opção ("Other…") e é cadastrado ao salvar. Só confirma o nome digitado ao sair do campo.
 */
export function NamePicker({ value, options, otherLabel = "Other (type a name)…", placeholder = "Type the machine / station name", onChange, disabled, id, "aria-label": ariaLabel, className }: Props) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing]);

  const commit = () => {
    const v = draft.trim();
    if (v) onChange(v);
    setTyping(false);
  };

  if (typing) {
    return (
      <div className="flex items-center gap-1">
        <Input ref={inputRef} id={id} aria-label={ariaLabel} autoComplete="off" placeholder={placeholder} value={draft} className={className} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
        <Button type="button" variant="ghost" size="sm" aria-label="Use this name" title="Use this name" onMouseDown={(e) => e.preventDefault()} onClick={commit}>
          <Check aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="sm" aria-label="Choose from the list" title="Choose from the list" onMouseDown={(e) => e.preventDefault()} onClick={() => setTyping(false)}>
          <List aria-hidden="true" />
        </Button>
      </div>
    );
  }

  const match = options.find((o) => same(o, value));
  const current = match ?? value;
  return (
    <NativeSelect
      id={id}
      aria-label={ariaLabel}
      disabled={disabled}
      value={current}
      className={className}
      onChange={(e) => {
        if (e.target.value === OTHER) {
          setDraft("");
          setTyping(true);
        } else onChange(e.target.value);
      }}
    >
      <NativeSelectOption value="">—</NativeSelectOption>
      {!match && value.trim() && <NativeSelectOption value={value}>{value}</NativeSelectOption>}
      {options.map((o) => (
        <NativeSelectOption key={o} value={o}>
          {o}
        </NativeSelectOption>
      ))}
      <NativeSelectOption value={OTHER}>{otherLabel}</NativeSelectOption>
    </NativeSelect>
  );
}
