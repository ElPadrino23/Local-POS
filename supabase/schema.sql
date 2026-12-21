-- Local-POS · esquema de Supabase
-- Pégalo completo en: Supabase > SQL Editor > New query > Run.
-- Es seguro correrlo más de una vez.
--
-- Diseño: el dispositivo de la tienda es la fuente principal; Supabase es el respaldo y la base
-- para reportes. No hay llaves foráneas a propósito: la app sube las filas por lotes y sin
-- importar el orden exacto nunca debe quedarse trabada.

create table if not exists public.settings (
  id text primary key,
  value jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key,
  name text not null,
  kind text not null check (kind in ('employee','owner_sales','owner_admin')),
  color text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key,
  name text not null,
  price numeric(12,2) not null,
  category text,                        -- para agrupar en la pantalla de venta (Aguas, Trolles…)
  variant text,                         -- tamaño o tipo (Chica, Grande, Preparado…)
  recipe jsonb not null default '[]',   -- [{ingredient_id, qty}] por unidad fabricada
  track_stock boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Para proyectos creados con la primera versión de este archivo:
alter table public.products add column if not exists category text;
alter table public.products add column if not exists variant text;

create table if not exists public.ingredients (
  id uuid primary key,
  name text not null,
  unit text not null default 'pza',
  min_stock numeric(14,3) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key,
  profile_id uuid,
  total numeric(12,2) not null,
  received numeric(12,2) not null,
  "change" numeric(12,2) not null default 0,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sale_items (
  id uuid primary key,
  sale_id uuid not null,
  product_id uuid,
  name text not null,
  price numeric(12,2) not null,
  qty integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Todo el dinero que entra (in) y sale (out) de la caja.
create table if not exists public.movements (
  id uuid primary key,
  type text not null check (type in ('in','out')),
  category text not null,
  concept text not null,
  amount numeric(12,2) not null check (amount > 0),
  profile_id uuid,
  ref_id uuid,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.productions (
  id uuid primary key,
  product_id uuid not null,
  product_name text,
  qty integer not null,
  profile_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Libro de inventario (solo se agregan filas): la existencia es la suma de qty.
create table if not exists public.stock_moves (
  id uuid primary key,
  item_type text not null check (item_type in ('ingredient','product')),
  item_id uuid not null,
  qty numeric(14,3) not null,
  reason text not null,
  ref_id uuid,
  profile_id uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cash_cuts (
  id uuid primary key,
  period_start timestamptz,
  opening numeric(12,2) not null,
  ins numeric(12,2) not null,
  outs numeric(12,2) not null,
  expected numeric(12,2) not null,
  counted numeric(12,2) not null,
  difference numeric(12,2) not null,
  profile_id uuid,
  note text,
  summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sales_created_idx on public.sales (created_at);
create index if not exists sale_items_sale_idx on public.sale_items (sale_id);
create index if not exists movements_created_idx on public.movements (created_at);
create index if not exists stock_moves_item_idx on public.stock_moves (item_id);

-- Seguridad: solo usuarios con sesión iniciada (el usuario de la tienda) pueden leer/escribir.
do $$
declare t text;
begin
  foreach t in array array['settings','profiles','products','ingredients','sales','sale_items',
                           'movements','productions','stock_moves','cash_cuts']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "tienda_autenticada" on public.%I', t);
    execute format('create policy "tienda_autenticada" on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
