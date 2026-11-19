export type Vault = {
  put(uid: string, key: string, value: unknown): void;
  read(uid: string, key: string): unknown;
  logout(uid: string): void;
};

export class MemoryVault implements Vault {
  private data = new Map<string, Map<string, unknown>>();

  put(uid: string, key: string, value: unknown) {
    let bucket = this.data.get(uid);
    if (!bucket) {
      bucket = new Map();
      this.data.set(uid, bucket);
    }
    bucket.set(key, value);
  }

  read(uid: string, key: string) {
    return this.data.get(uid)?.get(key) ?? null;
  }

  logout(uid: string) {
    this.data.delete(uid);
  }
}

export function privateDbName(uid: string) {
  return `frl-private-v1-${uid}`;
}

export function switchAccount(vault: Vault, previousUid: string | null, nextUid: string | null) {
  if (previousUid && previousUid !== nextUid) vault.logout(previousUid);
}
