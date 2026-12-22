// The host contract: everything the engine needs from the place it runs.
// There is one adapter per host (src/scriptable/host.ts on the phone, the designer and the Mac widget)
// and a fake for tests (test/fake-host.mjs). Engine code reaches the network, storage, secrets and the
// clock only through here, and lint rules enforce it.

export interface HttpRequest { url: string; method: string; headers: Record<string, string>; body?: string; timeout: number }
export interface HttpResponse { status: number; json: unknown }

export interface Host {
  /** One HTTP request whose answer is JSON. Rejects when the network fails. */
  fetch(request: HttpRequest): Promise<HttpResponse>;
  /** Text kept on this device by name, such as a type's history. */
  storage: { read(name: string): string | null; write(name: string, text: string): void };
  /** Files another device left for this one, such as designs the Mac sent through iCloud. */
  inbox: { read(name: string): Promise<string | null>; remove(name: string): void };
  /** Small secrets, such as the Google sign-in, kept in the system keychain. */
  secrets: { get(key: string): string | null; set(key: string, value: string): void };
  /** Milliseconds since 1970, like Date.now(). */
  now(): number;
}

let current: Host | null = null;

export function setHost(host: Host) {
  current = host;
}

export function host(): Host {
  if (!current) throw new Error("fitget has no host yet. Call setHost() before using the engine.");
  return current;
}

export const now = () => host().now();
