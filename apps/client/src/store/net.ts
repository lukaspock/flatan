import { create } from 'zustand';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface NetState {
  status: ConnectionStatus;
  setStatus: (status: ConnectionStatus) => void;
}

export const useNet = create<NetState>((set) => ({
  status: 'connecting',
  setStatus: (status) => set({ status }),
}));
