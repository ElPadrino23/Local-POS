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
- **Varias personas a la vez** en la misma tablet (una pestaña por perfil, cada una con su venta en curso).
- **Accesibilidad**: botón **Aa** para texto grande / muy grande y alto contraste; navegación por teclado, foco visible,
  lectores de pantalla (WCAG 2.2 AA verificado con axe-core), respeta "reducir movimiento".
- Respaldo manual en JSON, impresión del corte y de los reportes, aviso de insumos por acabarse y lista de primeros pasos.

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
   Desactiva *Allow new users to sign up* para que nadie más pueda crear cuentas.
3. **Project Settings → API**: copia la *Project URL* y la llave **pública** (`anon` o `publishable`).
   **Nunca** uses la `secret` ni la `service_role` (la app las rechaza).
4. En la app: toca el indicador de la nube (o **Conectar ahora**) y pega la URL, la llave, y el correo y contraseña del paso 2.
   Se guarda en el navegador de ese dispositivo; **no hace falta configurar nada en el hosting**.

Opcional: en vez del paso 4 puedes compilar la URL y la llave dentro de la app con `.env.local`
(`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`; ver `.env.example`) o como *Build variables* en Cloudflare.

Las tablas solo aceptan usuarios con sesión iniciada (RLS), así que la llave pública no da acceso a los datos.

### Publicar en Cloudflare (Workers)

La app es solo archivos estáticos, así que se publica como Worker con *static assets* (`wrangler.jsonc`).

1. Cloudflare → **Workers & Pages → Create → Import a repository** → elige este repo, rama `main`.
2. Build command: `npm run build` · Deploy command: `npx wrangler deploy` (el predeterminado).
3. Cada push a `main` vuelve a publicar solo. (Las variables `VITE_SUPABASE_*` son opcionales: la conexión se puede pegar en la tablet.)
4. Abre la URL `*.workers.dev` (o tu dominio) en la tablet **con internet**, toca **Conectar ahora**, pega la URL y la llave de
   Supabase e inicia sesión con el usuario de la tienda: se descarga el catálogo y los perfiles. Luego *Instalar app / Agregar a pantalla de inicio*.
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
