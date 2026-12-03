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
  await expect(about).toContainText('Project & license');
  await expect(about).toContainText('Privacy & offline use');
  await expect(about).toContainText('The software is provided without warranty');
  await expect(about).toContainText('Pseudonymization does not guarantee anonymity');
  await expect(about).toContainText('Your text and mappings are processed locally');
  await expect(about.getByRole('link',{name:/Project & source code/})).toBeVisible();
  await expect(about.getByRole('link',{name:/Releases & downloads/})).toBeVisible();
  await expect(about.getByRole('link',{name:/Report an issue/})).toBeVisible();
  await expect(about.getByRole('button',{name:'Close',exact:true})).toBeVisible();
  await expect(about.getByRole('link',{name:/Download HTML app/})).toHaveAttribute('download',filename);
});


test('About switches immediately when language preference changes', async ({page})=>{
  await page.goto(html);
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await page.locator('#ui-language').selectOption('en');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'About Anonymat'}).click();
  await expect(page.getByRole('dialog',{name:'About Anonymat'})).toContainText('Privacy & offline use');
  await page.getByRole('button',{name:'Close about'}).click();
  await page.getByRole('button',{name:'Open settings'}).click();
  await page.locator('#ui-language').selectOption('de');
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.getByRole('button',{name:'Über Anonymat'}).click();
  await expect(page.getByRole('dialog',{name:'Über Anonymat'})).toContainText('Datenschutz & Offline-Nutzung');
});

test('release check is opt-in and sends only a fixed public metadata request',async({page})=>{
  const requests:string[]=[];
  await page.route('https://api.github.com/repos/Uli-Z/Anonymat/releases**',async route=>{
    const request=route.request();
    requests.push(request.url());
    expect(request.method()).toBe('GET');
    expect(request.postData()).toBeNull();
    expect(request.headers()['referer']).toBeUndefined();
    await route.fulfill({json:[
      {tag_name:'v99.0.0-alpha.10',draft:false,prerelease:true},
      {tag_name:'v99.0.0-alpha.2',draft:false,prerelease:true},
      {tag_name:'v100.0.0',draft:true,prerelease:false}
    ],headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto(html);
  await page.locator('.cm-content').fill('PRIVATE_TEST_SENTINEL_7c3f12');
  await page.getByRole('button',{name:'Über Anonymat'}).click();
  const about=page.getByRole('dialog',{name:'Über Anonymat'});
  await expect(about).toBeVisible();
  expect(requests).toEqual([]);
  await about.getByRole('checkbox',{name:'Auch Vorabversionen berücksichtigen'}).setChecked(true);
  await about.getByRole('button',{name:'Nach Updates suchen'}).click();
  await expect(about).toContainText('Verfügbare Version: 99.0.0-alpha.10');
  await expect(about).toContainText('Eine neuere Version ist verfügbar.');
  await expect(about.getByRole('link',{name:/Veröffentlichung öffnen/})).toHaveAttribute('href','https://github.com/Uli-Z/Anonymat/releases/tag/v99.0.0-alpha.10');
  expect(requests).toEqual(['https://api.github.com/repos/Uli-Z/Anonymat/releases?per_page=100']);
  await about.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(page.locator('.cm-content')).toContainText('PRIVATE_TEST_SENTINEL_7c3f12');
});

test('stable channel uses the stable endpoint and a failed check is recoverable',async({page})=>{
  let requests=0;
  await page.route('https://api.github.com/repos/Uli-Z/Anonymat/releases/latest',async route=>{
    requests++;
    if(requests===1){await route.abort();return;}
    await route.fulfill({json:{tag_name:'v99.0.0',draft:false,prerelease:false},headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto(html);
  await page.getByRole('button',{name:'Über Anonymat'}).click();
  const about=page.getByRole('dialog',{name:'Über Anonymat'});
  await about.getByRole('checkbox',{name:'Auch Vorabversionen berücksichtigen'}).setChecked(false);
  await about.getByRole('button',{name:'Nach Updates suchen'}).click();
  await expect(about).toContainText('Versionsprüfung nicht möglich.');
  await about.getByRole('button',{name:'Nach Updates suchen'}).click();
  await expect(about).toContainText('Verfügbare Version: 99.0.0');
  expect(requests).toBe(2);
});
