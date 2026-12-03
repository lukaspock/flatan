import { create } from 'zustand';
import { translateServerText as tr } from '../i18n.serverText';

export interface Toast {
  id: number;
  kind: 'error' | 'info';
  text: string;
}

interface ToastState {
  toasts: Toast[];
  push: (kind: Toast['kind'], text: string) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (kind, text) => {
    text = tr(text);
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text), { id, kind, text }] }));
    setTimeout(() => get().dismiss(id), 7000);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Show a visible, plain-language error. Every failed network call ends up here. */
export const toastError = (text: string) => useToasts.getState().push('error', text);
export const toastInfo = (text: string) => useToasts.getState().push('info', text);
