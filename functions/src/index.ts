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
  uuid?: string;
  name: string;
  displayName?: string;
  share?: number; // Montant exact de la part (dans le contexte d'une allocation)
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

interface Balance {
  user: TricountUser;
  balance: number;
}

interface Tricount {
  id: string;
  uuid: string;
  title: string;
  currency: string;
  participants: TricountUser[];
  expenses: Expense[];
  balances?: Balance[];
  created?: string;
}

interface TricountSnapshot {
  tricountKey: string;
  capturedAt: string;
  tricount: Tricount;
  expensesById: Record<string, Expense>;
  participantsById: Record<string, TricountUser>;
}

// Version légère du snapshot pour stockage Firestore (évite la limite de 1MB)
interface LightweightSnapshot {
  tricountKey: string;
  capturedAt: string;
  title: string;
  currency: string;
  // Stocker seulement les infos essentielles des dépenses pour le diff
  expenses: Record<string, {
    description: string;
    amount: number;
    paidBy: string;
    date: string;
  }>;
  participants: string[]; // Liste des noms de participants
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
  // IMPORTANT: On utilise display_name comme ID car c'est ce qu'on a dans les allocations
  const participants: TricountUser[] = registry.memberships
    .map((m: { RegistryMembershipNonUser?: { uuid: string; alias: { display_name: string } } }) => {
      const member = m.RegistryMembershipNonUser;
      if (!member) return null;
      return {
        id: member.alias.display_name, // Utiliser display_name pour cohérence avec paidBy/paidFor
        name: member.alias.display_name,
        displayName: member.alias.display_name,
        uuid: member.uuid,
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
      allocations: Array<{ amount: { value: string }; membership: { RegistryMembershipNonUser?: { alias: { display_name: string } } } }>;
    } }) => {
      const e = entry.RegistryEntry;
      if (!e) return null;

      const paidByMember = e.membership_owned.RegistryMembershipNonUser;
      // Récupérer chaque allocation avec son montant exact
      const paidFor: TricountUser[] = e.allocations
        .map((a) => {
          const m = a.membership.RegistryMembershipNonUser;
          if (!m) return null;
          return {
            id: m.alias.display_name,
            name: m.alias.display_name,
            displayName: m.alias.display_name,
            share: parseFloat(a.amount.value), // Montant exact de la part (négatif)
          } as TricountUser;
        })
        .filter((p): p is TricountUser => p !== null);

      return {
        id: String(e.id), // Forcer en string pour éviter les problèmes de sérialisation Firestore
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

  // Calculer les soldes en utilisant les allocations exactes
  // Note: L'API Tricount renvoie des montants NÉGATIFS pour les dépenses
  const balances = participants.map((participant) => {
    let balance = 0;
    for (const expense of expenses) {
      if (expense.paidBy.id === participant.id) {
        // A payé : on récupère sa part exacte dans les allocations
        const myAllocation = expense.paidFor.find((p) => p.id === participant.id);
        const myShare = myAllocation?.share ?? 0;
        // Avec un montant négatif: balance -= (amount - myShare) pour augmenter
        balance -= expense.amount - myShare;
      } else {
        // Bénéficiaire : on récupère sa part exacte
        const myAllocation = expense.paidFor.find((p) => p.id === participant.id);
        if (myAllocation?.share !== undefined) {
          // Avec un montant négatif: balance += share (share est déjà négatif)
          balance += myAllocation.share;
        }
      }
    }
    return {user: participant, balance};
  });

  return {
    id: registry.id,
    uuid: registry.uuid,
    title: registry.title,
    currency: registry.currency,
    participants,
    expenses,
    balances,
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
    // Utiliser String() pour garantir une clé string cohérente
    expensesById[String(expense.id)] = expense;
  }

  for (const participant of tricount.participants || []) {
    participantsById[String(participant.id)] = participant;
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
 * Crée un snapshot léger pour stockage dans Firestore (évite limite 1MB)
 */
function createLightweightSnapshot(
  tricountKey: string,
  tricount: Tricount
): LightweightSnapshot {
  const expenses: LightweightSnapshot["expenses"] = {};

  for (const expense of tricount.expenses || []) {
    expenses[String(expense.id)] = {
      description: expense.description,
      amount: expense.amount,
      paidBy: expense.paidBy.displayName || expense.paidBy.name,
      date: expense.date,
    };
  }

  return {
    tricountKey,
    capturedAt: new Date().toISOString(),
    title: tricount.title,
    currency: tricount.currency,
    expenses,
    participants: tricount.participants.map((p) => p.displayName || p.name),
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
 * Compare deux snapshots légers et retourne les changements détectés
 */
function diffLightSnapshots(
  oldSnapshot: LightweightSnapshot | null,
  newSnapshot: LightweightSnapshot,
  tricountKey: string
): Change[] {
  const changes: Change[] = [];
  const timestamp = new Date().toISOString();

  if (!oldSnapshot) {
    return changes;
  }

  // Modifications du tricount
  if (oldSnapshot.title !== newSnapshot.title) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Titre modifié: "${oldSnapshot.title}" → "${newSnapshot.title}"`,
      details: {
        field: "title",
        before: {title: oldSnapshot.title},
        after: {title: newSnapshot.title},
      },
    });
  }

  if (oldSnapshot.currency !== newSnapshot.currency) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Devise modifiée: ${oldSnapshot.currency} → ${newSnapshot.currency}`,
      details: {
        field: "currency",
        before: {currency: oldSnapshot.currency},
        after: {currency: newSnapshot.currency},
      },
    });
  }

  // Participants
  const oldParticipants = new Set(oldSnapshot.participants || []);
  const newParticipants = new Set(newSnapshot.participants || []);

  for (const name of newParticipants) {
    if (!oldParticipants.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${name}`,
        details: {participantName: name},
      });
    }
  }

  for (const name of oldParticipants) {
    if (!newParticipants.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${name}`,
        details: {participantName: name},
      });
    }
  }

  // Dépenses
  const oldExpenses = oldSnapshot.expenses || {};
  const newExpenses = newSnapshot.expenses || {};
  const oldExpenseIds = new Set(Object.keys(oldExpenses));
  const newExpenseIds = new Set(Object.keys(newExpenses));

  // Ajoutées
  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_added",
        timestamp,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${newSnapshot.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          after: expense,
        },
      });
    }
  }

  // Supprimées
  for (const id of oldExpenseIds) {
    if (!newExpenseIds.has(id)) {
      const expense = oldExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_removed",
        timestamp,
        tricountKey,
        description: `Dépense supprimée: "${expense.description}" - ${expense.amount.toFixed(2)} ${oldSnapshot.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          before: expense,
        },
      });
    }
  }

  // Modifiées
  for (const id of newExpenseIds) {
    if (oldExpenseIds.has(id)) {
      const oldExp = oldExpenses[id];
      const newExp = newExpenses[id];

      const modifications: string[] = [];
      if (oldExp.description !== newExp.description) {
        modifications.push(`description: "${oldExp.description}" → "${newExp.description}"`);
      }
      if (oldExp.amount !== newExp.amount) {
        modifications.push(`montant: ${oldExp.amount.toFixed(2)} → ${newExp.amount.toFixed(2)}`);
      }
      if (oldExp.date !== newExp.date) {
        modifications.push(`date: ${oldExp.date} → ${newExp.date}`);
      }
      if (oldExp.paidBy !== newExp.paidBy) {
        modifications.push(`payé par: ${oldExp.paidBy} → ${newExp.paidBy}`);
      }

      if (modifications.length > 0) {
        changes.push({
          id: generateChangeId(),
          type: "expense_modified",
          timestamp,
          tricountKey,
          description: `Dépense modifiée: "${newExp.description}" (${modifications.join(", ")})`,
          details: {
            expenseId: id,
            expenseDescription: newExp.description,
            before: oldExp,
            after: newExp,
          },
        });
      }
    }
  }

  return changes;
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
    // Utiliser la date de création si disponible, sinon la date de la dépense, sinon maintenant
    const createdDate = expense.created || expense.date || tricount.created || new Date().toISOString();

    // Événement de création (toujours généré)
    changes.push({
      id: `init-expense-created-${expense.id}`,
      type: "expense_added",
      timestamp: createdDate,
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

  // 2. Participants - comparer par nom (plus stable que l'ID qui peut changer)
  const oldParticipantNames = new Set(
    Object.values(oldSnapshot.participantsById).map((p) => p.displayName || p.name)
  );
  const newParticipantNames = new Set(
    Object.values(newSnapshot.participantsById).map((p) => p.displayName || p.name)
  );

  for (const name of newParticipantNames) {
    if (!oldParticipantNames.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${name}`,
        details: {participantName: name},
      });
    }
  }

  for (const name of oldParticipantNames) {
    if (!newParticipantNames.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${name}`,
        details: {participantName: name},
      });
    }
  }

  // 3. Dépenses
  // S'assurer que les objets existent et sont valides (protection contre problèmes de désérialisation Firestore)
  const oldExpenses = oldSnapshot.expensesById || {};
  const newExpenses = newSnapshot.expensesById || {};
  const oldExpenseIds = new Set(Object.keys(oldExpenses).map(String));
  const newExpenseIds = new Set(Object.keys(newExpenses).map(String));

  // Ajoutées
  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newExpenses[id];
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
      const expense = oldExpenses[id];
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
      const oldExpense = oldExpenses[id];
      const newExpense = newExpenses[id];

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

      // Comparer les allocations (paidFor et leurs parts)
      const oldAllocations = new Map(
        oldExpense.paidFor.map((p) => [p.displayName || p.name, p.share ?? 0])
      );
      const newAllocations = new Map(
        newExpense.paidFor.map((p) => [p.displayName || p.name, p.share ?? 0])
      );

      const allocationChanges: string[] = [];

      // Personnes ajoutées à la dépense
      for (const [name, share] of newAllocations) {
        if (!oldAllocations.has(name)) {
          allocationChanges.push(`+${name} (${Math.abs(share).toFixed(2)})`);
        }
      }

      // Personnes retirées de la dépense
      for (const [name] of oldAllocations) {
        if (!newAllocations.has(name)) {
          allocationChanges.push(`-${name}`);
        }
      }

      // Parts modifiées
      for (const [name, newShare] of newAllocations) {
        const oldShare = oldAllocations.get(name);
        if (oldShare !== undefined && oldShare !== newShare) {
          allocationChanges.push(`${name}: ${Math.abs(oldShare).toFixed(2)} → ${Math.abs(newShare).toFixed(2)}`);
        }
      }

      if (allocationChanges.length > 0) {
        modifications.push(`répartition: ${allocationChanges.join(", ")}`);
        before.allocations = Object.fromEntries(
          [...oldAllocations].map(([n, s]) => [n, Math.abs(s)])
        );
        after.allocations = Object.fromEntries(
          [...newAllocations].map(([n, s]) => [n, Math.abs(s)])
        );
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
    const newSnapshot = createSnapshot(tricountKey, tricount);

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
      lastSnapshot: newSnapshot,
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
