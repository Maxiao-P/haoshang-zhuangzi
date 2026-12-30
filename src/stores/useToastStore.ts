import { create } from 'zustand';

export interface ToastItem {
  id: number;
  message: string;
  action?: { label: string; onClick: () => void };
}

interface ToastState {
  items: ToastItem[];
  push: (message: string, action?: ToastItem['action']) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (message, action) => {
    const id = nextId++;
    set((s) => ({ items: [...s.items, { id, message, action }] }));
    setTimeout(
      () => {
        set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
      },
      action ? 5000 : 3200,
    );
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));
