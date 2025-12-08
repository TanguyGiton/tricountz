/**
 * Firebase Cloud Functions pour Tricountz
 *
 * SÉCURITÉ: La liste des tricounts est stockée en localStorage côté client.
 * Le backend ne permet pas de lister tous les tricounts - on accède aux données
 * uniquement si on connaît le code du tricount.
 *
 * Fonctions disponibles :
 * 1. generateKey - Génère les clés RSA au format PKCS1
 * 2. authenticate - Authentifie auprès de l'API Tricount
 * 3. tricountProxy - Proxy vers l'API Tricount
 * 4. addTricount - Ajoute un tricount et crée le snapshot initial
 * 5. syncTricount - Synchronise un tricount et détecte les changements
 * 6. getAuditHistory - Récupère l'historique d'audit
 * 7. removeTricount - Supprime l'historique d'un tricount
 * 8. syncAllTricounts - Tâche cron pour synchroniser les tricounts actifs
 */

import {setGlobalOptions} from "firebase-functions";
import {onRequest} from "firebase-functions/https";
import {onSchedule} from "firebase-functions/scheduler";
import {initializeApp} from "firebase-admin/app";
import {getFirestore, FieldValue} from "firebase-admin/firestore";

import {generateRSAKeyPair} from "./crypto";
import {corsHeaders, TRICOUNT_API_BASE, getRequestHeaders} from "./config";
import {authenticateWithTricount, fetchTricountData} from "./tricount-api";
import {createSnapshot, createLightweightSnapshot} from "./snapshot";
import {diffLightSnapshots} from "./diff";
import {generateInitialHistory} from "./history";
import type {LightweightSnapshot} from "./types";

// Initialiser Firebase Admin
initializeApp();
const db = getFirestore();

// Limite le nombre d'instances et déploie en Europe (Paris)
setGlobalOptions({maxInstances: 10, region: "europe-west9"});

// ============================================================================
// Cloud Functions
// ============================================================================

/**
 * Génère une clé RSA au format PKCS1
 */
export const generateKey = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({error: "Method not allowed"});
    return;
  }

  try {
    const {publicKeyPem, appInstallationId} = generateRSAKeyPair();
    response.status(200).json({publicKey: publicKeyPem, appInstallationId});
  } catch (error) {
    console.error("Error generating RSA key:", error);
    response.status(500).json({error: "Failed to generate RSA key"});
  }
});

/**
 * Authentifie l'application auprès de l'API Tricount
 */
export const authenticate = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({error: "Method not allowed"});
    return;
  }

  try {
    const auth = await authenticateWithTricount();
    response.status(200).json({success: true, ...auth});
  } catch (error) {
    console.error("Authentication error:", error);
    response.status(500).json({error: "Authentication failed"});
  }
});

/**
 * Proxy pour les requêtes vers l'API Tricount
 */
export const tricountProxy = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  try {
    const urlPath = request.path || "";
    const targetUrl = `${TRICOUNT_API_BASE}${urlPath}${request.url.includes("?") ? request.url.substring(request.url.indexOf("?")) : ""}`;

    const proxyHeaders: Record<string, string> = {...getRequestHeaders()};
    if (request.headers["x-bunq-client-authentication"]) {
      proxyHeaders["X-Bunq-Client-Authentication"] = request.headers["x-bunq-client-authentication"] as string;
    }
    if (request.headers["app-id"]) {
      proxyHeaders["app-id"] = request.headers["app-id"] as string;
    }

    const fetchOptions: RequestInit = {method: request.method, headers: proxyHeaders};
    if (request.method !== "GET" && request.method !== "HEAD") {
      fetchOptions.body = JSON.stringify(request.body);
    }

    const proxyResponse = await fetch(targetUrl, fetchOptions);
    const data = await proxyResponse.json();
    response.status(proxyResponse.status).json(data);
  } catch (error) {
    console.error("Proxy error:", error);
    response.status(500).json({error: "Proxy request failed"});
  }
});

/**
 * Synchronise un tricount et détecte les changements
 */
export const syncTricount = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({error: "Method not allowed"});
    return;
  }

  try {
    const {tricountKey} = request.body;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Authentifier
    const auth = await authenticateWithTricount();

    // Récupérer les données du tricount
    const tricount = await fetchTricountData(tricountKey, auth);

    // Créer les snapshots (complet pour diff, léger pour stockage)
    const newSnapshot = createSnapshot(tricountKey, tricount);
    const newLightSnapshot = createLightweightSnapshot(tricountKey, tricount);

    // Récupérer l'ancien snapshot LÉGER depuis Firestore
    const tricountDoc = await db.collection("tricounts").doc(tricountKey).get();
    const oldLightSnapshot = tricountDoc.exists ? (tricountDoc.data()?.lightSnapshot as LightweightSnapshot | undefined) : null;

    // Calculer les différences en utilisant les snapshots légers
    const changes = diffLightSnapshots(oldLightSnapshot || null, newLightSnapshot, tricountKey);

    // Sauvegarder dans Firestore
    const batch = db.batch();

    // Mettre à jour le document principal du tricount avec le snapshot LÉGER
    const tricountRef = db.collection("tricounts").doc(tricountKey);
    batch.set(tricountRef, {
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      lastSyncAt: FieldValue.serverTimestamp(),
      lightSnapshot: newLightSnapshot, // Utiliser le snapshot léger !
    }, {merge: true});

    // Sauvegarder chaque changement dans la sous-collection history
    for (const change of changes) {
      const changeRef = db.collection("tricounts").doc(tricountKey).collection("history").doc(change.id);
      batch.set(changeRef, change);
    }

    await batch.commit();

    response.status(200).json({
      success: true,
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      changesDetected: changes.length,
      changes,
      // Inclure le snapshot complet pour éviter un 2ème appel API
      snapshot: newSnapshot,
    });
  } catch (error) {
    console.error("Sync error:", error);
    response.status(500).json({
      error: "Sync failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

/**
 * Ajoute un tricount à la liste des tricounts surveillés
 * Peut aussi regénérer l'historique si regenerateHistory=true
 */
export const addTricount = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({error: "Method not allowed"});
    return;
  }

  try {
    const {tricountKey, regenerateHistory} = request.body;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Authentifier et récupérer les infos du tricount
    const auth = await authenticateWithTricount();
    const tricount = await fetchTricountData(tricountKey, auth);
    const newLightSnapshot = createLightweightSnapshot(tricountKey, tricount);

    // Générer l'historique initial basé sur les dates de création
    const initialHistory = generateInitialHistory(tricountKey, tricount);

    // Si regenerateHistory est demandé, supprimer l'ancien historique
    const tricountRef = db.collection("tricounts").doc(tricountKey);
    if (regenerateHistory) {
      const oldHistory = await tricountRef.collection("history").get();
      const deleteBatch = db.batch();
      oldHistory.docs.forEach((doc) => deleteBatch.delete(doc.ref));
      await deleteBatch.commit();
      console.log(`Deleted ${oldHistory.size} old history entries for ${tricountKey}`);
    }

    // Sauvegarder dans Firestore avec batch
    const batch = db.batch();

    // Document principal du tricount
    batch.set(tricountRef, {
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      addedAt: FieldValue.serverTimestamp(),
      lastSyncAt: FieldValue.serverTimestamp(),
      lightSnapshot: newLightSnapshot, // Utiliser le snapshot léger
      syncEnabled: true,
    }, {merge: !regenerateHistory}); // merge seulement si pas de regenerate

    // Sauvegarder l'historique initial
    for (const change of initialHistory) {
      const changeRef = tricountRef.collection("history").doc(change.id);
      batch.set(changeRef, change);
    }

    await batch.commit();

    response.status(200).json({
      success: true,
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      initialHistoryCount: initialHistory.length,
      regenerated: !!regenerateHistory,
    });
  } catch (error) {
    console.error("Add tricount error:", error);
    response.status(500).json({error: "Failed to add tricount", message: error instanceof Error ? error.message : "Unknown error"});
  }
});

/**
 * Récupère l'historique d'audit d'un tricount
 */
export const getAuditHistory = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  try {
    const tricountKey = request.query.tricountKey as string;
    const limitParam = request.query.limit as string;
    // Par défaut, récupérer tout l'historique (pas de limite)
    const limit = limitParam ? parseInt(limitParam) : 0;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Récupérer l'historique depuis Firestore
    let query = db
      .collection("tricounts")
      .doc(tricountKey)
      .collection("history")
      .orderBy("timestamp", "desc");

    // Appliquer la limite seulement si spécifiée
    if (limit > 0) {
      query = query.limit(limit);
    }

    const historySnapshot = await query.get();
    const changes = historySnapshot.docs.map((doc) => doc.data());

    // Récupérer les infos du tricount
    const tricountDoc = await db.collection("tricounts").doc(tricountKey).get();
    const tricountData = tricountDoc.data();

    response.status(200).json({
      tricountKey,
      name: tricountData?.name,
      lastSyncAt: tricountData?.lastSyncAt?.toDate?.()?.toISOString(),
      totalChanges: changes.length,
      changes,
    });
  } catch (error) {
    console.error("Get history error:", error);
    response.status(500).json({error: "Failed to get history"});
  }
});

/**
 * Supprime un tricount et son historique de Firestore
 * Note: La liste des tricounts est gérée en localStorage côté client
 */
export const removeTricount = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "DELETE" && request.method !== "POST") {
    response.status(405).json({error: "Method not allowed"});
    return;
  }

  try {
    const tricountKey = request.body.tricountKey || request.query.tricountKey;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Supprimer le tricount et son historique
    const historySnapshot = await db.collection("tricounts").doc(tricountKey).collection("history").get();
    const batch = db.batch();

    historySnapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
    });

    batch.delete(db.collection("tricounts").doc(tricountKey));
    await batch.commit();

    response.status(200).json({success: true, tricountKey});
  } catch (error) {
    console.error("Remove tricount error:", error);
    response.status(500).json({error: "Failed to remove tricount"});
  }
});

/**
 * Tâche cron pour synchroniser tous les tricounts automatiquement
 * S'exécute une fois par jour à 8h00
 */
export const syncAllTricounts = onSchedule({
  schedule: "every day 08:00",
  timeZone: "Europe/Paris",
  region: "europe-west1", // Cloud Scheduler ne supporte pas europe-west9
}, async () => {
  console.log("Starting scheduled sync of all tricounts...");

  try {
    // Récupérer tous les tricounts avec syncEnabled = true
    const tricountsSnapshot = await db
      .collection("tricounts")
      .where("syncEnabled", "==", true)
      .get();

    console.log(`Found ${tricountsSnapshot.size} tricounts to sync`);

    // Authentifier une seule fois
    const auth = await authenticateWithTricount();

    let successCount = 0;
    let errorCount = 0;

    for (const doc of tricountsSnapshot.docs) {
      const tricountKey = doc.id;

      try {
        // Récupérer les données du tricount
        const tricount = await fetchTricountData(tricountKey, auth);
        const newLightSnapshot = createLightweightSnapshot(tricountKey, tricount);

        // Récupérer l'ancien snapshot léger
        const oldLightSnapshot = doc.data()?.lightSnapshot as LightweightSnapshot | undefined;

        // Calculer les différences
        const changes = diffLightSnapshots(oldLightSnapshot || null, newLightSnapshot, tricountKey);

        // Sauvegarder
        const batch = db.batch();

        batch.update(doc.ref, {
          name: tricount.title,
          currency: tricount.currency,
          participantsCount: tricount.participants.length,
          expensesCount: tricount.expenses.length,
          lastSyncAt: FieldValue.serverTimestamp(),
          lightSnapshot: newLightSnapshot, // Utiliser le snapshot léger
        });

        for (const change of changes) {
          const changeRef = doc.ref.collection("history").doc(change.id);
          batch.set(changeRef, change);
        }

        await batch.commit();

        console.log(`Synced ${tricountKey}: ${changes.length} changes detected`);
        successCount++;
      } catch (error) {
        console.error(`Failed to sync ${tricountKey}:`, error);
        errorCount++;
      }
    }

    console.log(`Sync complete: ${successCount} success, ${errorCount} errors`);
  } catch (error) {
    console.error("Scheduled sync failed:", error);
    throw error;
  }
});
