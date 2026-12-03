import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initNet } from './net/socket';
import './style.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

// Dev harness: `?harness=board` renders the board with mock data instead of the real app.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('harness') === 'board') {
  void import('./dev/BoardHarness').then(({ BoardHarness }) => {
    root.render(
      <StrictMode>
        <BoardHarness />
      </StrictMode>,
    );
  });
} else {
  initNet();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
