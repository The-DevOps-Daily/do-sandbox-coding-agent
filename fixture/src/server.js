import { createServer } from 'node:http';
import { formatBytes } from './format.js';

const port = Number(process.env.PORT ?? 8080);

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok\n');
    return;
  }
  if (url.pathname === '/size') {
    const bytes = Number(url.searchParams.get('bytes'));
    try {
      const body = JSON.stringify({ bytes, human: formatBytes(bytes) });
      res.writeHead(200, { 'content-type': 'application/json' }).end(body + '\n');
    } catch (err) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err.message }) + '\n');
    }
    return;
  }
  res.writeHead(404).end();
}).listen(port, () => console.log(`size-service listening on :${port}`));
