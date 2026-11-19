import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  query,
  setDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import { getFunctions, httpsCallable, type Functions } from "firebase/functions";
import { firebaseConfigured, publicConfig } from "@/lib/public-config";

export type Profile = {
  displayName?: string;
  email?: string;
  handle?: string;
  status?: "pending" | "active" | "suspended" | "revoked";
  role?: "owner" | "member";
  invitationId?: string | null;
  createdAt?: string;
};

export type AccountPhase = "unconfigured" | "loading" | "signed_out" | "pending" | "active" | "suspended" | "revoked";

export type AccountSnapshot = {
  phase: AccountPhase;
  uid: string | null;
  email: string | null;
  profile: Profile | null;
};

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;

export function services() {
  if (!firebaseConfigured()) return null;
  if (!app) {
    app = initializeApp(publicConfig.firebase);
    db = initializeFirestore(app, { localCache: memoryLocalCache() });
    functions = getFunctions(app, publicConfig.functionsRegion);
  }
  return { app, auth: getAuth(app), db: db!, functions: functions! };
}

export function watchAccount(set: (snapshot: AccountSnapshot) => void) {
  const loaded = services();
  if (!loaded) {
    set({ phase: "unconfigured", uid: null, email: null, profile: null });
    return () => undefined;
  }
  let stopDoc: () => void = () => undefined;
  const stopAuth = onAuthStateChanged(loaded.auth, (user) => {
    stopDoc();
    if (!user) {
      set({ phase: "signed_out", uid: null, email: null, profile: null });
      return;
    }
    stopDoc = onSnapshot(
      doc(loaded.db, "users", user.uid),
      (snap) => {
        const profile = snap.exists() ? (snap.data() as Profile) : null;
        const status = profile?.status;
        const phase: AccountPhase =
          status === "active" || status === "suspended" || status === "revoked" || status === "pending"
            ? status
            : "pending";
        set({ phase, uid: user.uid, email: user.email, profile });
      },
      () => set({ phase: "signed_out", uid: null, email: user.email, profile: null }),
    );
  });
  return () => {
    stopDoc();
    stopAuth();
  };
}

export async function signOutAccount() {
  const loaded = services();
  if (!loaded) return;
  await signOut(loaded.auth);
}

export async function emailSignIn(email: string, password: string) {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  await signInWithEmailAndPassword(loaded.auth, email, password);
}

export async function emailRegister(email: string, password: string, name: string) {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  const cred = await createUserWithEmailAndPassword(loaded.auth, email, password);
  if (name) await import("firebase/auth").then(({ updateProfile }) => updateProfile(cred.user, { displayName: name }));
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function googleSignIn() {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  await signInWithPopup(loaded.auth, new GoogleAuthProvider());
}

export async function resetPassword(email: string) {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  await sendPasswordResetEmail(loaded.auth, email);
}

export async function callFn<T>(name: string, data: Record<string, unknown>) {
  const loaded = services();
  if (!loaded) return { ok: false as const, error: "unconfigured" };
  try {
    const fn = httpsCallable(loaded.functions, name);
    const result = await fn(data);
    return result.data as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    return { ok: false as const, error: message };
  }
}

export function recipeQuery(uid: string) {
  const loaded = services();
  if (!loaded) return null;
  return query(collection(loaded.db, "recipes"), where("ownerId", "==", uid));
}

export function shoppingQuery(uid: string) {
  const loaded = services();
  if (!loaded) return null;
  return collection(loaded.db, "shoppingLists", uid, "items");
}

export async function writeDoc(path: string[], data: Record<string, unknown>) {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  await setDoc(doc(loaded.db, path[0], ...path.slice(1)), data, { merge: true });
}

export async function removeDoc(path: string[]) {
  const loaded = services();
  if (!loaded) throw new Error("unconfigured");
  await deleteDoc(doc(loaded.db, path[0], ...path.slice(1)));
}

export async function readOwnedRecipes(uid: string) {
  const loaded = services();
  if (!loaded) return [];
  const snap = await getDocs(query(collection(loaded.db, "recipes"), where("ownerId", "==", uid)));
  return snap.docs.map((item) => item.data());
}

export type { User };
