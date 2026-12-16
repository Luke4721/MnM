import type { IncomingMessage, ServerResponse } from 'node:http';
import { env } from 'node:process';
import { isAdminRequest } from '../../server/adminAuth.js';

// Admin-only pass-through, so provider keys never reach the browser.
export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const send = (status: number, body: string) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  };
  const fail = (status: number, message: string) => send(status, JSON.stringify({ message, error: { message } }));
  if (!isAdminRequest(req)) return fail(401, 'Please log in to the admin panel again.');

  const to = new URL(req.url || '/', 'http://localhost').searchParams.get('to');
  let url: string;
  let init: RequestInit;
  try {
    let body: any = req.body;
    if (body === undefined && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      body = raw;
    }
    if (typeof body === 'string') body = body ? JSON.parse(body) : {};

    if (to === 'enquiries' && req.method === 'GET') {
      url = 'https://p86hnz1tyf.execute-api.us-east-1.amazonaws.com/prod/enquiries';
      init = { headers: env.ENQUIRIES_API_KEY ? { 'x-api-key': env.ENQUIRIES_API_KEY } : {} };
    } else if (to === 'openrouter' && req.method === 'POST') {
      const key = env.OPENROUTER_KEY || env.VITE_OPENROUTER_KEY;
      if (!key) return fail(503, 'OpenRouter key is not configured on the server.');
      url = 'https://openrouter.ai/api/v1/chat/completions';
      init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: 'google/gemini-2.5-flash', messages: body.messages, temperature: body.temperature }),
      };
    } else if (to === 'bolna' && req.method === 'POST') {
      const key = env.BOLNA_KEY || env.VITE_BOLNA_KEY;
      if (!key) return fail(503, 'Bolna key is not configured on the server.');
      url = 'https://api.bolna.ai/call';
      init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          agent_id: env.BOLNA_AGENT_ID || env.VITE_BOLNA_AGENT_ID || 'bolna-telecaller-v1',
          recipient_phone_number: body.recipient_phone_number,
          user_data: body.user_data,
        }),
      };
    } else {
      return fail(400, 'Unknown proxy target.');
    }
  } catch {
    return fail(400, 'Invalid JSON');
  }

  try {
    const upstream = await fetch(url, { ...init, signal: AbortSignal.timeout(55000) });
    return send(upstream.status, await upstream.text());
  } catch {
    return fail(502, 'Upstream request failed.');
  }
}
