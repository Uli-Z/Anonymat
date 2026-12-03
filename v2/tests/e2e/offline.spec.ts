import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const html=pathToFileURL(resolve('dist/index.html')).href;
test.use({locale:'de-DE'});

test('portable HTML works with the network disabled from first launch',async({page,context})=>{
  const network:string[]=[];
  page.on('request',request=>{if(/^https?:/i.test(request.url()))network.push(request.url());});
  await context.setOffline(true);
  await page.addInitScript(()=>localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
  await page.goto(html);
  await page.locator('.cm-content').fill('Frau Müller, Kontakt anna@example.org.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('Frau [PERSON_001], Kontakt [EMAIL_001].');
  await page.getByRole('button',{name:/KI-Antwort einfügen/}).click();
  await page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'}).fill('Frau [PERSON_001]; [EMAIL_001]; [PERSON_999].');
  await expect(page.locator('.restore-preview')).toContainText('Frau Müller; anna@example.org; [PERSON_999].');
  await expect(page.getByText('1 markierte Stellen sind möglicherweise neu oder nicht wiederhergestellt. Bitte prüfen.')).toBeVisible();
  expect(network).toEqual([]);
});

test('optional Storage API failure does not block existing local rules',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('anonymat-first-run-ack-v2','accepted');
    Object.defineProperty(navigator,'storage',{configurable:true,get(){throw new Error('Storage API unavailable');}});
  });
  await page.goto(html);
  await page.evaluate(async()=>{
    localStorage.removeItem('anonymat-learning-consent-v1');
    const request=indexedDB.open('anonymat-learned-rules',1);
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      request.onupgradeneeded=()=>request.result.createObjectStore('rules',{keyPath:'key'});
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('rules','readwrite');
      tx.objectStore('rules').put({key:'zorbelfix',term:'Zorbelfix',kind:'PERSON',updatedAt:Date.now()});
      tx.objectStore('rules').put({key:'\u0000anonymat-memory-consent',consent:'on'});
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Zorbelfix löschen'})).toBeVisible();
  await expect(page.getByText('Persistenter Speicherschutz ist in diesem Browser nicht verfügbar.')).toBeVisible();
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Zorbelfix antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Zorbelfix');
});
