export type InvitationStatus = "pending" | "used" | "revoked" | "expired";

export type InvitationRecord = {
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: number;
  createdBy: string;
  usedBy: string | null;
};

export type InviteError = "invalid" | "expired" | "revoked" | "used";

export function evaluateInvitation(
  record: InvitationRecord | null | undefined,
  now: number,
): { ok: true } | { ok: false; error: InviteError } {
  if (!record || typeof record.tokenHash !== "string") return { ok: false, error: "invalid" };
  if (record.status === "revoked") return { ok: false, error: "revoked" };
  if (record.status === "used" || record.usedBy) return { ok: false, error: "used" };
  if (record.status === "expired" || !(record.expiresAt > now)) return { ok: false, error: "expired" };
  if (record.status !== "pending") return { ok: false, error: "invalid" };
  return { ok: true };
}

export function registrationPermitted(input: {
  invitation: InvitationRecord | null;
  now: number;
  emailVerified: boolean;
}): { ok: true } | { ok: false; error: InviteError | "email_unverified" } {
  const decision = evaluateInvitation(input.invitation, input.now);
  if (!decision.ok) return decision;
  if (!input.emailVerified) return { ok: false, error: "email_unverified" };
  return { ok: true };
}

/** Marks a previously valid invite used. A second call must fail. */
export function consumeInvitation(
  record: InvitationRecord | null,
  now: number,
  uid: string,
): { ok: true; next: InvitationRecord } | { ok: false; error: InviteError } {
  const decision = evaluateInvitation(record, now);
  if (!decision.ok || !record) return decision.ok ? { ok: false, error: "invalid" } : decision;
  return { ok: true, next: { ...record, status: "used", usedBy: uid } };
}

export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function assertInvitationRecordSafe(record: Record<string, unknown>): string | null {
  if ("token" in record || "secret" in record || "plaintext" in record) return "plaintext_secret";
  if (typeof record.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(record.tokenHash)) {
    return "missing_hash";
  }
  return null;
}
