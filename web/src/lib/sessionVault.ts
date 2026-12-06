const DB_NAME = "trea-session-vault";
const DB_VERSION = 1;
const KEY_STORE = "aes-keys";
const SESSION_STORE = "encrypted-sessions";
const MASTER_KEY_ID = "default-aes-gcm";

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSION_IDLE_TIMEOUT_MS = 60 * 60 * 1000;

export interface PersistedSessionMeta {
  ownerAddress: string;
  domain: string;
  createdAt: number;
  expiresAt: number;
  lastActiveAt: number;
}

interface StoredEncryptedSession extends PersistedSessionMeta {
  iv: number[];
  ciphertext: number[];
}

export interface DecryptedSessionPayload extends PersistedSessionMeta {
  seed: Uint8Array;
}

function hasBrowserVaultSupport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    typeof window.crypto !== "undefined" &&
    typeof window.crypto.subtle !== "undefined"
  );
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE);
      }
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
  });
}

function idbPut<T>(db: IDBDatabase, storeName: string, key: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB write failed"));
  });
}

function idbDelete(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB delete failed"));
  });
}

function idbClear(db: IDBDatabase, storeName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB clear failed"));
  });
}

async function getOrCreateAesKey(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await idbGet<CryptoKey>(db, KEY_STORE, MASTER_KEY_ID);
  if (existing) return existing;

  // Non-extractable key: JS cannot export raw AES key bytes.
  const key = await window.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  await idbPut(db, KEY_STORE, MASTER_KEY_ID, key);
  return key;
}

export function isSessionExpired(
  meta: Pick<PersistedSessionMeta, "expiresAt" | "lastActiveAt">,
  now = Date.now()
): boolean {
  if (now >= meta.expiresAt) return true;
  if (now - meta.lastActiveAt >= SESSION_IDLE_TIMEOUT_MS) return true;
  return false;
}

export async function saveEncryptedSession(
  ownerAddress: string,
  seed: Uint8Array,
  domain: string,
  now = Date.now()
): Promise<PersistedSessionMeta | null> {
  const meta: PersistedSessionMeta = {
    ownerAddress,
    domain,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    lastActiveAt: now,
  };
  if (!hasBrowserVaultSupport()) return meta;

  try {
    const db = await openVaultDb();
    try {
      const aesKey = await getOrCreateAesKey(db);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const plain = new Uint8Array(seed);
      const cipherBuf = await window.crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        aesKey,
        plain
      );
      const record: StoredEncryptedSession = {
        ...meta,
        iv: Array.from(iv),
        ciphertext: Array.from(new Uint8Array(cipherBuf)),
      };
      await idbPut(db, SESSION_STORE, ownerAddress, record);
      return meta;
    } finally {
      db.close();
    }
  } catch {
    return meta;
  }
}

export async function loadEncryptedSession(
  ownerAddress: string,
  expectedDomain: string,
  now = Date.now()
): Promise<DecryptedSessionPayload | null> {
  if (!ownerAddress || !hasBrowserVaultSupport()) return null;

  try {
    const db = await openVaultDb();
    try {
      const record = await idbGet<StoredEncryptedSession>(db, SESSION_STORE, ownerAddress);
      if (!record) return null;

      if (record.domain !== expectedDomain || isSessionExpired(record, now)) {
        await idbDelete(db, SESSION_STORE, ownerAddress);
        return null;
      }

      const aesKey = await idbGet<CryptoKey>(db, KEY_STORE, MASTER_KEY_ID);
      if (!aesKey) {
        await idbDelete(db, SESSION_STORE, ownerAddress);
        return null;
      }

      const plainBuf = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(record.iv) },
        aesKey,
        new Uint8Array(record.ciphertext)
      );

      const touched: StoredEncryptedSession = { ...record, lastActiveAt: now };
      await idbPut(db, SESSION_STORE, ownerAddress, touched);

      return {
        ownerAddress: record.ownerAddress,
        domain: record.domain,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        lastActiveAt: now,
        seed: new Uint8Array(plainBuf),
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function touchEncryptedSession(
  ownerAddress: string,
  now = Date.now()
): Promise<void> {
  if (!ownerAddress || !hasBrowserVaultSupport()) return;
  try {
    const db = await openVaultDb();
    try {
      const record = await idbGet<StoredEncryptedSession>(db, SESSION_STORE, ownerAddress);
      if (!record) return;
      if (isSessionExpired(record, now)) {
        await idbDelete(db, SESSION_STORE, ownerAddress);
        return;
      }
      await idbPut(db, SESSION_STORE, ownerAddress, { ...record, lastActiveAt: now });
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage errors
  }
}

export async function deleteEncryptedSession(ownerAddress?: string): Promise<void> {
  if (!hasBrowserVaultSupport()) return;
  try {
    const db = await openVaultDb();
    try {
      if (ownerAddress) {
        await idbDelete(db, SESSION_STORE, ownerAddress);
      } else {
        await idbClear(db, SESSION_STORE);
      }
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage errors
  }
}
