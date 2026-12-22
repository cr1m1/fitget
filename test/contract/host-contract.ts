// The host contract as tests. Every adapter runs this suite: the fake, the Scriptable adapter on the shim,
// and (through its own XCTest port in mac/) the Mac widget's bridge.
import { describe, expect, test } from "vitest";
import type { Host } from "../../src/engine/host";
import type { Responder } from "../fake-host";

export interface Subject {
  host: Host;
  /** Puts a file where the host's inbox will find it, as the Mac does through iCloud. */
  deliver(name: string, text: string): void;
}
export type MakeSubject = (options: { respond: Responder }) => Subject;

const ok: Responder = () => Promise.resolve([200, { fine: true }]);

export function hostContract(name: string, make: MakeSubject) {
  describe(`${name} keeps the host contract`, () => {
    test("storage reads back what it wrote, and null for names it never saw", () => {
      const { host } = make({ respond: ok });
      expect(host.storage.read("sleep")).toBeNull();
      host.storage.write("sleep", '{"a":1}');
      expect(host.storage.read("sleep")).toBe('{"a":1}');
      host.storage.write("sleep", "{}");
      expect(host.storage.read("sleep")).toBe("{}");
      expect(host.storage.read("steps")).toBeNull();
    });

    test("secrets read back what was set, and null for missing keys", () => {
      const { host } = make({ respond: ok });
      expect(host.secrets.get("fitget.login")).toBeNull();
      host.secrets.set("fitget.login", "token");
      expect(host.secrets.get("fitget.login")).toBe("token");
    });

    test("the inbox reads delivered files once they are there, and removing them is final", async () => {
      const subject = make({ respond: ok });
      expect(await subject.host.inbox.read("designs")).toBeNull();
      subject.deliver("designs", "[]");
      expect(await subject.host.inbox.read("designs")).toBe("[]");
      subject.host.inbox.remove("designs");
      expect(await subject.host.inbox.read("designs")).toBeNull();
    });

    test("storage and the inbox are separate places", async () => {
      const subject = make({ respond: ok });
      subject.host.storage.write("designs", "here");
      expect(await subject.host.inbox.read("designs")).toBeNull();
      subject.deliver("login", "sent");
      expect(subject.host.storage.read("login")).toBeNull();
    });

    test("fetch passes the request on and returns the status and JSON, errors included", async () => {
      const seen: unknown[] = [];
      const { host } = make({ respond: (r) => { seen.push(r); return Promise.resolve(r.url.endsWith("/bad") ? [400, { error: "no" }] : [200, { n: 1 }]); } });
      const request = { url: "https://example.test/good", method: "POST", headers: { A: "b" }, body: "x=1", timeout: 15 };
      expect(await host.fetch(request)).toEqual({ status: 200, json: { n: 1 } });
      expect(await host.fetch({ ...request, url: "https://example.test/bad" })).toEqual({ status: 400, json: { error: "no" } });
      expect(seen[0]).toMatchObject({ url: request.url, method: "POST", headers: { A: "b" }, body: "x=1" });
    });

    test("fetch rejects when the network fails", async () => {
      const { host } = make({ respond: () => Promise.reject(new Error("offline")) });
      await expect(host.fetch({ url: "https://example.test", method: "GET", headers: {}, timeout: 15 })).rejects.toThrow();
    });

    test("the clock gives whole milliseconds that never run backwards", () => {
      const { host } = make({ respond: ok });
      const a = host.now();
      const b = host.now();
      expect(Number.isInteger(a)).toBe(true);
      expect(b).toBeGreaterThanOrEqual(a);
      expect(a).toBeGreaterThan(Date.UTC(2024, 0, 1));
    });
  });
}
