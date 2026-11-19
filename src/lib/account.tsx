import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { firebaseConfigured } from "@/lib/public-config";
import { idbDrop } from "@/lib/idb";
import type { AccountSnapshot } from "@/lib/firebase-client";

const empty: AccountSnapshot = {
  phase: firebaseConfigured() ? "loading" : "unconfigured",
  uid: null,
  email: null,
  profile: null,
};

const AccountContext = createContext<AccountSnapshot>(empty);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<AccountSnapshot>(empty);
  useEffect(() => {
    if (!firebaseConfigured()) return;
    let stop: () => void = () => undefined;
    let previous: string | null = null;
    let cancelled = false;
    void import("@/lib/firebase-client").then((mod) => {
      if (cancelled) return;
      stop = mod.watchAccount((next) => {
        if (previous && previous !== next.uid) void idbDrop(previous);
        if (!next.uid && previous) void idbDrop(previous);
        previous = next.uid;
        setSnapshot(next);
      });
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
  return <AccountContext.Provider value={snapshot}>{children}</AccountContext.Provider>;
}

export function useAccount() {
  return useContext(AccountContext);
}
