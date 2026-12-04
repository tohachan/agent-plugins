export function entriesFixture() {
  const entries = [{ id: 'a', name: 'Amber', status: 'Waiting' }, { id: 'b', name: 'Blue', status: 'Ready' }];
  function configure(server) {
    server.middlewares.use('/api/entries', async (req, res, next) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET' && pathname === '/') return res.end(JSON.stringify(entries));
      const entry = entries.find(record => '/' + record.id === pathname);
      if (req.method !== 'PATCH' || !entry) return next();
      let body = '';
      for await (const chunk of req) body += chunk;
      let name;
      try { name = JSON.parse(body).name; } catch { /* respond with validation error */ }
      if (typeof name !== 'string' || !name.trim() || name === 'Reserved') {
        res.statusCode = 422;
        return res.end(JSON.stringify({ error: 'Name unavailable' }));
      }
      entry.name = name;
      return res.end(JSON.stringify(entry));
    });
  }
  return { name: 'local-entries', configureServer: configure, configurePreviewServer: configure };
}
