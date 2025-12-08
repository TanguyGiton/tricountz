/**
 * Configuration et constantes
 */

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Bunq-Client-Authentication",
};

export const TRICOUNT_API_BASE = "https://api.tricount.bunq.com";

export const DEFAULT_HEADERS = {
  "User-Agent": "com.bunq.tricount.android:RELEASE:7.0.7:3174:ANDROID:13:C",
  "Content-Type": "application/json",
};

/**
 * Génère des headers pour une requête API avec un UUID unique pour le traçage
 * @return {Record<string, string>} Headers avec un X-Bunq-Client-Request-Id unique
 */
export function getRequestHeaders(): Record<string, string> {
  return {
    ...DEFAULT_HEADERS,
    "X-Bunq-Client-Request-Id": crypto.randomUUID(),
  };
}

export const AUTH_TTL_MS = 55 * 60 * 1000; // 55 minutes

