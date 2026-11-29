import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string };

const file = resolve('dist/index.html');
const html = pathToFileURL(file).href;
const original = readFileSync(file);
const filename = 'anonymat-' + version + '.html';

test.use({ locale: 'de-DE' });
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
});

test('desktop download returns original bytes, never the current text', async ({page}) => {
  const server = createServer((_req,res) => {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    res.end(original);
  });
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test server address');
    await page.setViewportSize({width:1440,height:900});
    await page.goto('http://127.0.0.1:'+address.port+'/?test=1#test');
    await page.locator('.cm-content').fill('PRIVATE_TEST_SENTINEL_7c3f12');
    const link = page.getByRole('link',{name:'HTML-App herunterladen',exact:true});
    await expect(link).toBeInViewport();
    await expect(link).toHaveAttribute('href','http://127.0.0.1:'+address.port+'/');
    const [download] = await Promise.all([page.waitForEvent('download'),link.click()]);
    expect(download.suggestedFilename()).toBe(filename);
    const downloadedPath = await download.path();
    expect(readFileSync(downloadedPath).equals(original)).toBe(true);
    await expect(page.locator('.cm-content')).toContainText('PRIVATE_TEST_SENTINEL_7c3f12');
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(()=>resolve()));
  }
});

test('mobile About has the exact build version, disclaimer and download', async ({page}) => {
  await page.setViewportSize({width:390,height:740});
  await page.goto(html);
  await page.locator('.cm-content').fill('Beispieltext');
  await page.getByRole('button',{name:'Über Anonymat'}).click();
  const about = page.getByRole('dialog',{name:'Über Anonymat'});
  await expect(about).toBeVisible();
  await expect(about).toContainText('Version '+version);
  await expect(about).toContainText('gesetzlich zulässigen Umfang');
  await expect(about.getByRole('link',{name:/Projekt & Quellcode/})).toHaveAttribute('href','https://github.com/Uli-Z/Anonymat');
  await expect(about.getByRole('link',{name:/HTML-App herunterladen/})).toHaveAttribute('download',filename);
  await expect(about.getByRole('link',{name:/HTML-App herunterladen/})).toHaveAttribute('href',html);
  await about.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(about).not.toBeVisible();
  await expect(page.locator('.cm-content')).toContainText('Beispieltext');
});

test('About and download respect English language preference', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('anonymat-ui-language-v1','en'));
  await page.goto(html);
  await page.getByRole('button',{name:'About Anonymat'}).click();
  const about = page.getByRole('dialog',{name:'About Anonymat'});
  await expect(about).toContainText('Liability & responsibility');
  await expect(about.getByRole('link',{name:/Download HTML app/})).toHaveAttribute('download',filename);
});
