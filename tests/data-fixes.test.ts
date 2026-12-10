import { describe, expect, it } from "vitest";
import { demoDb } from "./helpers";
import { applyDataFixes, DATA_FIXES } from "@/server/db/data-fixes";
import { productSlugRedirect } from "@/server/domain/catalog";

describe("corrections ponctuelles du catalogue", () => {
  it("corrige les fiches visées une seule fois, garde l'historique et redirige l'ancienne adresse", async () => {
    const db = await demoDb();
    const add = (id: string, slug: string, name: string, extra = "") =>
      db.query(
        `insert into products (id, slug, name, status, published_at${extra ? ", description" : ""})
         values ($1, $2, $3, 'published', now()${extra ? ", $4" : ""})`,
        extra ? [id, slug, name, extra] : [id, slug, name],
      );
    await add("fx-iris", "astech-iris-128-go", "Astech iris 128 Go");
    await add("fx-montre", "montre-authentique", "Montre authentique renommée par GPS");
    await add("fx-hub", "montres-hublots", "Montres hublots", "Texte saisi par GPS");
    await db
      .query(
        "insert into variants (id, product_id, sku, price, options) values ('fx-v', 'fx-iris', 'FX-IRIS', 90000, '{}')",
      )
      .catch(() => {});
    const priceBefore = await db.one<{ price: number }>("select price from variants where product_id = 'fx-iris'");

    await applyDataFixes(db);

    const iris = await db.one<{
      name: string;
      slug: string;
      brand: string;
      model: string;
      specs: unknown[];
      description: string;
    }>("select name, slug, brand, model, specs, description from products where id = 'fx-iris'");
    expect(iris).toMatchObject({
      name: "Astech Iris 60 — 128 Go",
      slug: "astech-iris-60-128-go",
      brand: "Astech",
      model: "Iris 60",
    });
    expect(iris?.specs.length).toBe(2);
    expect(iris?.description).toMatch(/Iris 60/);
    // Garantie confirmée par GPS, ajoutée par la seconde correction.
    expect(
      (await db.one<{ warranty: string }>("select warranty from products where id = 'fx-iris'"))?.warranty,
    ).toMatch(/^12 mois/);
    expect(await productSlugRedirect(db, "astech-iris-128-go")).toBe("astech-iris-60-128-go");
    expect(
      (await db.one<{ n: number }>("select count(*)::int n from product_versions where product_id = 'fx-iris'"))?.n,
    ).toBe(2); // une version par correction appliquée (nom puis garantie)
    // Prix inchangé.
    expect(await db.one<{ price: number }>("select price from variants where product_id = 'fx-iris'")).toEqual(
      priceBefore,
    );

    // Fiche déjà modifiée par GPS : laissée telle quelle.
    expect((await db.one<{ name: string }>("select name from products where id = 'fx-montre'"))?.name).toBe(
      "Montre authentique renommée par GPS",
    );
    // Tâche ajoutée, texte existant conservé.
    const hub = await db.one<{ description: string; internal: { tasks: string[] } }>(
      "select description, internal from products where id = 'fx-hub'",
    );
    expect(hub?.description).toBe("Texte saisi par GPS");
    expect(hub?.internal.tasks.join(" ")).toMatch(/Nom et photo ne correspondent pas/);

    // Une seule fois : un second passage ne change rien.
    await db.query("update products set name = 'Astech iris 128 Go', slug = 'astech-iris-128-go' where id = 'fx-iris'");
    await applyDataFixes(db);
    expect((await db.one<{ name: string }>("select name from products where id = 'fx-iris'"))?.name).toBe(
      "Astech iris 128 Go",
    );
    const report = await db.one<{ report: Record<string, string> }>("select report from data_fixes where id = $1", [
      DATA_FIXES[0].id,
    ]);
    expect(report?.report["montre-authentique"]).toMatch(/laissée/);
    expect(report?.report["cartier"]).toBe("introuvable");
  });
});
