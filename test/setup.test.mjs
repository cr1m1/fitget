// The Google client check that runs the moment someone drops their client file on the designer.
import { expect, test } from "vitest";
import { checkClient } from "../setup.mjs";

const desktop = { installed: { client_id: "123-abc.apps.googleusercontent.com", client_secret: "GOCSPX-x", project_id: "fitget-1", redirect_uris: ["http://localhost"] } };

test("a Desktop app client file passes", () => {
  expect(checkClient(JSON.stringify(desktop)).client_id).toBe(desktop.installed.client_id);
});

test.each([
  ["not JSON", "{oops", /isn't a JSON file/],
  ["a Web application client", JSON.stringify({ web: desktop.installed }), /Web application client.*Desktop app/],
  ["some other JSON", JSON.stringify({ type: "service_account" }), /isn't a Google OAuth client file/],
  ["no client ID", JSON.stringify({ installed: { ...desktop.installed, client_id: "x" } }), /no valid client ID/],
  ["no secret", JSON.stringify({ installed: { ...desktop.installed, client_secret: "" } }), /no client secret/],
])("%s is turned away with a sentence that says what to do", (_, text, message) => {
  expect(() => checkClient(text)).toThrow(message);
});
