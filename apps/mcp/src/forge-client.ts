/** Thin authenticated client over the Forge business API. No business logic lives here. */
const baseUrl = (process.env.FORGE_API_URL || "http://localhost:4000").replace(/\/$/, "");
let token: string | null = null;

async function login(): Promise<string> {
  const email = process.env.FORGE_EMAIL;
  const password = process.env.FORGE_PASSWORD;
  if (!email || !password) {
    throw new Error("Set FORGE_EMAIL and FORGE_PASSWORD in the environment of the MCP server.");
  }
  const res = await fetch(`${baseUrl}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Forge login failed (${res.status}): ${await res.text()}`);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

export async function api<T = any>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  token ??= await login();
  const res = await fetch(`${baseUrl}/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && !retried) {
    token = null;
    return api<T>(method, path, body, true);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`Forge API ${method} ${path} failed (${res.status}): ${text.slice(0, 500)}`);
  return JSON.parse(text) as T;
}
