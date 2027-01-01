import '@fontsource-variable/saira/wdth.css';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import './ui/ui.css';

createRoot(document.getElementById('root')!).render(<App />);
