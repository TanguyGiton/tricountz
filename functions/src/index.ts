/**
 * Firebase Cloud Functions pour Tricountz
 *
 * Ces fonctions servent de proxy pour l'API Tricount et gèrent l'audit :
 * 1. generateKey - Génère les clés RSA au format PKCS1
 * 2. authenticate - Authentifie auprès de l'API Tricount
 * 3. tricountProxy - Proxy vers l'API Tricount
 * 4. syncTricount - Synchronise un tricount et détecte les changements
 * 5. syncAllTricounts - Tâche cron pour synchroniser tous les tricounts
 * 6. getAuditHistory - Récupère l'historique d'audit
 */

import {setGlobalOptions} from "firebase-functions";
import {onRequest} from "firebase-functions/https";
import {onSchedule} from "firebase-functions/scheduler";
import * as forge from "node-forge";
import {initializeApp} from "firebase-admin/app";
import {getFirestore, FieldValue} from "firebase-admin/firestore";

// Initialiser Firebase Admin
initializeApp();
const db = getFirestore();

// Limite le nombre d'instances et déploie en Europe (Paris)
setGlobalOptions({maxInstances: 10, region: "europe-west9"});

// Headers CORS pour permettre les requêtes depuis le frontend
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Bunq-Client-Authentication",
};

// Configuration de l'API Tricount
const TRICOUNT_API_BASE = "https://api.tricount.bunq.com";
const DEFAULT_HEADERS = {
  "User-Agent": "com.bunq.tricount.android:RELEASE:7.0.7:3174:ANDROID:13:C",
  "X-Bunq-Client-Request-Id": "049bfcdf-6ae4-4cee-af7b-45da31ea85d0",
  "Content-Type": "application/json",
};

// ============================================================================
// Types pour l'audit
// ============================================================================

interface TricountUser {
  id: string;
  name: string;
  displayName?: string;
}

interface Expense {
  id: string;
  uuid: string;
  amount: number;
  description: string;
  paidBy: TricountUser;
  paidFor: TricountUser[];
  date: string;
  created?: string;
  updated?: string;
}

interface Tricount {
  id: string;
  uuid: string;
  title: string;
  currency: string;
  participants: TricountUser[];
  expenses: Expense[];
  created?: string;
}

interface TricountSnapshot {
  tricountKey: string;
  capturedAt: string;
  tricount: Tricount;
  expensesById: Record<string, Expense>;
  participantsById: Record<string, TricountUser>;
}

type ChangeType =
  | "tricount_created"
  | "expense_added"
  | "expense_removed"
  | "expense_modified"
  | "participant_added"
  | "participant_removed"
  | "tricount_modified";

interface Change {
  id: string;
  type: ChangeType;
  timestamp: string;
  tricountKey: string;
  description: string;
  details: {
    expenseId?: string;
    expenseDescription?: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    participantId?: string;
    participantName?: string;
    field?: string;
  };
}

// ============================================================================
// Fonctions utilitaires RSA
// ============================================================================

/**
 * Convertit un BigInteger en buffer ASN.1 pour la clé RSA
 * @param {forge.jsbn.BigInteger} bigInt - Le nombre à convertir
 * @param {number | null} expectedBits - Nombre de bits attendu (null pour auto)
 * @return {forge.util.ByteStringBuffer} Le buffer ASN.1
 */
function bigIntToASN1Buffer(
  bigInt: forge.jsbn.BigInteger,
  expectedBits: number | null
): forge.util.ByteStringBuffer {
  const hex = bigInt.toString(16);
  const hexPadded = hex.length % 2 !== 0 ? "0" + hex : hex;
  const bytes = forge.util.hexToBytes(hexPadded);

  if (expectedBits) {
    const expectedBytes = expectedBits / 8;
    const actualBytes = bytes.length;

    if (actualBytes < expectedBytes) {
      const padding = String.fromCharCode(...Array.from({length: expectedBytes - actualBytes}, () => 0));
      return forge.util.createBuffer(padding + bytes, "raw");
    }
    if (actualBytes === expectedBytes) {
      return forge.util.createBuffer(bytes, "raw");
    }
    if (actualBytes > expectedBytes) {
      return forge.util.createBuffer(bytes.slice(-expectedBytes), "raw");
    }
  }

  const buffer = forge.util.createBuffer(bytes, "raw");
  if (buffer.length() > 0) {
    const firstByte = buffer.at(0);
    if (firstByte & 0x80) {
      const newBuffer = forge.util.createBuffer();
      newBuffer.putByte(0);
      newBuffer.putBytes(buffer.getBytes());
      return newBuffer;
    }
  }

  return buffer;
}

/**
 * Génère une paire de clés RSA au format PKCS1 et un UUID v4
 * @return {{publicKeyPem: string, appInstallationId: string}} Clé publique PEM et UUID
 */
function generateRSAKeyPair(): {publicKeyPem: string; appInstallationId: string} {
  const keypair = forge.pki.rsa.generateKeyPair(2048);
  const n = keypair.publicKey.n;
  const e = keypair.publicKey.e;

  const nBuffer = bigIntToASN1Buffer(n, 2048);
  const eBuffer = bigIntToASN1Buffer(e, null);

  const rsaPublicKeyAsn1 = forge.asn1.create(
    forge.asn1.Class.UNIVERSAL,
    forge.asn1.Type.SEQUENCE,
    true,
    [
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.INTEGER, false, nBuffer.getBytes()),
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.INTEGER, false, eBuffer.getBytes()),
    ]
  );

  const rsaPublicKeyDer = forge.asn1.toDer(rsaPublicKeyAsn1);
  const rsaPublicKeyBase64 = forge.util.encode64(rsaPublicKeyDer.getBytes());
  const lines = rsaPublicKeyBase64.match(/.{1,64}/g) || [rsaPublicKeyBase64];
  const publicKeyPem = `-----BEGIN RSA PUBLIC KEY-----\n${lines.join("\n")}\n-----END RSA PUBLIC KEY-----`;

  const bytes = forge.random.getBytesSync(16);
  const byteArray = bytes.split("").map((c: string) => c.charCodeAt(0));
  byteArray[6] = (byteArray[6] & 0x0f) | 0x40;
  byteArray[8] = (byteArray[8] & 0x3f) | 0x80;

  const hex = byteArray.map((b: number) => b.toString(16).padStart(2, "0")).join("");
  const appInstallationId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

  return {publicKeyPem, appInstallationId};
}

// ============================================================================
// Fonctions utilitaires API Tricount
// ============================================================================

// Cache mémoire pour l'authentification (durée de vie d'une instance de fonction)
let cachedAuth: {
  authToken: string;
  userId: string;
  appInstallationId: string;
  expiresAt: number;
} | null = null;

// Durée de validité du token (55 minutes - marge de sécurité)
const AUTH_TTL_MS = 55 * 60 * 1000;

/**
 * Crée une nouvelle authentification auprès de l'API Tricount
 * @return {Promise<object>} Token, userId et appInstallationId
 */
async function createNewAuth(): Promise<{
    authToken: string;
    userId: string;
    appInstallationId: string;
  }> {
  const {publicKeyPem, appInstallationId} = generateRSAKeyPair();

  const authPayload = {
    app_installation_uuid: appInstallationId,
    client_public_key: publicKeyPem,
    device_description: "Android",
  };

  const authResponse = await fetch(
    `${TRICOUNT_API_BASE}/v1/session-registry-installation`,
    {
      method: "POST",
      headers: {
        ...DEFAULT_HEADERS,
        "app-id": appInstallationId,
      },
      body: JSON.stringify(authPayload),
    }
  );

  if (!authResponse.ok) {
    throw new Error(`Authentication failed: ${authResponse.status}`);
  }

  const authData = await authResponse.json();
  const responseItems = authData.Response || [];

  let authToken = "";
  let userId = "";

  for (const item of responseItems) {
    if (item.Token) authToken = item.Token.token;
    if (item.UserPerson) userId = item.UserPerson.id;
  }

  return {authToken, userId, appInstallationId};
}

/**
 * Récupère ou crée une authentification Tricount
 * Utilise un cache mémoire + Firestore pour éviter les ré-authentifications
 * @param {boolean} forceRefresh - Force une nouvelle authentification
 * @return {Promise<object>} Token, userId et appInstallationId
 */
async function authenticateWithTricount(forceRefresh = false): Promise<{
    authToken: string;
    userId: string;
    appInstallationId: string;
  }> {
  const now = Date.now();

  // 1. Vérifier le cache mémoire
  if (!forceRefresh && cachedAuth && cachedAuth.expiresAt > now) {
    console.log("Using in-memory cached auth");
    return {
      authToken: cachedAuth.authToken,
      userId: cachedAuth.userId,
      appInstallationId: cachedAuth.appInstallationId,
    };
  }

  // 2. Vérifier Firestore
  if (!forceRefresh) {
    try {
      const authDoc = await db.collection("_system").doc("auth").get();
      if (authDoc.exists) {
        const data = authDoc.data();
        const expiresAt = data?.expiresAt?.toMillis?.() || 0;

        if (expiresAt > now && data?.authToken) {
          console.log("Using Firestore cached auth");
          cachedAuth = {
            authToken: data.authToken,
            userId: data.userId,
            appInstallationId: data.appInstallationId,
            expiresAt,
          };
          return {
            authToken: data.authToken,
            userId: data.userId,
            appInstallationId: data.appInstallationId,
          };
        }
      }
    } catch (error) {
      console.warn("Failed to read cached auth from Firestore:", error);
    }
  }

  // 3. Créer une nouvelle authentification
  console.log("Creating new auth...");
  const auth = await createNewAuth();
  const expiresAt = now + AUTH_TTL_MS;

  // 4. Sauvegarder dans le cache mémoire
  cachedAuth = {...auth, expiresAt};

  // 5. Sauvegarder dans Firestore
  try {
    await db.collection("_system").doc("auth").set({
      authToken: auth.authToken,
      userId: auth.userId,
      appInstallationId: auth.appInstallationId,
      expiresAt: new Date(expiresAt),
      createdAt: FieldValue.serverTimestamp(),
    });
    console.log("Auth saved to Firestore");
  } catch (error) {
    console.warn("Failed to save auth to Firestore:", error);
  }

  return auth;
}

/**
 * Récupère les données d'un tricount depuis l'API
 * @param {string} tricountKey - Clé du tricount
 * @param {object} auth - Informations d'authentification
 * @return {Promise<Tricount>} Les données du tricount
 */
async function fetchTricountData(
  tricountKey: string,
  auth: { authToken: string; userId: string; appInstallationId: string }
): Promise<Tricount> {
  const url = `${TRICOUNT_API_BASE}/v1/user/${auth.userId}/registry?public_identifier_token=${tricountKey}`;

  const response = await fetch(url, {
    headers: {
      ...DEFAULT_HEADERS,
      "app-id": auth.appInstallationId,
      "X-Bunq-Client-Authentication": auth.authToken,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch tricount: ${response.status}`);
  }

  const data = await response.json();
  const registry = data.Response?.[0]?.Registry;

  if (!registry) {
    throw new Error("Tricount not found");
  }

  // Convertir les participants
  const participants: TricountUser[] = registry.memberships
    .map((m: { RegistryMembershipNonUser?: { uuid: string; alias: { display_name: string } } }) => {
      const member = m.RegistryMembershipNonUser;
      if (!member) return null;
      return {
        id: member.uuid,
        name: member.alias.display_name,
        displayName: member.alias.display_name,
      };
    })
    .filter((p: TricountUser | null): p is TricountUser => p !== null);

  // Convertir les dépenses
  const expenses: Expense[] = registry.all_registry_entry
    .map((entry: { RegistryEntry?: {
      id: string;
      uuid: string;
      description: string;
      amount: { value: string };
      date: string;
      created: string;
      updated: string;
      membership_owned: { RegistryMembershipNonUser?: { alias: { display_name: string } } };
      allocations: Array<{ membership: { RegistryMembershipNonUser?: { alias: { display_name: string } } } }>;
    } }) => {
      const e = entry.RegistryEntry;
      if (!e) return null;

      const paidByMember = e.membership_owned.RegistryMembershipNonUser;
      const paidFor: TricountUser[] = e.allocations
        .map((a) => {
          const m = a.membership.RegistryMembershipNonUser;
          if (!m) return null;
          return {id: m.alias.display_name, name: m.alias.display_name, displayName: m.alias.display_name} as TricountUser;
        })
        .filter((p): p is TricountUser => p !== null);

      return {
        id: e.id,
        uuid: e.uuid,
        amount: parseFloat(e.amount.value),
        description: e.description,
        paidBy: paidByMember ?
          {id: paidByMember.alias.display_name, name: paidByMember.alias.display_name} :
          {id: "unknown", name: "Inconnu"},
        paidFor,
        date: e.date,
        created: e.created,
        updated: e.updated,
      };
    })
    .filter((e: Expense | null): e is Expense => e !== null);

  return {
    id: registry.id,
    uuid: registry.uuid,
    title: registry.title,
    currency: registry.currency,
    participants,
    expenses,
    created: registry.created,
  };
}

// ============================================================================
// Fonctions d'audit
// ============================================================================

/**
 * Crée un snapshot d'un tricount pour comparaison ultérieure
 * @param {string} tricountKey - Clé du tricount
 * @param {Tricount} tricount - Données du tricount
 * @return {TricountSnapshot} Le snapshot créé
 */
function createSnapshot(
  tricountKey: string,
  tricount: Tricount
): TricountSnapshot {
  const expensesById: Record<string, Expense> = {};
  const participantsById: Record<string, TricountUser> = {};

  for (const expense of tricount.expenses || []) {
    expensesById[expense.id] = expense;
  }

  for (const participant of tricount.participants || []) {
    participantsById[participant.id] = participant;
  }

  return {
    tricountKey,
    capturedAt: new Date().toISOString(),
    tricount,
    expensesById,
    participantsById,
  };
}

/**
 * Génère un identifiant unique pour un changement
 * @return {string} L'identifiant généré
 */
function generateChangeId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Génère un historique initial basé sur les dates de création/modification
 * C'est un historique partiel mais qui donne une idée de l'évolution
 * @param {string} tricountKey - Clé du tricount
 * @param {Tricount} tricount - Données du tricount
 * @return {Change[]} Liste des changements initiaux
 */
function generateInitialHistory(
  tricountKey: string,
  tricount: Tricount
): Change[] {
  const changes: Change[] = [];

  // 1. Création du tricount
  if (tricount.created) {
    changes.push({
      id: `init-tricount-${tricount.id}`,
      type: "tricount_created" as ChangeType,
      timestamp: tricount.created,
      tricountKey,
      description: `Tricount "${tricount.title}" créé`,
      details: {
        field: "creation",
        after: {
          title: tricount.title,
          currency: tricount.currency,
        },
      },
    });
  }

  // 2. Ajout des participants (basé sur leurs dates de création si disponibles)
  // Note: L'API ne fournit pas toujours la date de création des membres
  // On les ajoute avec la date de création du tricount comme approximation
  for (const participant of tricount.participants) {
    changes.push({
      id: `init-participant-${participant.id}`,
      type: "participant_added",
      timestamp: tricount.created || new Date().toISOString(),
      tricountKey,
      description: `Participant ajouté: ${participant.displayName || participant.name}`,
      details: {
        participantId: participant.id,
        participantName: participant.displayName || participant.name,
      },
    });
  }

  // 3. Création et modification des dépenses
  for (const expense of tricount.expenses) {
    // Événement de création
    if (expense.created) {
      changes.push({
        id: `init-expense-created-${expense.id}`,
        type: "expense_added",
        timestamp: expense.created,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${tricount.currency}`,
        details: {
          expenseId: expense.id,
          expenseDescription: expense.description,
          after: {
            description: expense.description,
            amount: expense.amount,
            paidBy: expense.paidBy.displayName || expense.paidBy.name,
            date: expense.date,
            paidFor: expense.paidFor.map((p) => p.displayName || p.name).join(", "),
          },
        },
      });
    }

    // Événement de modification (si updated différent de created)
    if (expense.updated && expense.created && expense.updated !== expense.created) {
      changes.push({
        id: `init-expense-updated-${expense.id}`,
        type: "expense_modified",
        timestamp: expense.updated,
        tricountKey,
        description: `Dépense modifiée: "${expense.description}" (détails non disponibles)`,
        details: {
          expenseId: expense.id,
          expenseDescription: expense.description,
        },
      });
    }
  }

  // Trier par date (du plus ancien au plus récent)
  changes.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  return changes;
}

/**
 * Compare deux snapshots et retourne les changements détectés
 * @param {TricountSnapshot | null} oldSnapshot - Ancien snapshot (null si premier sync)
 * @param {TricountSnapshot} newSnapshot - Nouveau snapshot
 * @return {Change[]} Liste des changements détectés
 */
function diffSnapshots(
  oldSnapshot: TricountSnapshot | null,
  newSnapshot: TricountSnapshot
): Change[] {
  const changes: Change[] = [];
  const timestamp = new Date().toISOString();
  const tricountKey = newSnapshot.tricountKey;

  if (!oldSnapshot) {
    return changes;
  }

  // 1. Modifications du tricount
  if (oldSnapshot.tricount.title !== newSnapshot.tricount.title) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Titre modifié: "${oldSnapshot.tricount.title}" → "${newSnapshot.tricount.title}"`,
      details: {
        field: "title",
        before: {title: oldSnapshot.tricount.title},
        after: {title: newSnapshot.tricount.title},
      },
    });
  }

  if (oldSnapshot.tricount.currency !== newSnapshot.tricount.currency) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Devise modifiée: ${oldSnapshot.tricount.currency} → ${newSnapshot.tricount.currency}`,
      details: {
        field: "currency",
        before: {currency: oldSnapshot.tricount.currency},
        after: {currency: newSnapshot.tricount.currency},
      },
    });
  }

  // 2. Participants
  const oldParticipantIds = new Set(Object.keys(oldSnapshot.participantsById));
  const newParticipantIds = new Set(Object.keys(newSnapshot.participantsById));

  for (const id of newParticipantIds) {
    if (!oldParticipantIds.has(id)) {
      const participant = newSnapshot.participantsById[id];
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${participant.displayName || participant.name}`,
        details: {participantId: id, participantName: participant.displayName || participant.name},
      });
    }
  }

  for (const id of oldParticipantIds) {
    if (!newParticipantIds.has(id)) {
      const participant = oldSnapshot.participantsById[id];
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${participant.displayName || participant.name}`,
        details: {participantId: id, participantName: participant.displayName || participant.name},
      });
    }
  }

  // 3. Dépenses
  const oldExpenseIds = new Set(Object.keys(oldSnapshot.expensesById));
  const newExpenseIds = new Set(Object.keys(newSnapshot.expensesById));

  // Ajoutées
  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newSnapshot.expensesById[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_added",
        timestamp,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${newSnapshot.tricount.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          after: {
            description: expense.description,
            amount: expense.amount,
            paidBy: expense.paidBy.displayName || expense.paidBy.name,
            date: expense.date,
          },
        },
      });
    }
  }

  // Supprimées
  for (const id of oldExpenseIds) {
    if (!newExpenseIds.has(id)) {
      const expense = oldSnapshot.expensesById[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_removed",
        timestamp,
        tricountKey,
        description: `Dépense supprimée: "${expense.description}" - ${expense.amount.toFixed(2)} ${oldSnapshot.tricount.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          before: {
            description: expense.description,
            amount: expense.amount,
            paidBy: expense.paidBy.displayName || expense.paidBy.name,
            date: expense.date,
          },
        },
      });
    }
  }

  // Modifiées
  for (const id of newExpenseIds) {
    if (oldExpenseIds.has(id)) {
      const oldExpense = oldSnapshot.expensesById[id];
      const newExpense = newSnapshot.expensesById[id];

      const modifications: string[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};

      if (oldExpense.description !== newExpense.description) {
        modifications.push(`description: "${oldExpense.description}" → "${newExpense.description}"`);
        before.description = oldExpense.description;
        after.description = newExpense.description;
      }

      if (oldExpense.amount !== newExpense.amount) {
        modifications.push(`montant: ${oldExpense.amount.toFixed(2)} → ${newExpense.amount.toFixed(2)}`);
        before.amount = oldExpense.amount;
        after.amount = newExpense.amount;
      }

      if (oldExpense.date !== newExpense.date) {
        modifications.push(`date: ${oldExpense.date} → ${newExpense.date}`);
        before.date = oldExpense.date;
        after.date = newExpense.date;
      }

      const oldPaidBy = oldExpense.paidBy.displayName || oldExpense.paidBy.name;
      const newPaidBy = newExpense.paidBy.displayName || newExpense.paidBy.name;
      if (oldPaidBy !== newPaidBy) {
        modifications.push(`payé par: ${oldPaidBy} → ${newPaidBy}`);
        before.paidBy = oldPaidBy;
        after.paidBy = newPaidBy;
      }

      if (modifications.length > 0) {
        changes.push({
          id: generateChangeId(),
          type: "expense_modified",
          timestamp,
          tricountKey,
          description: `Dépense modifiée: "${newExpense.description}" (${modifications.join(", ")})`,
          details: {
            expenseId: id,
            expenseDescription: newExpense.description,
            before,
            after,
          },
        });
      }
    }
  }

  return changes;
}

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

    const proxyHeaders: Record<string, string> = {...DEFAULT_HEADERS};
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

    // Créer le nouveau snapshot
    const newSnapshot = createSnapshot(tricountKey, tricount);

    // Récupérer l'ancien snapshot depuis Firestore
    const tricountDoc = await db.collection("tricounts").doc(tricountKey).get();
    const oldSnapshot = tricountDoc.exists ? (tricountDoc.data()?.lastSnapshot as TricountSnapshot | undefined) : null;

    // Calculer les différences
    const changes = diffSnapshots(oldSnapshot || null, newSnapshot);

    // Sauvegarder dans Firestore
    const batch = db.batch();

    // Mettre à jour le document principal du tricount
    const tricountRef = db.collection("tricounts").doc(tricountKey);
    batch.set(tricountRef, {
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      lastSyncAt: FieldValue.serverTimestamp(),
      lastSnapshot: newSnapshot,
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
      changesDetected: changes.length,
      changes,
    });
  } catch (error) {
    console.error("Sync error:", error);
    response.status(500).json({error: "Sync failed", message: error instanceof Error ? error.message : "Unknown error"});
  }
});

/**
 * Ajoute un tricount à la liste des tricounts surveillés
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
    const {tricountKey} = request.body;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Authentifier et récupérer les infos du tricount
    const auth = await authenticateWithTricount();
    const tricount = await fetchTricountData(tricountKey, auth);
    const newSnapshot = createSnapshot(tricountKey, tricount);

    // Générer l'historique initial basé sur les dates de création
    const initialHistory = generateInitialHistory(tricountKey, tricount);

    // Sauvegarder dans Firestore avec batch
    const batch = db.batch();

    // Document principal du tricount
    const tricountRef = db.collection("tricounts").doc(tricountKey);
    batch.set(tricountRef, {
      tricountKey,
      name: tricount.title,
      currency: tricount.currency,
      participantsCount: tricount.participants.length,
      expensesCount: tricount.expenses.length,
      addedAt: FieldValue.serverTimestamp(),
      lastSyncAt: FieldValue.serverTimestamp(),
      lastSnapshot: newSnapshot,
      syncEnabled: true,
    });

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
      initialHistoryCount: initialHistory.length,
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
    const limit = parseInt(request.query.limit as string) || 100;

    if (!tricountKey) {
      response.status(400).json({error: "tricountKey is required"});
      return;
    }

    // Récupérer l'historique depuis Firestore
    const historySnapshot = await db
      .collection("tricounts")
      .doc(tricountKey)
      .collection("history")
      .orderBy("timestamp", "desc")
      .limit(limit)
      .get();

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
 * Liste tous les tricounts surveillés
 */
export const listTricounts = onRequest(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  try {
    const tricountsSnapshot = await db.collection("tricounts").orderBy("lastSyncAt", "desc").get();

    const tricounts = tricountsSnapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        tricountKey: doc.id,
        name: data.name,
        currency: data.currency,
        participantsCount: data.participantsCount,
        expensesCount: data.expensesCount,
        addedAt: data.addedAt?.toDate?.()?.toISOString(),
        lastSyncAt: data.lastSyncAt?.toDate?.()?.toISOString(),
        syncEnabled: data.syncEnabled,
      };
    });

    response.status(200).json({tricounts});
  } catch (error) {
    console.error("List tricounts error:", error);
    response.status(500).json({error: "Failed to list tricounts"});
  }
});

/**
 * Supprime un tricount de la surveillance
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
 * S'exécute toutes les heures
 */
export const syncAllTricounts = onSchedule({
  schedule: "every 1 hours",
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
        const newSnapshot = createSnapshot(tricountKey, tricount);

        // Récupérer l'ancien snapshot
        const oldSnapshot = doc.data()?.lastSnapshot as TricountSnapshot | undefined;

        // Calculer les différences
        const changes = diffSnapshots(oldSnapshot || null, newSnapshot);

        // Sauvegarder
        const batch = db.batch();

        batch.update(doc.ref, {
          name: tricount.title,
          currency: tricount.currency,
          participantsCount: tricount.participants.length,
          expensesCount: tricount.expenses.length,
          lastSyncAt: FieldValue.serverTimestamp(),
          lastSnapshot: newSnapshot,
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
