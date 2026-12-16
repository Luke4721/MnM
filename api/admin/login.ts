import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminToken, checkPassword } from '../../server/adminAuth.js';
import proxy from '../../server/adminProxy.js';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const send = (status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
  };
  // ?to= shares this function: the Hobby plan caps a deployment at 12
  if (req.url?.includes('?to=')) return proxy(req, res);
  if (req.method !== 'POST') return send(405, { error: 'Method Not Allowed' });

  let password: unknown;
  try {
    let body: any = req.body;
    if (body === undefined) {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) return send(413, { error: 'Payload too large' });
      }
      body = raw;
    }
    if (typeof body === 'string') body = JSON.parse(body);
    password = body?.password;
  } catch {
    return send(400, { error: 'Invalid JSON' });
  }

  if (!checkPassword(password)) {
    await new Promise((r) => setTimeout(r, 750));
    return send(401, { error: 'Invalid password' });
  }
  const token = adminToken();
  if (!token) return send(503, { error: 'Admin auth is not configured on the server' });
  return send(200, { token });
}
