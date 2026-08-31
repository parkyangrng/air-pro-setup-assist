import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.AIR_PRO_ORDER_PORT || 8787);
const orders = [];

function send(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  response.end(JSON.stringify(body, null, 2));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validateOrder(body) {
  const errors = [];
  if (!body?.customer?.name) errors.push('customer.name is required');
  if (!body?.customer?.phone) errors.push('customer.phone is required');
  if (!Array.isArray(body?.items) || body.items.length === 0) errors.push('at least one item is required');
  return errors;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || '127.0.0.1'}`);
  if (request.method === 'OPTIONS') return send(response, 204, {});

  if (request.method === 'GET' && url.pathname === '/health') {
    return send(response, 200, { ok: true, service: 'air-pro-dummy-order-backend', orderCount: orders.length });
  }

  if (request.method === 'GET' && url.pathname === '/openapi.json') {
    const spec = JSON.parse(await readFile(new URL('./openapi.json', import.meta.url), 'utf8'));
    return send(response, 200, spec);
  }

  if (request.method === 'GET' && url.pathname === '/orders') {
    return send(response, 200, { records: orders });
  }

  if (request.method === 'POST' && url.pathname === '/orders') {
    try {
      const body = await readJson(request);
      const errors = validateOrder(body);
      if (errors.length) return send(response, 400, { message: 'Invalid order', errors });
      const order = {
        orderId: `AIR-${randomUUID().slice(0, 8).toUpperCase()}`,
        status: 'accepted',
        createdAt: new Date().toISOString(),
        customer: body.customer,
        pickupTime: body.pickupTime || 'ASAP',
        items: body.items,
        notes: body.notes || ''
      };
      orders.push(order);
      return send(response, 201, order);
    } catch (error) {
      return send(response, 400, { message: 'Request body must be valid JSON.', detail: error.message });
    }
  }

  return send(response, 404, { message: 'Not found' });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`AIR Pro dummy order backend listening on http://127.0.0.1:${port}`);
});
