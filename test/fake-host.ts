// A host for tests: everything lives in memory, the clock stands still until you move it,
// and `respond` answers HTTP requests. It must pass the same contract as every real adapter.
import type { Host, HttpRequest } from "../src/engine/host";

export type Responder = (request: HttpRequest) => Promise<[number, unknown]>;

export interface FakeHost extends Host {
  requests: HttpRequest[];
  files: Map<string, string>;
  sent: Map<string, string>;
  keys: Map<string, string>;
  tick(ms: number): void;
}

export const FIXED_NOW = 1_797_000_000_000; // 11 December 2026

export function fakeHost({ respond = () => Promise.reject(new Error("offline")), now = FIXED_NOW }: { respond?: Responder; now?: number } = {}): FakeHost {
  let clock = now;
  const files = new Map<string, string>();
  const sent = new Map<string, string>();
  const keys = new Map<string, string>();
  const requests: HttpRequest[] = [];
  return {
    requests, files, sent, keys,
    tick(ms) { clock += ms; },
    async fetch(request) {
      requests.push(request);
      const [status, json] = await respond(request);
      return { status, json: structuredClone(json) };
    },
    storage: { read: (name) => files.get(name) ?? null, write: (name, text) => { files.set(name, text); } },
    inbox: { read: (name) => Promise.resolve(sent.get(name) ?? null), remove: (name) => { sent.delete(name); } },
    secrets: { get: (key) => keys.get(key) ?? null, set: (key, value) => { keys.set(key, value); } },
    now: () => clock,
  };
}
