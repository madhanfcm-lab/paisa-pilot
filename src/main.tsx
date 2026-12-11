import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { IdbDatabase } from './storage/idb';
import './ui/styles.css';

async function boot() {
  const root = createRoot(document.getElementById('root') as HTMLElement);
  try {
    const db = await IdbDatabase.open();
    root.render(<StrictMode><App db={db} /></StrictMode>);
  } catch {
    root.render(
      <div className="lock"><div className="card" role="alert"><h2>Could not open local storage</h2>
        <p className="muted">This browser blocked IndexedDB (private windows often do). Open the app in a normal window.</p></div></div>,
    );
  }
}
void boot();
