import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ExpensesPage } from './ExpensesPage.tsx';
import './styles.css';

// Two pages only, so the address is checked directly instead of adding a router library.
const isExpenses = window.location.pathname.replace(/\/$/, '') === '/expenses';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isExpenses ? (
      <ExpensesPage />
    ) : (
      <ReactFlowProvider>
        <App />
      </ReactFlowProvider>
    )}
  </StrictMode>,
);
