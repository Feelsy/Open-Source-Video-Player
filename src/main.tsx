import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { addBreadcrumb, recordStorageFailure } from './utils/reliabilityLog';
import { setStorageFailureReporter } from './utils/runtimeValidation';
import './index.css';

setStorageFailureReporter(recordStorageFailure);
addBreadcrumb('nav', 'App boot');

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
