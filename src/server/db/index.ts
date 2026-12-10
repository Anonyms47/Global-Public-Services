import { openDb, type Db } from "./client";
import { ensureBaseSettings } from "../domain/settings";
import { addLateDemoProducts, refreshDemoImages, seedDemo } from "../demo/seed";
import { applyDataFixes } from "./data-fixes";

export type { Db };

/** Mode démonstration : données d'exemple et comptes de démonstration autorisés. */
export function isDemoMode() {
  if (process.env.DEMO_MODE) return process.env.DEMO_MODE === "true";
  return !process.env.DATABASE_URL;
}

/**
 * Démonstration protégée : sur un déploiement Vercel, les comptes de
 * démonstration sont bridés (ni paramètres, ni équipe, ni purge, ni export)
 * et refusés dès qu'un propriétaire réel existe. GPS_PROTECT_DEMO force le choix.
 */
export function isDemoProtected() {
  if (process.env.GPS_PROTECT_DEMO) return process.env.GPS_PROTECT_DEMO === "true";
  return !!process.env.VERCEL;
}

const g = globalThis as unknown as { __gpsDb?: Promise<Db> };

async function init(): Promise<Db> {
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL manquante : renseignez l'adresse PostgreSQL dans Vercel (voir docs/mise-en-ligne.md).",
    );
  }
  const db = await openDb({
    url: process.env.DATABASE_URL,
    dataDir: process.env.PGLITE_DIR ?? ".data/pglite",
  });
  // Plusieurs instances peuvent démarrer ensemble (serverless) : l'initialisation
  // se fait dans une transaction sous verrou, une seule à la fois, tout ou rien.
  await db.tx(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(4747000)");
    await ensureBaseSettings(tx);
    // Corrections ponctuelles du catalogue réel (une seule fois chacune).
    if (!isDemoMode()) await applyDataFixes(tx);
    if (isDemoMode()) {
      await seedDemo(tx, { onlyIfEmpty: true });
      await refreshDemoImages(tx);
      await addLateDemoProducts(tx);
    }
  });
  return db;
}

/** Connexion partagée (une par processus). */
export function getDb(): Promise<Db> {
  if (!g.__gpsDb) {
    g.__gpsDb = init().catch((error) => {
      g.__gpsDb = undefined;
      throw error;
    });
  }
  return g.__gpsDb;
}
