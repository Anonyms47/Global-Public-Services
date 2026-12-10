import type { Db } from "./client";
import { newId } from "../domain/errors";
import { productForEdit } from "../domain/catalog";

/**
 * Corrections ponctuelles du catalogue réel, appliquées une seule fois au démarrage.
 * Chaque correction vise une fiche précise (adresse + nom actuel) : si la fiche a déjà été
 * modifiée dans le Comptoir, elle est laissée telle quelle. L'ancienne version est conservée
 * (historique de la fiche), l'ancienne adresse redirige vers la nouvelle.
 * Jamais de changement de prix, de stock, de coût, de photo ni de statut.
 */
interface Spec {
  label: string;
  value: string;
}
export interface ProductFix {
  /** Adresse actuelle de la fiche. */
  slug: string;
  /** Nom actuel attendu (sans tenir compte de la casse ni des espaces). */
  expectName: string;
  name?: string;
  newSlug?: string;
  brand?: string;
  model?: string;
  /** Écrits seulement si la fiche n'en a pas encore. */
  specs?: Spec[];
  description?: string;
  /** Tâche ajoutée à la fiche (visible dans les alertes du Comptoir). */
  task?: string;
  /** Garantie propre à l'article, écrite seulement si la fiche n'en a pas encore. */
  warranty?: string;
}
export interface DataFix {
  id: string;
  products: ProductFix[];
}

const fromPoster = "selon l'affiche du fabricant";

const astechWarranty = "12 mois";

export const DATA_FIXES: DataFix[] = [
  {
    id: "2026-12-10-astech-montres",
    products: [
      {
        slug: "astech-iris-128-go",
        expectName: "Astech iris 128 Go",
        name: "Astech Iris 60 — 128 Go",
        newSlug: "astech-iris-60-128-go",
        brand: "Astech",
        model: "Iris 60",
        specs: [
          { label: "Stockage", value: "128 Go" },
          { label: "Mémoire vive (RAM)", value: `12 Go (${fromPoster})` },
        ],
        description: "Smartphone Astech Iris 60 avec 128 Go de stockage.",
      },
      {
        slug: "astech-s21-64-go",
        expectName: "Astech s21 64 Go",
        name: "Astech S21 — 64 Go",
        brand: "Astech",
        model: "S21",
        specs: [
          { label: "Stockage", value: "64 Go" },
          { label: "Mémoire vive (RAM)", value: `4 Go (${fromPoster})` },
        ],
        description: "Smartphone Astech S21 avec 64 Go de stockage.",
      },
      {
        slug: "astech-bro-40-128-go",
        expectName: "Astech Neo 40 128 Go",
        name: "Astech Neo 40 — 128 Go",
        newSlug: "astech-neo-40-128-go",
        brand: "Astech",
        model: "Neo 40",
        specs: [
          { label: "Stockage", value: "128 Go" },
          { label: "Mémoire vive (RAM)", value: `4 Go (${fromPoster})` },
        ],
        description: "Smartphone Astech Neo 40 avec 128 Go de stockage.",
      },
      {
        // « Authentique » : une authenticité que rien ne permet d'affirmer.
        slug: "montre-authentique",
        expectName: "Montre authentique",
        name: "Montre chronographe dorée, bracelet caoutchouc noir",
        newSlug: "montre-chronographe-doree-bracelet-caoutchouc",
        specs: [
          { label: "Type", value: "Montre chronographe" },
          { label: "Cadran", value: "Noir, deux compteurs, guichet de date" },
          { label: "Boîtier", value: "Doré, lunette à vis apparentes" },
          { label: "Bracelet", value: "Caoutchouc noir" },
        ],
        description:
          "Montre chronographe à boîtier doré et cadran noir, avec guichet de date et bracelet caoutchouc noir.",
      },
      {
        slug: "cartier",
        expectName: "Cartier",
        name: "Montre carrée à chiffres romains, bracelet cuir effet croco",
        newSlug: "montre-carree-chiffres-romains-bracelet-cuir",
      },
      {
        slug: "montre-chronographe-octogonale-bracelet-silicone",
        expectName: "Hublot Classic Fusion",
        name: "Montre chronographe à lunette octogonale, bracelet silicone",
      },
      {
        slug: "montre-chronographe-cadran-noir-lunette-tachymetre",
        expectName: "Omega Speedmaster Super Racing",
        name: "Montre chronographe à cadran noir et lunette tachymètre, bracelet cuir",
      },
      {
        // Nom et photo ne correspondent pas : la photo montre une montre connectée oraimo (filigrane d'un tiers).
        slug: "montres-hublots",
        expectName: "Montres hublots",
        task: "Nom et photo ne correspondent pas : la photo montre une montre connectée oraimo (avec le filigrane « Daouda Fall »). Photographier l'article réel en boutique et renommer la fiche selon ce qui est vendu.",
      },
    ],
  },
  {
    // Garantie confirmée par GPS le 10/12/2026.
    id: "2026-12-10-garantie-astech",
    products: [
      { slug: "astech-iris-60-128-go", expectName: "Astech Iris 60 — 128 Go", warranty: astechWarranty },
      { slug: "astech-s21-64-go", expectName: "Astech S21 — 64 Go", warranty: astechWarranty },
      { slug: "astech-neo-40-128-go", expectName: "Astech Neo 40 — 128 Go", warranty: astechWarranty },
    ],
  },
];

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export async function applyDataFixes(db: Db, fixes: DataFix[] = DATA_FIXES) {
  await db.query(
    "create table if not exists data_fixes (id text primary key, applied_at timestamptz not null default now(), report jsonb not null default '{}')",
  );
  for (const fix of fixes) {
    const done = await db.one("select 1 from data_fixes where id = $1", [fix.id]);
    if (done) continue;
    const report: Record<string, string> = {};
    for (const f of fix.products) {
      const p = await db.one<{
        id: string;
        name: string;
        specs: Spec[];
        description: string;
        brand: string;
        model: string;
        warranty: string;
        internal: { tasks?: string[] } | null;
      }>(
        "select id, name, specs, description, brand, model, warranty, internal from products where slug = $1 and not is_demo and deleted_at is null",
        [f.slug],
      );
      if (!p) {
        report[f.slug] = "introuvable";
        continue;
      }
      if (norm(p.name) !== norm(f.expectName)) {
        report[f.slug] = "déjà modifiée, laissée telle quelle";
        continue;
      }
      // Version précédente conservée (restaurable depuis l'historique de la fiche).
      const before = await productForEdit(db, p.id, { withCosts: true });
      if (before)
        await db.query("insert into product_versions (id, product_id, snapshot, user_id) values ($1,$2,$3,null)", [
          newId(),
          p.id,
          JSON.stringify(before),
        ]);
      let slug = f.slug;
      if (f.newSlug && f.newSlug !== f.slug) {
        const clash = await db.one("select 1 from products where slug = $1 and id <> $2", [f.newSlug, p.id]);
        if (!clash) {
          slug = f.newSlug;
          await db.query(
            `insert into product_slug_history (slug, product_id) values ($1, $2)
               on conflict (slug) do update set product_id = excluded.product_id`,
            [f.slug, p.id],
          );
          await db.query("delete from product_slug_history where slug = $1 and product_id = $2", [slug, p.id]);
        }
      }
      const tasks = [...(p.internal?.tasks ?? [])];
      if (f.task && !tasks.includes(f.task)) tasks.push(f.task);
      await db.query(
        `update products set
           name = $2, slug = $3, brand = $4, model = $5, specs = $6, description = $7,
           internal = coalesce(internal, '{}'::jsonb) || jsonb_build_object('tasks', $8::jsonb),
           warranty = $9,
           updated_at = now()
         where id = $1`,
        [
          p.id,
          f.name ?? p.name,
          slug,
          f.brand ?? p.brand,
          f.model && !p.model ? f.model : p.model,
          JSON.stringify(f.specs && !(p.specs ?? []).length ? f.specs : (p.specs ?? [])),
          f.description && !p.description.trim() ? f.description : p.description,
          JSON.stringify(tasks),
          f.warranty && !(p.warranty ?? "").trim() ? f.warranty : (p.warranty ?? ""),
        ],
      );
      report[f.slug] = slug !== f.slug ? `corrigée → ${slug}` : "corrigée";
    }
    await db.query("insert into data_fixes (id, report) values ($1, $2) on conflict (id) do nothing", [
      fix.id,
      JSON.stringify(report),
    ]);
    await db.query("insert into audit_log (id, action, target, detail) values ($1, $2, $3, $4)", [
      newId(),
      "catalog_data_fix",
      fix.id,
      JSON.stringify(report),
    ]);
  }
}
