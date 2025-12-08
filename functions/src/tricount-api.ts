/**
 * Fonctions pour interagir avec l'API Tricount
 */

import {getFirestore, FieldValue} from "firebase-admin/firestore";
import {generateRSAKeyPair} from "./crypto";
import {TRICOUNT_API_BASE, getRequestHeaders, AUTH_TTL_MS} from "./config";
import type {Tricount, TricountUser, Expense} from "./types";

/**
 * Initialisation lazy de Firestore pour éviter les problèmes d'ordre d'initialisation
 * @return {FirebaseFirestore.Firestore} Instance de Firestore
 */
function getDb() {
  return getFirestore();
}

// Cache mémoire pour l'authentification (durée de vie d'une instance de fonction)
let cachedAuth: {
  authToken: string;
  userId: string;
  appInstallationId: string;
  expiresAt: number;
} | null = null;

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
        ...getRequestHeaders(),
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

  if (!authToken || !userId) {
    throw new Error(
      `Invalid auth response: missing token or userId. appInstallationId: ${appInstallationId}, responseItems: ${JSON.stringify(responseItems.map((item: unknown) => Object.keys(item || {})))}`
    );
  }

  return {authToken, userId, appInstallationId};
}

/**
 * Récupère ou crée une authentification Tricount
 * Utilise un cache mémoire + Firestore pour éviter les ré-authentifications
 * @param {boolean} forceRefresh - Force une nouvelle authentification
 * @return {Promise<object>} Token, userId et appInstallationId
 */
export async function authenticateWithTricount(forceRefresh = false): Promise<{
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
      const authDoc = await getDb().collection("_system").doc("auth").get();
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
    await getDb().collection("_system").doc("auth").set({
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
export async function fetchTricountData(
  tricountKey: string,
  auth: { authToken: string; userId: string; appInstallationId: string }
): Promise<Tricount> {
  const url = `${TRICOUNT_API_BASE}/v1/user/${auth.userId}/registry?public_identifier_token=${tricountKey}`;

  const response = await fetch(url, {
    headers: {
      ...getRequestHeaders(),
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

