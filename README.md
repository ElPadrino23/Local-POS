# La Pale · POS

Punto de venta para la paletería. **Funciona con y sin internet** (PWA): todo se guarda primero en el
dispositivo y se respalda en Supabase cuando hay conexión.

## Qué hace

- **Perfiles rápidos**: cada empleado toca su nombre y vende. Sin contraseña.
- **Dueña con 2 perfiles**: *Ventas* (rápido) y *Admin* (🔒 con contraseña). Admin cierra solo tras 5 min sin uso.
- **Venta**: toca productos, cobra, calcula cambio. Cancelar una venta pide la contraseña de la dueña.
- **Fabricación**: cada receta descuenta materia prima del inventario y suma producto terminado.
- **Entradas / salidas de dinero**: las ventas entran solas; las salidas (proveedores, sueldos, servicios, retiros) solo desde Admin.
- **Corte de caja**: compara lo que *debe haber* contra lo contado y guarda la diferencia.
- **Reportes** de día / semana / mes: ventas, dinero por categoría, qué se fabricó y qué materia prima se usó.
- **CSV** (abre en Excel): entradas y salidas de dinero, ventas por producto, fabricación e inventario.

## Puesta en marcha

```bash
npm install
npm run dev        # desarrollo
npm test           # pruebas de la lógica
npm run build      # versión para publicar (carpeta dist/)
```

### Conectar Supabase

1. En Supabase: **SQL Editor → New query**, pega `supabase/schema.sql` y ejecuta.
2. **Authentication → Users → Add user**: crea un usuario (correo + contraseña) para la tienda.
   Desactiva *Allow new users to sign up* (Authentication → Sign In / Providers) para que nadie más pueda crear cuentas.
3. Copia `.env.example` a `.env.local` y llena `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`
   (Project Settings → API). **No subas `.env.local` al repo** (ya está en `.gitignore`).
4. Abre la app y toca el indicador "Nube sin conectar" para iniciar sesión con ese usuario, una sola vez.

Las tablas solo aceptan usuarios con sesión iniciada (RLS), así que la llave pública `anon` no da acceso a los datos.

### Publicar en Cloudflare (Workers)

La app es solo archivos estáticos, así que se publica como Worker con *static assets* (`wrangler.jsonc`).

1. Cloudflare → **Workers & Pages → Create → Import a repository** → elige este repo, rama `main`.
2. Build command: `npm run build` · Deploy command: `npx wrangler deploy` (el predeterminado).
3. **Settings → Variables and secrets → Build** (variables de *compilación*, no de ejecución): agrega
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`. Cada push a `main` vuelve a publicar solo.
4. Abre la URL `*.workers.dev` (o tu dominio) en la tablet **con internet**, toca **Conectar ahora** e inicia sesión con el
   usuario de la tienda: se descarga el catálogo y los perfiles. Luego *Instalar app / Agregar a pantalla de inicio*.
   Desde entonces abre y vende sin internet.

Para publicar a mano desde tu computadora: `npm run build && npx wrangler deploy`.

## Cómo funciona la sincronización

- Cada cambio se guarda en IndexedDB y entra a una bandeja de salida; se sube a Supabase en cuanto hay internet y sesión.
- El inventario es un libro de movimientos (solo se agregan filas) y el dinero es un libro de entradas/salidas,
  así que no hay conflictos entre lo local y la nube.
- Si el dispositivo se borra o cambias de equipo, al iniciar sesión en la nube con la base local vacía se restaura todo.
- Diseñado para **un solo dispositivo**: no hay resolución de conflictos entre varios equipos escribiendo a la vez.

## Estructura

`src/services/` lógica (ventas, inventario, caja, reportes, CSV) · `src/ui/` pantallas · `src/db.js` base local ·
`src/sync.js` Supabase · `supabase/schema.sql` tablas · `tests/` pruebas.
