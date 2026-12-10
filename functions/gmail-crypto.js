/* 訂閱管家 — Gmail refresh token 加密（WebCrypto AES-GCM）
 * 金鑰來自環境變數 GMAIL_TOKEN_KEY（base64 的 32 位元組金鑰），不進程式碼、不進 repo。
 * 儲存格式：D1 gmail_accounts.refresh_token_enc = base64(密文)，iv 欄位另存。
 */

function b64ToBytes(s) {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes) {
  let bin = '';
  bytes.forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin);
}

async function importKey(keyB64) {
  const raw = b64ToBytes(keyB64);
  if (raw.length !== 32) throw new Error('GMAIL_TOKEN_KEY 須為 32 位元組（base64）');
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptToken(keyB64, plaintext) {
  const key = await importKey(keyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return { iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(data)) };
}

export async function decryptToken(keyB64, ivB64, dataB64) {
  const key = await importKey(keyB64);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(ivB64) },
    key,
    b64ToBytes(dataB64)
  );
  return new TextDecoder().decode(plain);
}
