// Planta ativa (lembrada entre sessões) e confirmação de entrada (por sessão).
import { useSyncExternalStore } from "react";

const PLANT_KEY = "buffer-app-plant";
const ENTER_KEY = "buffer-app-entered";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = (s: Storage, k: string) => {
  try {
    return s.getItem(k) ?? "";
  } catch {
    return "";
  }
};
const write = (s: Storage, k: string, v: string) => {
  try {
    s.setItem(k, v);
  } catch {
    /* armazenamento indisponível */
  }
};

export function setActivePlant(p: string) {
  write(localStorage, PLANT_KEY, p);
  emit();
}
export function enterApp(p: string) {
  write(localStorage, PLANT_KEY, p);
  write(sessionStorage, ENTER_KEY, "1");
  emit();
}
export function useStoredPlant() {
  return useSyncExternalStore(subscribe, () => read(localStorage, PLANT_KEY));
}
export function useEntered() {
  return useSyncExternalStore(subscribe, () => read(sessionStorage, ENTER_KEY) === "1");
}
