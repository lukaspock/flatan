// Which help window is open: the Help menu or the rules cheat sheet.
import { create } from 'zustand';

export type HelpWindow = 'menu' | 'rules' | null;

interface HelpState {
  open: HelpWindow;
  setOpen: (open: HelpWindow) => void;
}

export const useHelp = create<HelpState>((set) => ({
  open: null,
  setOpen: (open) => set({ open }),
}));
