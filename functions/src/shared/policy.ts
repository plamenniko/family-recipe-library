export type AccountStatus = "pending" | "active" | "suspended" | "revoked";
export type Role = "owner" | "member";

export type Account = {
  uid: string;
  status: AccountStatus;
  role: Role;
};

export type UserRecord = {
  role: Role;
  status: AccountStatus;
  email: string;
  invitationId: string | null;
};

export function canAccessPrivateData(account: Account | null | undefined): boolean {
  return Boolean(account && account.status === "active");
}

export function canReadOwnRecipe(account: Account | null | undefined, ownerId: string): boolean {
  return canAccessPrivateData(account) && account!.uid === ownerId;
}

export function canAccessShoppingList(
  account: Account | null | undefined,
  list: { ownerId: string; memberIds: readonly string[] },
): boolean {
  if (!canAccessPrivateData(account) || !account) return false;
  return account.uid === list.ownerId || list.memberIds.includes(account.uid);
}

/** Client writes may change preferences only. Role, status, email and invite binding stay put. */
export function clientUserUpdateAllowed(
  before: UserRecord,
  after: UserRecord,
  callerUid: string,
  docUid: string,
): boolean {
  if (!callerUid || callerUid !== docUid) return false;
  if (before.role !== after.role) return false;
  if (before.status !== after.status) return false;
  if (before.email !== after.email) return false;
  if ((before.invitationId ?? null) !== (after.invitationId ?? null)) return false;
  return true;
}

export function canAdminister(account: Account | null | undefined): boolean {
  return canAccessPrivateData(account) && account!.role === "owner";
}

export function canReadStorageObject(input: {
  account: Account | null;
  path: string;
  share: { revoked: boolean; recipientIds: readonly string[]; ownerId: string } | null;
}): boolean {
  if (!canAccessPrivateData(input.account) || !input.account) return false;
  const own = /^user-images\/([^/]+)\//.exec(input.path);
  if (own) return own[1] === input.account.uid;
  const shared = /^shared-images\/([^/]+)\//.exec(input.path);
  if (!shared || !input.share || input.share.revoked) return false;
  return (
    input.share.ownerId === input.account.uid ||
    input.share.recipientIds.includes(input.account.uid)
  );
}

export function canWriteStorageObject(account: Account | null, path: string): boolean {
  if (!canAccessPrivateData(account) || !account) return false;
  const own = /^user-images\/([^/]+)\//.exec(path);
  return Boolean(own && own[1] === account.uid);
}
