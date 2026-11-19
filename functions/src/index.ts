import { randomBytes, timingSafeEqual } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { canAdminister } from "./shared/policy.ts";
import {
  assertInvitationRecordSafe,
  evaluateInvitation,
  hashInvitationToken,
  registrationPermitted,
  type InvitationRecord,
} from "./shared/invites.ts";
import { buildShareDocument, isSavableRecipe, type PrivateRecipe } from "./shared/share.ts";
import {
  detectPlatform,
  isBlockedFetchHost,
  recipeFromJsonLd,
  validateAiRecipe,
  validateHttpUrl,
} from "./shared/extract.ts";

initializeApp();
const db = getFirestore();
const auth = getAuth();

type Profile = {
  uid: string;
  status: "pending" | "active" | "suspended" | "revoked";
  role: "owner" | "member";
  email?: string;
  displayName?: string;
};

function secretEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function profileOf(uid: string): Promise<Profile | null> {
  const snap = await db.collection("users").doc(uid).get();
  if (!snap.exists) return null;
  const data = snap.data() as Profile;
  return { ...data, uid };
}

async function requireActive(uid: string | undefined) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in is required.");
  const profile = await profileOf(uid);
  if (!profile || profile.status !== "active") {
    throw new HttpsError("permission-denied", "This account cannot access private data.");
  }
  return profile;
}

async function requireOwner(uid: string | undefined) {
  const profile = await requireActive(uid);
  if (!canAdminister(profile)) throw new HttpsError("permission-denied", "Administrator only.");
  return profile;
}

function asInvite(id: string, data: FirebaseFirestore.DocumentData): InvitationRecord | null {
  if (!data) return null;
  return {
    tokenHash: String(data.tokenHash ?? ""),
    status: data.status,
    expiresAt: Number(data.expiresAt ?? 0),
    createdBy: String(data.createdBy ?? ""),
    usedBy: data.usedBy ? String(data.usedBy) : null,
  };
}

export const bootstrapOwner = onCall({ secrets: ["BOOTSTRAP_SECRET"] }, async (request) => {
  const configured = process.env.BOOTSTRAP_SECRET ?? "";
  const given = String(request.data?.secret ?? "");
  if (!configured || !given || !secretEqual(configured, given)) {
    throw new HttpsError("permission-denied", "Bootstrap secret was rejected.");
  }
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in before bootstrap.");
  const existing = await db.collection("users").where("role", "==", "owner").limit(1).get();
  if (!existing.empty) throw new HttpsError("already-exists", "An administrator already exists.");
  const user = await auth.getUser(request.auth.uid);
  await db.collection("users").doc(request.auth.uid).set({
    displayName: user.displayName || "Owner",
    email: user.email || "",
    status: "active",
    role: "owner",
    invitationId: null,
    createdAt: new Date().toISOString(),
    handle: "",
    language: "en",
    theme: "light",
    ttsRate: 1,
    ttsLang: "en",
  });
  return { ok: true as const };
});

export const validateInvitation = onCall(async (request) => {
  const token = String(request.data?.token ?? "");
  if (token.length < 20) return { ok: false as const, error: "invalid" };
  const tokenHash = await hashInvitationToken(token);
  const found = await db.collection("invitations").where("tokenHash", "==", tokenHash).limit(1).get();
  if (found.empty) return { ok: false as const, error: "invalid" };
  const record = asInvite(found.docs[0].id, found.docs[0].data());
  const decision = evaluateInvitation(record, Date.now());
  if (!decision.ok) return { ok: false as const, error: decision.error };
  return { ok: true as const };
});

export const consumeInvitation = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in is required.");
  const token = String(request.data?.token ?? "");
  const displayName = String(request.data?.displayName ?? "").slice(0, 80);
  const user = await auth.getUser(request.auth.uid);
  const tokenHash = await hashInvitationToken(token);
  const result = await db.runTransaction(async (tx) => {
    const found = await tx.get(db.collection("invitations").where("tokenHash", "==", tokenHash).limit(1));
    if (found.empty) return { ok: false as const, error: "invalid" };
    const ref = found.docs[0].ref;
    const record = asInvite(ref.id, found.docs[0].data());
    const decision = registrationPermitted({
      invitation: record,
      now: Date.now(),
      emailVerified: Boolean(user.emailVerified),
    });
    if (!decision.ok || !record) return { ok: false as const, error: decision.ok ? "invalid" : decision.error };
    const userRef = db.collection("users").doc(request.auth!.uid);
    const current = await tx.get(userRef);
    const currentRole = current.exists && current.data()?.role === "owner" ? "owner" : "member";
    tx.update(ref, { status: "used", usedBy: request.auth!.uid, usedAt: new Date().toISOString() });
    tx.set(
      userRef,
      {
        displayName: displayName || user.displayName || "Member",
        email: user.email || "",
        status: "active",
        role: currentRole,
        invitationId: ref.id,
        createdAt: current.data()?.createdAt || new Date().toISOString(),
        handle: current.data()?.handle || "",
        language: current.data()?.language || "en",
        theme: current.data()?.theme || "light",
        ttsRate: current.data()?.ttsRate ?? 1,
        ttsLang: current.data()?.ttsLang || "en",
      },
      { merge: true },
    );
    return { ok: true as const };
  });
  return result;
});

export const adminCreateInvitation = onCall(async (request) => {
  const admin = await requireOwner(request.auth?.uid);
  const days = Math.min(30, Math.max(1, Number(request.data?.days) || 7));
  const token = randomBytes(32).toString("base64url");
  const tokenHash = await hashInvitationToken(token);
  const record = {
    tokenHash,
    status: "pending",
    expiresAt: Date.now() + days * 86_400_000,
    createdBy: admin.uid,
    usedBy: null,
    createdAt: new Date().toISOString(),
  };
  const unsafe = assertInvitationRecordSafe(record);
  if (unsafe) throw new HttpsError("internal", "Invitation record was rejected.");
  const ref = await db.collection("invitations").add(record);
  return { ok: true as const, id: ref.id, token, expiresAt: record.expiresAt };
});

export const adminRevokeInvitation = onCall(async (request) => {
  await requireOwner(request.auth?.uid);
  const id = String(request.data?.id ?? "");
  const ref = db.collection("invitations").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Invitation not found.");
  if (snap.data()?.status === "used") throw new HttpsError("failed-precondition", "That invitation was already used.");
  await ref.update({ status: "revoked" });
  return { ok: true as const };
});

export const adminSetUserStatus = onCall(async (request) => {
  const admin = await requireOwner(request.auth?.uid);
  const uid = String(request.data?.uid ?? "");
  const status = String(request.data?.status ?? "");
  if (!["active", "suspended", "revoked"].includes(status)) {
    throw new HttpsError("invalid-argument", "Unknown status.");
  }
  if (uid === admin.uid && status !== "active") {
    throw new HttpsError("failed-precondition", "The owner account cannot suspend itself.");
  }
  await db.collection("users").doc(uid).update({ status });
  return { ok: true as const };
});

export const adminOverview = onCall(async (request) => {
  await requireOwner(request.auth?.uid);
  const [users, recipes, invites] = await Promise.all([
    db.collection("users").get(),
    db.collection("recipes").get(),
    db.collection("invitations").get(),
  ]);
  return {
    ok: true as const,
    users: users.size,
    recipes: recipes.size,
    invitations: invites.size,
    people: users.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    invites: invites.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        status: data.expiresAt < Date.now() && data.status === "pending" ? "expired" : data.status,
        expiresAt: data.expiresAt,
        createdAt: data.createdAt,
        usedBy: data.usedBy ?? null,
        createdBy: data.createdBy,
      };
    }),
  };
});

export const shareRecipe = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const recipeId = String(request.data?.recipeId ?? "");
  const confirmed = request.data?.confirmed === true;
  const recipientIds = Array.isArray(request.data?.recipientIds)
    ? request.data.recipientIds.map((id: unknown) => String(id)).slice(0, 30)
    : [];
  const snap = await db.collection("recipes").doc(recipeId).get();
  if (!snap.exists) throw new HttpsError("not-found", "Recipe not found.");
  const recipe = { id: snap.id, ...snap.data() } as PrivateRecipe;
  const built = buildShareDocument(recipe, { confirmed, ownerUid: profile.uid });
  if (!built.ok) throw new HttpsError("permission-denied", built.error);
  if (!isSavableRecipe(recipe)) throw new HttpsError("failed-precondition", "empty_recipe");
  const allowed: string[] = [];
  for (const recipientId of recipientIds) {
    if (recipientId === profile.uid) continue;
    const friend = await db.collection("friendships").doc([profile.uid, recipientId].sort().join("_")).get();
    const blocked = await db.collection("blocks").doc(`${profile.uid}_${recipientId}`).get();
    const blockedBack = await db.collection("blocks").doc(`${recipientId}_${profile.uid}`).get();
    if (!friend.exists || blocked.exists || blockedBack.exists) continue;
    allowed.push(recipientId);
  }
  if (!allowed.length) throw new HttpsError("failed-precondition", "not_friends");
  const ref = await db.collection("sharedRecipes").add({
    ownerId: profile.uid,
    sourceRecipeId: recipe.id,
    recipientIds: allowed,
    revoked: false,
    payload: built.payload,
    createdAt: new Date().toISOString(),
  });
  return { ok: true as const, id: ref.id };
});

export const revokeShare = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const ref = db.collection("sharedRecipes").doc(String(request.data?.id ?? ""));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.ownerId !== profile.uid) {
    throw new HttpsError("permission-denied", "permission_denied");
  }
  await ref.update({ revoked: true });
  return { ok: true as const };
});

export const claimHandle = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const handle = String(request.data?.handle ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (handle.length < 3 || handle.length > 20) throw new HttpsError("invalid-argument", "invalid_handle");
  await db.runTransaction(async (tx) => {
    const handleRef = db.collection("handles").doc(handle);
    const existing = await tx.get(handleRef);
    if (existing.exists && existing.data()?.uid !== profile.uid) {
      throw new HttpsError("already-exists", "handle_taken");
    }
    const userRef = db.collection("users").doc(profile.uid);
    const user = await tx.get(userRef);
    const previous = String(user.data()?.handle ?? "");
    if (previous && previous !== handle) tx.delete(db.collection("handles").doc(previous));
    tx.set(handleRef, { uid: profile.uid });
    tx.update(userRef, { handle });
  });
  return { ok: true as const, handle };
});

export const sendFriendRequest = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const handle = String(request.data?.handle ?? "").toLowerCase();
  const handleSnap = await db.collection("handles").doc(handle).get();
  if (!handleSnap.exists) throw new HttpsError("not-found", "user_not_found");
  const toId = String(handleSnap.data()?.uid);
  if (toId === profile.uid) throw new HttpsError("invalid-argument", "not_friends");
  const blocked = await db.collection("blocks").doc(`${toId}_${profile.uid}`).get();
  if (blocked.exists) throw new HttpsError("permission-denied", "blocked");
  await db.collection("friendRequests").add({
    fromId: profile.uid,
    toId,
    status: "pending",
    createdAt: new Date().toISOString(),
  });
  return { ok: true as const };
});

export const respondFriendRequest = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const ref = db.collection("friendRequests").doc(String(request.data?.id ?? ""));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.toId !== profile.uid || snap.data()?.status !== "pending") {
    throw new HttpsError("permission-denied", "permission_denied");
  }
  const accept = request.data?.accept === true;
  await ref.update({ status: accept ? "accepted" : "rejected" });
  if (accept) {
    const ids = [profile.uid, String(snap.data()?.fromId)].sort();
    await db.collection("friendships").doc(ids.join("_")).set({ userIds: ids, createdAt: new Date().toISOString() });
  }
  return { ok: true as const };
});

export const removeFriend = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const other = String(request.data?.uid ?? "");
  await db.collection("friendships").doc([profile.uid, other].sort().join("_")).delete();
  return { ok: true as const };
});

export const blockUser = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const other = String(request.data?.uid ?? "");
  await db.collection("blocks").doc(`${profile.uid}_${other}`).set({ userId: profile.uid, blockedId: other });
  await db.collection("friendships").doc([profile.uid, other].sort().join("_")).delete();
  return { ok: true as const };
});

export const createGroup = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const name = String(request.data?.name ?? "").trim().slice(0, 60);
  if (!name) throw new HttpsError("invalid-argument", "empty");
  const ref = await db.collection("familyGroups").add({
    name,
    ownerId: profile.uid,
    memberIds: [profile.uid],
    createdAt: new Date().toISOString(),
  });
  return { ok: true as const, id: ref.id };
});

export const addGroupMember = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  const groupRef = db.collection("familyGroups").doc(String(request.data?.groupId ?? ""));
  const group = await groupRef.get();
  if (!group.exists || group.data()?.ownerId !== profile.uid) {
    throw new HttpsError("permission-denied", "permission_denied");
  }
  const handleSnap = await db.collection("handles").doc(String(request.data?.handle ?? "").toLowerCase()).get();
  if (!handleSnap.exists) throw new HttpsError("not-found", "user_not_found");
  const uid = String(handleSnap.data()?.uid);
  const member = await profileOf(uid);
  if (!member || member.status !== "active") throw new HttpsError("failed-precondition", "not_active");
  await groupRef.update({ memberIds: FieldValue.arrayUnion(uid) });
  return { ok: true as const };
});

const aiHits = new Map<string, number[]>();
function allowAi(uid: string) {
  const now = Date.now();
  const recent = (aiHits.get(uid) ?? []).filter((stamp) => now - stamp < 3_600_000);
  if (recent.length >= 20) return false;
  recent.push(now);
  aiHits.set(uid, recent);
  return true;
}

export const extractFromUrl = onCall({ timeoutSeconds: 30 }, async (request) => {
  await requireActive(request.auth?.uid);
  const parsed = validateHttpUrl(String(request.data?.url ?? ""));
  if (!parsed.ok) return { ok: false as const, error: "invalid_url" };
  if (isBlockedFetchHost(parsed.url.hostname)) return { ok: false as const, error: "blocked_url" };
  const platform = detectPlatform(parsed.url.toString());
  try {
    const response = await fetch(parsed.url, {
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "FamilyRecipeLibrary/1.0 (recipe text only; no media download)" },
    });
    const type = response.headers.get("content-type") || "";
    if (type.startsWith("video/") || type.startsWith("audio/")) {
      return { ok: false as const, error: "video_not_downloaded", platform };
    }
    if (!type.includes("html") && !type.includes("text") && !type.includes("json")) {
      return { ok: false as const, error: "not_html", platform };
    }
    const html = (await response.text()).slice(0, 400_000);
    const title = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
    const description =
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
      "";
    const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    let linked: ReturnType<typeof recipeFromJsonLd> = null;
    for (const block of blocks) {
      try {
        linked = recipeFromJsonLd(JSON.parse(block[1]));
        if (linked) break;
      } catch {
        /* ignore broken json-ld */
      }
    }
    return {
      ok: true as const,
      platform,
      title: linked?.title || title,
      description: linked?.description || description.trim(),
      ingredients: linked?.ingredients ?? [],
      steps: linked?.steps ?? [],
      prepMinutes: linked?.prepMinutes ?? null,
      cookMinutes: linked?.cookMinutes ?? null,
      servings: linked?.servings ?? null,
      recipeDetected: Boolean(linked && (linked.ingredients.length || linked.steps.length)),
    };
  } catch {
    return { ok: false as const, error: "fetch_failed", platform };
  }
});

export const structureRecipe = onCall({ timeoutSeconds: 40 }, async (request) => {
  const profile = await requireActive(request.auth?.uid);
  if (!allowAi(profile.uid)) throw new HttpsError("resource-exhausted", "ai_unavailable");
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return { ok: false as const, error: "ai_unavailable" };
  const text = String(request.data?.text ?? "").slice(0, 12_000);
  if (!text.trim()) return { ok: false as const, error: "no_recipe" };
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "grok-4.5",
      temperature: 0.1,
      max_tokens: 1600,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Extract a recipe as JSON. Never invent quantities, times, or steps. Use null when a quantity or time was not stated. If the text is not a recipe, return {\"title\":\"\",\"ingredients\":[],\"steps\":[]}. Fields: title, description, ingredients[{name,quantity,unit,prep}], steps[string], prepMinutes, cookMinutes, servings, category.",
        },
        { role: "user", content: text },
      ],
    }),
  });
  if (!response.ok) return { ok: false as const, error: "ai_failed" };
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  try {
    const parsed = validateAiRecipe(JSON.parse(body.choices?.[0]?.message?.content || "{}"));
    if (!parsed.ok) return { ok: false as const, error: "no_recipe" };
    return { ok: true as const, recipe: parsed };
  } catch {
    return { ok: false as const, error: "ai_failed" };
  }
});

export const deleteOwnAccount = onCall(async (request) => {
  const profile = await requireActive(request.auth?.uid);
  if (profile.role === "owner") {
    throw new HttpsError("failed-precondition", "Transfer ownership before deleting the owner account.");
  }
  const uid = profile.uid;
  const recipes = await db.collection("recipes").where("ownerId", "==", uid).get();
  const batch = db.batch();
  recipes.docs.forEach((doc) => batch.delete(doc.ref));
  batch.delete(db.collection("users").doc(uid));
  batch.delete(db.collection("shoppingLists").doc(uid));
  await batch.commit();
  await auth.deleteUser(uid);
  return { ok: true as const };
});
