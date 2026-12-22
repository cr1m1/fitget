// The designer's server is setup.mjs (npm start). Opened without it, the designer still works and sends by QR code.
export interface Status { icloud: boolean; client: { ok: true; project: string | null } | null }

export async function status(): Promise<Status | null> {
  try {
    const response = await fetch("/status");
    return response.ok ? ((await response.json()) as Status) : null;
  } catch {
    return null;
  }
}

export async function sendDesign(design: unknown): Promise<boolean> {
  try {
    const response = await fetch("/design", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(design) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Sends the Google client file. The server checks it and answers with a sentence when something is wrong. */
export async function sendClient(text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch("/client", { method: "POST", headers: { "content-type": "application/json" }, body: text });
    if (response.ok) return { ok: true };
    const { error } = (await response.json()) as { error?: string };
    return { ok: false, error: error ?? "The designer's server refused the file." };
  } catch {
    return { ok: false, error: "The designer's server isn't running. Run npm start in the fitget folder." };
  }
}
