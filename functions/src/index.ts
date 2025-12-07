/**
 * Firebase Cloud Functions pour Tricountz
 *
 * Ces fonctions servent de proxy pour l'API Tricount afin de:
 * 1. Générer les clés RSA au format PKCS1 (generateKey)
 * 2. Gérer l'authentification (authenticate)
 * 3. Proxy les requêtes vers l'API Tricount (tricountProxy)
 */

import { setGlobalOptions } from "firebase-functions";
import { onRequest } from "firebase-functions/https";
import * as forge from "node-forge";

// Limite le nombre d'instances et déploie en Europe (Paris)
setGlobalOptions({ maxInstances: 10, region: "europe-west9" });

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

/**
 * Convertit un BigInteger en buffer ASN.1 avec gestion du padding
 */
function bigIntToASN1Buffer(bigInt: forge.jsbn.BigInteger, expectedBits: number | null): forge.util.ByteStringBuffer {
  const hex = bigInt.toString(16);
  const hexPadded = hex.length % 2 !== 0 ? "0" + hex : hex;
  const bytes = forge.util.hexToBytes(hexPadded);

  if (expectedBits) {
    const expectedBytes = expectedBits / 8;
    const actualBytes = bytes.length;

    if (actualBytes < expectedBytes) {
      // Ajouter du padding de zéros au début
      const padding = String.fromCharCode(...Array.from({ length: expectedBytes - actualBytes }, () => 0));
      return forge.util.createBuffer(padding + bytes, "raw");
    }
    if (actualBytes === expectedBytes) {
      return forge.util.createBuffer(bytes, "raw");
    }
    if (actualBytes > expectedBytes) {
      // Tronquer les bytes en trop au début
      return forge.util.createBuffer(bytes.slice(-expectedBytes), "raw");
    }
  }

  // Ajouter un 0x00 au début si le premier bit est 1 (pour éviter un nombre négatif en ASN.1)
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
 * Génère une paire de clés RSA et retourne la clé publique au format PKCS1 PEM
 */
function generateRSAKeyPair(): { publicKeyPem: string; appInstallationId: string } {
  // Générer la paire de clés RSA 2048 bits
  const keypair = forge.pki.rsa.generateKeyPair(2048);
  const n = keypair.publicKey.n;
  const e = keypair.publicKey.e;

  // Convertir en buffers ASN.1
  const nBuffer = bigIntToASN1Buffer(n, 2048);
  const eBuffer = bigIntToASN1Buffer(e, null);

  // Construire la structure ASN.1 PKCS1
  const rsaPublicKeyAsn1 = forge.asn1.create(
    forge.asn1.Class.UNIVERSAL,
    forge.asn1.Type.SEQUENCE,
    true,
    [
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.INTEGER, false, nBuffer.getBytes()),
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.INTEGER, false, eBuffer.getBytes()),
    ]
  );

  // Encoder en DER puis en Base64
  const rsaPublicKeyDer = forge.asn1.toDer(rsaPublicKeyAsn1);
  const rsaPublicKeyBase64 = forge.util.encode64(rsaPublicKeyDer.getBytes());

  // Formater en PEM avec des lignes de 64 caractères
  const lines = rsaPublicKeyBase64.match(/.{1,64}/g) || [rsaPublicKeyBase64];
  const publicKeyPem = `-----BEGIN RSA PUBLIC KEY-----\n${lines.join("\n")}\n-----END RSA PUBLIC KEY-----`;

  // Générer un UUID v4 valide pour l'app installation
  // Un UUID v4 a le format xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
  // où y est 8, 9, a ou b (variant bits)
  const bytes = forge.random.getBytesSync(16);
  const byteArray = bytes.split("").map((c: string) => c.charCodeAt(0));

  // Set version to 4 (bits 12-15 of time_hi_and_version)
  byteArray[6] = (byteArray[6] & 0x0f) | 0x40;
  // Set variant to RFC 4122 (bits 6-7 of clock_seq_hi_and_reserved)
  byteArray[8] = (byteArray[8] & 0x3f) | 0x80;

  const hex = byteArray.map((b: number) => b.toString(16).padStart(2, "0")).join("");
  const appInstallationId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

  return { publicKeyPem, appInstallationId };
}

/**
 * Cloud Function: Génère une clé RSA au format PKCS1
 */
export const generateKey = onRequest(async (request, response) => {
  // Gérer les requêtes CORS preflight
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const { publicKeyPem, appInstallationId } = generateRSAKeyPair();

    response.status(200).json({
      publicKey: publicKeyPem,
      appInstallationId: appInstallationId,
    });
  } catch (error) {
    console.error("Error generating RSA key:", error);
    response.status(500).json({
      error: "Failed to generate RSA key",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

/**
 * Cloud Function: Authentifie l'application auprès de l'API Tricount
 */
export const authenticate = onRequest(async (request, response) => {
  // Gérer les requêtes CORS preflight
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  if (request.method !== "POST") {
    response.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    // Générer les credentials
    const { publicKeyPem, appInstallationId } = generateRSAKeyPair();

    // Préparer la requête d'authentification
    const authPayload = {
      app_installation_uuid: appInstallationId,
      client_public_key: publicKeyPem,
      device_description: "Android",
    };

    // Appeler l'API Tricount
    const authResponse = await fetch(`${TRICOUNT_API_BASE}/v1/session-registry-installation`, {
      method: "POST",
      headers: {
        ...DEFAULT_HEADERS,
        "app-id": appInstallationId,
      },
      body: JSON.stringify(authPayload),
    });

    const authData = await authResponse.json();

    if (!authResponse.ok) {
      response.status(authResponse.status).json(authData);
      return;
    }

    // Extraire le token et le user ID de la réponse
    const responseItems = authData.Response || [];
    let authToken = "";
    let userId = "";

    for (const item of responseItems) {
      if (item.Token) {
        authToken = item.Token.token;
      }
      if (item.UserPerson) {
        userId = item.UserPerson.id;
      }
    }

    response.status(200).json({
      success: true,
      authToken,
      userId,
      appInstallationId,
    });
  } catch (error) {
    console.error("Authentication error:", error);
    response.status(500).json({
      error: "Authentication failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

/**
 * Cloud Function: Proxy pour les requêtes vers l'API Tricount
 * Gère toutes les requêtes vers /api/tricount/*
 */
export const tricountProxy = onRequest(async (request, response) => {
  // Gérer les requêtes CORS preflight
  if (request.method === "OPTIONS") {
    response.set(corsHeaders);
    response.status(204).send("");
    return;
  }

  response.set(corsHeaders);

  try {
    // Extraire le path de l'URL (après /tricountProxy)
    // Le path original est dans request.url
    const urlPath = request.path || "";
    const targetUrl = `${TRICOUNT_API_BASE}${urlPath}${request.url.includes("?") ? request.url.substring(request.url.indexOf("?")) : ""}`;

    // Préparer les headers pour la requête proxy
    const proxyHeaders: Record<string, string> = {
      ...DEFAULT_HEADERS,
    };

    // Copier les headers importants de la requête originale
    if (request.headers["x-bunq-client-authentication"]) {
      proxyHeaders["X-Bunq-Client-Authentication"] = request.headers["x-bunq-client-authentication"] as string;
    }
    if (request.headers["app-id"]) {
      proxyHeaders["app-id"] = request.headers["app-id"] as string;
    }

    // Faire la requête vers l'API Tricount
    const fetchOptions: RequestInit = {
      method: request.method,
      headers: proxyHeaders,
    };

    // Ajouter le body seulement pour les méthodes qui le supportent
    if (request.method !== "GET" && request.method !== "HEAD") {
      fetchOptions.body = JSON.stringify(request.body);
    }

    const proxyResponse = await fetch(targetUrl, fetchOptions);

    const data = await proxyResponse.json();
    response.status(proxyResponse.status).json(data);
  } catch (error) {
    console.error("Proxy error:", error);
    response.status(500).json({
      error: "Proxy request failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});
