/**
 * Fonctions utilitaires RSA pour la génération de clés
 */

import * as forge from "node-forge";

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
export function generateRSAKeyPair(): {publicKeyPem: string; appInstallationId: string} {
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

