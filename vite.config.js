import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const REQUIRED = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'];

/** Avisa en el log si faltan las variables de Supabase (no falla: la conexión también se puede definir en la tablet). */
function checkEnv(mode) {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const missing = REQUIRED.filter((k) => !env[k]?.trim());
  const badUrl = env.VITE_SUPABASE_URL && !/^https:\/\/.+/.test(env.VITE_SUPABASE_URL.trim());
  const inCI = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES || process.env.CI);
  const report = REQUIRED.map((k) => `  ${k}: ${env[k]?.trim() ? 'OK (' + env[k].trim().length + ' caracteres)' : 'FALTA'}`).join('\n');
  if (!missing.length && !badUrl) return console.log(`[local-pos] Variables de Supabase:\n${report}`);
  const msg = `[local-pos] Faltan variables de Supabase en la compilación:\n${report}\n` +
    (badUrl ? '  VITE_SUPABASE_URL debe empezar con https://\n' : '') +
    'En Cloudflare agrégalas en Settings > Builds > Build variables and secrets (no en Runtime) y vuelve a compilar.';
  void inCI;
  console.warn(`${msg}\n(Compilando de todos modos: la URL y la llave se pueden pegar en la tablet: Conectar con la nube.)`);
}

export default defineConfig(({ mode }) => {
  checkEnv(mode);
  return {
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'La Pale · POS',
        short_name: 'La Pale POS',
        description: 'Punto de venta de la paletería (funciona sin internet)',
        lang: 'es-MX',
        theme_color: '#e85d8a',
        background_color: '#fff8f3',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,ico}'], navigateFallback: '/index.html' },
    }),
  ],
};
});
