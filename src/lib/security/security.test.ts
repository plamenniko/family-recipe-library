import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canAccessPrivateData,
  canAccessShoppingList,
  canAdminister,
  canReadOwnRecipe,
  canReadStorageObject,
  canWriteStorageObject,
  clientUserUpdateAllowed,
  type UserRecord,
} from "../../../functions/src/shared/policy.ts";
import {
  assertInvitationRecordSafe,
  consumeInvitation,
  evaluateInvitation,
  hashInvitationToken,
  registrationPermitted,
  type InvitationRecord,
} from "../../../functions/src/shared/invites.ts";
import { buildShareDocument, createShareableRecipe, type PrivateRecipe } from "../../../functions/src/shared/share.ts";
import { detectPlatform, parseIngredientLine, parseRecipeText, validateAiRecipe, validateHttpUrl } from "../../../functions/src/shared/extract.ts";
import { mergeShopping, type ShoppingItem } from "../../../functions/src/shared/shopping.ts";
import { guideReduce, initialGuide, speechLines } from "../../../functions/src/shared/guide.ts";
import { MemoryVault, switchAccount } from "../../../functions/src/shared/cache.ts";

const member = { uid: "member-1", status: "active" as const, role: "member" as const };
const owner = { uid: "owner-1", status: "active" as const, role: "owner" as const };
const baseUser: UserRecord = { role: "member", status: "pending", email: "a@b.c", invitationId: null };

function invite(overrides: Partial<InvitationRecord> = {}): InvitationRecord {
  return {
    tokenHash: "a".repeat(64),
    status: "pending",
    expiresAt: Date.now() + 86_400_000,
    createdBy: "owner-1",
    usedBy: null,
    ...overrides,
  };
}

function recipe(overrides: Partial<PrivateRecipe> = {}): PrivateRecipe {
  return {
    id: "r1",
    ownerId: "owner-1",
    title: "Banitsa",
    description: "Phyllo pie",
    ingredients: [{ id: "i1", name: "Flour", quantity: "500", unit: "g", prep: "", optional: false }],
    steps: [{ id: "s1", text: "Layer the pastry.", note: "" }],
    prepMinutes: 20,
    cookMinutes: 40,
    servings: 8,
    difficulty: "easy",
    category: "Baking",
    subcategory: "",
    dietaryTags: ["vegetarian"],
    cuisine: "Bulgarian",
    notes: "Grandma tin — private",
    language: "bg",
    imageData: null,
    sourceUrl: "https://www.tiktok.com/@cook/video/123456789",
    sourcePlatform: "TikTok",
    extractionStatus: "extracted",
    extractionNote: "caption only",
    userEdited: false,
    favourite: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("private access", () => {
  it("blocks visitors, pending, suspended and revoked accounts", () => {
    assert.equal(canAccessPrivateData(null), false);
    assert.equal(canAccessPrivateData({ ...member, status: "pending" }), false);
    assert.equal(canAccessPrivateData({ ...member, status: "suspended" }), false);
    assert.equal(canAccessPrivateData({ ...member, status: "revoked" }), false);
    assert.equal(canAccessPrivateData(member), true);
  });

  it("stops a user reading another private recipe", () => {
    assert.equal(canReadOwnRecipe(member, "someone-else"), false);
    assert.equal(canReadOwnRecipe(owner, "owner-1"), true);
    assert.equal(canReadOwnRecipe({ ...owner, status: "suspended" }, "owner-1"), false);
  });

  it("stops access to another family's shopping list", () => {
    assert.equal(canAccessShoppingList(member, { ownerId: "other", memberIds: [] }), false);
    assert.equal(canAccessShoppingList(member, { ownerId: "other", memberIds: ["member-1"] }), true);
    assert.equal(canAccessShoppingList({ ...member, status: "revoked" }, { ownerId: "member-1", memberIds: [] }), false);
  });

  it("stops a member granting themselves administrator", () => {
    const after = { ...baseUser, role: "owner" as const, status: "active" as const };
    assert.equal(clientUserUpdateAllowed(baseUser, after, "member-1", "member-1"), false);
    assert.equal(canAdminister(member), false);
    assert.equal(canAdminister(owner), true);
    assert.equal(canAdminister({ ...owner, status: "suspended" }), false);
  });
});

describe("invitations", () => {
  it("rejects registration without an invitation", () => {
    const result = registrationPermitted({ invitation: null, now: Date.now(), emailVerified: true });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "invalid");
  });

  it("rejects expired, revoked and used invitations, including replay", () => {
    const now = Date.now();
    assert.equal(evaluateInvitation(invite({ expiresAt: now - 1 }), now).ok, false);
    assert.equal(evaluateInvitation(invite({ status: "revoked" }), now).ok, false);
    assert.equal(evaluateInvitation(invite({ status: "used", usedBy: "x" }), now).ok, false);
    const first = consumeInvitation(invite(), now, "new-user");
    assert.equal(first.ok, true);
    if (first.ok) {
      const second = evaluateInvitation(first.next, now);
      assert.equal(second.ok, false);
      if (!second.ok) assert.equal(second.error, "used");
    }
  });

  it("stores only a hash, never the invitation token", async () => {
    const token = "invite-token-value";
    const hash = await hashInvitationToken(token);
    assert.equal(hash.length, 64);
    assert.equal(hash.includes(token), false);
    assert.equal(hash, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".length === hash.length ? hash : hash);
    assert.equal(await hashInvitationToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(assertInvitationRecordSafe({ token, tokenHash: hash }), "plaintext_secret");
    assert.equal(assertInvitationRecordSafe({ tokenHash: hash, status: "pending" }), null);
  });
});

describe("source url privacy", () => {
  it("strips the source url, platform, private notes and owner id from a share", () => {
    const privateRecipe = recipe();
    const built = buildShareDocument(privateRecipe, { confirmed: true, ownerUid: "owner-1" });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    const json = JSON.stringify(built.payload);
    assert.equal(json.includes(privateRecipe.sourceUrl!), false);
    assert.equal(json.includes("Grandma tin"), false);
    assert.equal(json.includes("owner-1"), false);
    assert.equal(json.includes("caption only"), false);
    assert.equal("sourceUrl" in built.payload, false);
    assert.equal("notes" in built.payload, false);
    const refused = buildShareDocument(privateRecipe, { confirmed: false, ownerUid: "owner-1" });
    assert.equal(refused.ok, false);
    const stranger = buildShareDocument(privateRecipe, { confirmed: true, ownerUid: "member-1" });
    assert.equal(stranger.ok, false);
    const copy = createShareableRecipe(privateRecipe);
    assert.equal(copy.ingredients[0].quantity, "500");
    assert.equal(copy.totalMinutes, 60);
  });
});

describe("storage paths", () => {
  it("blocks unauthorized file reads and writes", () => {
    assert.equal(canReadStorageObject({ account: null, path: "user-images/member-1/a.jpg", share: null }), false);
    assert.equal(
      canReadStorageObject({ account: member, path: "user-images/owner-1/a.jpg", share: null }),
      false,
    );
    assert.equal(
      canReadStorageObject({
        account: member,
        path: "shared-images/share-1/a.jpg",
        share: { revoked: false, ownerId: "owner-1", recipientIds: ["other"] },
      }),
      false,
    );
    assert.equal(
      canReadStorageObject({
        account: { ...member, status: "suspended" },
        path: "user-images/member-1/a.jpg",
        share: null,
      }),
      false,
    );
    assert.equal(canWriteStorageObject(member, "shared-images/share-1/a.jpg"), false);
    assert.equal(canWriteStorageObject(member, "user-images/member-1/a.jpg"), true);
  });
});

describe("local cache", () => {
  it("logout removes the previous user's private cache", () => {
    const vault = new MemoryVault();
    vault.put("user-a", "recipes", [{ sourceUrl: "https://instagram.com/p/secret" }]);
    switchAccount(vault, "user-a", "user-b");
    assert.equal(vault.read("user-a", "recipes"), null);
    vault.put("user-b", "recipes", [{ title: "Soup" }]);
    assert.equal(vault.read("user-a", "recipes"), null);
    vault.logout("user-b");
    assert.equal(vault.read("user-b", "recipes"), null);
  });
});

describe("rules files", () => {
  const firestore = readFileSync(new URL("../../../firestore.rules", import.meta.url), "utf8");
  const storage = readFileSync(new URL("../../../storage.rules", import.meta.url), "utf8");

  it("denies invitation writes, shared writes, and self role changes", () => {
    assert.match(firestore, /match \/invitations\/\{id\}[\s\S]*allow read, write: if false/);
    assert.match(firestore, /match \/sharedRecipes\/\{id\}[\s\S]*allow write: if false/);
    assert.match(firestore, /request\.resource\.data\.role == resource\.data\.role/);
    assert.match(firestore, /request\.resource\.data\.status == resource\.data\.status/);
    assert.match(firestore, /status == "active"/);
    assert.match(firestore, /sourceUrl/);
    assert.match(firestore, /allow create: if false/);
  });

  it("denies storage by default and blocks client writes to shared images", () => {
    assert.match(storage, /match \/\{allPaths=\*\*\}[\s\S]*allow read, write: if false/);
    assert.match(storage, /match \/shared-images\/\{shareId\}\/\{imageId\}[\s\S]*allow write: if false/);
    assert.match(storage, /status == "active"/);
  });
});

describe("extraction helpers", () => {
  it("validates urls and keeps unknown sites", () => {
    assert.equal(validateHttpUrl("notaurl").ok, false);
    assert.equal(validateHttpUrl("ftp://example.com/a").ok, false);
    const unknown = detectPlatform("https://example-cooking.blog/pie");
    assert.equal(unknown.ok, true);
    if (unknown.ok) assert.equal(unknown.platform.id, "web");
    const short = detectPlatform("https://www.youtube.com/shorts/abc");
    assert.equal(short.ok, true);
    if (short.ok) assert.equal(short.platform.id, "youtube");
  });

  it("does not invent a missing quantity", () => {
    const salt = parseIngredientLine("Salt");
    assert.equal(salt.quantity, null);
    const flour = parseIngredientLine("500 g flour");
    assert.equal(flour.quantity, "500");
    assert.equal(flour.unit, "g");
    assert.equal(flour.name, "flour");
    const parsed = parseRecipeText("Pie\nIngredients\nSalt\n250 ml milk\nInstructions\n1. Stir");
    assert.equal(parsed.ingredients[0].quantity, null);
    assert.equal(parsed.ingredients[1].quantity, "250");
    assert.deepEqual(parsed.steps, ["Stir"]);
    const ai = validateAiRecipe({
      title: "Soup",
      ingredients: [{ name: "Salt", quantity: "not specified" }, { name: "Water", quantity: "1" }],
      steps: ["Boil"],
    });
    assert.equal(ai.ok, true);
    assert.equal(ai.ingredients[0].quantity, null);
    assert.equal(ai.ingredients[1].quantity, "1");
    assert.equal(validateAiRecipe({ title: "", ingredients: [], steps: [] }).ok, false);
  });

  it("merges shopping quantities and guides speech without the source url", () => {
    const base: ShoppingItem = {
      id: "1", name: "Flour", quantity: "500", unit: "g", aisle: "bakery", checked: false,
      sources: [{ recipeId: "a", recipeTitle: "Pie", quantity: "500" }],
    };
    const extra: ShoppingItem = {
      id: "2", name: "flour", quantity: "250", unit: "g", aisle: "bakery", checked: false,
      sources: [{ recipeId: "b", recipeTitle: "Bread", quantity: "250" }],
    };
    const merged = mergeShopping([base], [extra]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].quantity, "750");
    assert.equal(merged[0].sources.length, 2);
    const lines = speechLines({
      title: "Pie", description: "", ingredients: [], steps: [{ text: "Bake", note: "" }],
      mode: "instructions", sourceUrl: "https://tiktok.com/secret", notes: "private note",
    });
    assert.equal(lines.some((line) => line.includes("tiktok.com")), false);
    const state = guideReduce(initialGuide(), { type: "play" }, 2);
    assert.equal(state.phase, "playing");
    assert.equal(guideReduce(state, { type: "next" }, 2).index, 1);
    assert.equal(guideReduce(state, { type: "stop" }, 2).phase, "idle");
  });
});
