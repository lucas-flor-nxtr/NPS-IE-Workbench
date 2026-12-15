// Idioma da interface. Padrão: inglês. A escolha fica salva no navegador de cada usuário.
export type Lang = "en" | "pt";
export const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "pt", label: "Português (BR)" },
];
function read(): Lang {
  try {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem("buffer-app-lang") : null;
    return v === "pt" ? "pt" : "en";
  } catch {
    return "en";
  }
}
export const LANG: Lang = read();
export const NUM_LOCALE = LANG === "pt" ? "pt-BR" : "en-US";
export function setLang(l: Lang) {
  try {
    localStorage.setItem("buffer-app-lang", l);
  } catch {
    /* sem armazenamento: mantém o idioma atual */
  }
  location.reload();
}
