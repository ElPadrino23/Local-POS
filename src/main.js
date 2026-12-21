import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { migrateProfileColors, migrateStarterCategories, seedIfEmpty } from './services/catalog.js';
import { startSync } from './sync.js';
import { start } from './ui/app.js';
import { applyPrefs } from './ui/prefs.js';

applyPrefs();
registerSW({ immediate: true });

(async () => {
  await seedIfEmpty();
  await migrateStarterCategories();
  await migrateProfileColors();
  startSync();
  start();
})();
