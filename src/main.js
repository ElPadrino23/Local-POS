import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { migrateStarterCategories, seedIfEmpty } from './services/catalog.js';
import { startSync } from './sync.js';
import { start } from './ui/app.js';

registerSW({ immediate: true });

(async () => {
  await seedIfEmpty();
  await migrateStarterCategories();
  startSync();
  start();
})();
