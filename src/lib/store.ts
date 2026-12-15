import { create } from "zustand";

// Estado global do cliente: só o aviso de alterações não salvas, lido pelo menu do topo
// antes de sair de um dimensionamento. Dados do SharePoint ficam no TanStack Query.
interface AppState {
  unsaved: boolean;
  setUnsaved: (unsaved: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  unsaved: false,
  setUnsaved: (unsaved) => set({ unsaved }),
}));
