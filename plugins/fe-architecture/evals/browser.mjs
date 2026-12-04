import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function withPreview(projectDirectory, inspect) {
  const project = path.resolve(projectDirectory);
  const require = createRequire(path.join(project, 'package.json'));
  const { preview } = await import(pathToFileURL(require.resolve('vite')));
  const { chromium } = require('playwright');
  const server = await preview({ root: project, configFile: path.join(project, 'vite.config.mjs'),
    preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
    await inspect(page, url);
  } finally {
    await browser?.close();
    await server.close();
  }
}
