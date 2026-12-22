import { host, now } from "./host";

// Google sign-in and requests. Tokens live in the host's secrets, requests go through its fetch.

export const LOGIN = "fitget.login";
export const HEALTH = "https://health.googleapis.com/v4/users/me/dataTypes";
export class SignedOut extends Error {}
export interface Login { clientId: string; clientSecret: string; refreshToken: string; accessToken: string; expiresAt: number }
export interface Token { access_token: string; refresh_token?: string; expires_in: number }
export interface GoogleError { error?: string | { message?: string }; error_description?: string }
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- JSON.parse can't check the shape; the caller names what it saved
export const load = <T>(key: string): T | null => { const text = host().secrets.get(key); return text === null ? null : (JSON.parse(text) as T); };
export const save = (key: string, value: unknown) => { host().secrets.set(key, JSON.stringify(value)); };
export const signedIn = () => host().secrets.get(LOGIN) !== null;

export async function send<T>(url: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<T> {
  const { status, json } = await host().fetch({ url, method, headers, timeout: 15, ...(body && { body }) });
  if (status === 200) return json as T;
  const failure = json as GoogleError;
  if (status === 401 || failure.error === "invalid_grant") throw new SignedOut("Your Google sign-in has expired.");
  throw new Error(`Google error ${status}: ${failure.error_description ?? (typeof failure.error === "object" ? failure.error.message : failure.error) ?? "no details"}`);
}

export function requestToken(login: Pick<Login, "clientId" | "clientSecret">, fields: Record<string, string>) {
  const form = { client_id: login.clientId, client_secret: login.clientSecret, ...fields };
  return send<Token>("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"),
  });
}

export function saveLogin(login: Pick<Login, "clientId" | "clientSecret"> & Partial<Login>, token: Token): Login {
  const saved: Login = {
    ...login,
    refreshToken: token.refresh_token ?? login.refreshToken ?? "",
    accessToken: token.access_token,
    expiresAt: now() + token.expires_in * 1000,
  };
  save(LOGIN, saved);
  return saved;
}

/** Finishes the sign-in that setup.mjs started, using the values in its QR code. */
export async function signIn({ code, verifier, redirect, id, secret }: Record<string, string>) {
  const login = { clientId: id ?? "", clientSecret: secret ?? "" };
  const token = await requestToken(login, {
    grant_type: "authorization_code", code: code ?? "", code_verifier: verifier ?? "", redirect_uri: redirect ?? "",
  });
  saveLogin(login, token);
}

export async function accessToken(): Promise<string> {
  const login = load<Login>(LOGIN);
  if (!login) throw new SignedOut("Not signed in.");
  if (login.expiresAt > now() + 60_000) return login.accessToken;
  const token = await requestToken(login, { grant_type: "refresh_token", refresh_token: login.refreshToken });
  return saveLogin(login, token).accessToken;
}

/** The part of a Google Cloud client file fitget uses. */
export interface ClientFile { client_id: string; client_secret: string; project_id?: string }

/**
 * Checks a client file from Google Cloud and returns its `installed` part, or throws a sentence that says
 * what to fix. Both designers run it the moment the file arrives, so mistakes show while the console is open.
 */
export function checkClient(text: string): ClientFile {
  let file: { web?: unknown; installed?: Partial<ClientFile> } | null;
  try { file = JSON.parse(text) as typeof file; } catch { throw new Error("That isn't a JSON file. Download the client's JSON from Google Cloud and try again."); }
  if (file?.web) throw new Error("That's a Web application client. fitget needs a Desktop app client: create one under Clients and download its JSON.");
  const client = file?.installed;
  if (!client) throw new Error("That isn't a Google OAuth client file. Download it from Clients in Google Auth Platform.");
  if (typeof client.client_id !== "string" || !client.client_id.endsWith(".apps.googleusercontent.com")) throw new Error("The file has no valid client ID. Download it again from Google Cloud.");
  if (typeof client.client_secret !== "string" || !client.client_secret) throw new Error("The file has no client secret. Create a new secret for the client in Google Cloud, then download the JSON again.");
  return { client_id: client.client_id, client_secret: client.client_secret, ...(client.project_id && { project_id: client.project_id }) };
}

/** The four read-only scopes fitget asks Google for. */
export const SCOPES = ["sleep", "health_metrics_and_measurements", "nutrition", "activity_and_fitness"].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);
