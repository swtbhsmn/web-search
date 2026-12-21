import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type AuthConfig, type User } from "./api";

interface AuthState {
  /** undefined while loading, null when signed out. */
  user: User | null | undefined;
  config: AuthConfig | undefined;
  signIn(email: string, password: string): Promise<void>;
  signUp(name: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  updateName(name: string): Promise<void>;
  refreshConfig(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [config, setConfig] = useState<AuthConfig>();

  const refreshConfig = useCallback(async () => {
    setConfig(await api<AuthConfig>("/api/auth/config").catch(() => ({ accounts: false, signup_enabled: false })));
  }, []);

  // On load: is there a session cookie for a signed-in user?
  useEffect(() => {
    refreshConfig();
    api<{ user: User }>("/api/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) console.error(e);
        setUser(null);
      });
  }, [refreshConfig]);

  const value = useMemo<AuthState>(() => ({
    user,
    config,
    refreshConfig,
    async signIn(email, password) {
      const r = await api<{ user: User }>("/api/auth/signin", "POST", { email, password });
      setUser(r.user);
    },
    async signUp(name, email, password) {
      const r = await api<{ user: User }>("/api/auth/signup", "POST", { name, email, password });
      setUser(r.user);
      refreshConfig();
    },
    async updateName(name) {
      const r = await api<{ user: User }>("/api/auth/me", "PATCH", { name });
      setUser(r.user);
    },
    async signOut() {
      await api("/api/auth/signout", "POST").catch(() => undefined);
      setUser(null);
    },
  }), [user, config, refreshConfig]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
