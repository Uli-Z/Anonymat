import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const html=pathToFileURL(resolve('dist/index.html')).href;

test.use({ locale: 'de-DE' });

async function markLastWord(page:import('@playwright/test').Page,word:string,remember=true):Promise<void>{
  const editor=page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  for(let i=0;i<word.length;i++)await page.keyboard.press('Shift+ArrowLeft');
  const popover=page.locator('.selection-popover');
  const checkbox=popover.getByRole('checkbox',{name:'Dauerhaft merken'});
  await checkbox.setChecked(remember);
  await popover.getByRole('button',{name:'Name',exact:true}).click();
}
async function expectStored(page:import('@playwright/test').Page,term:string):Promise<void>{
  await expect(page.getByRole('dialog',{name:'Ersetzungen dauerhaft merken?'})).not.toBeVisible();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff '+term+' löschen'})).toBeVisible();
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
}
test.beforeEach(async({page})=>{
  await page.addInitScript(() => localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
  await page.goto(html);
});

test('explicit permanent selection and local consent make the term active in the next document',async({page})=>{
  await page.locator('.cm-content').fill('Bitte Zorbel');
  await markLastWord(page,'Zorbel');
  await expectStored(page,'Zorbel');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Zorbel');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(0);
  await expect(page.locator('.cm-anonymat-active')).toHaveAttribute('title',/Wird pseudonymisiert.*lokalen Gedächtnis/);
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('[PERSON_001] antwortet.');
});

test('stored rules survive reload and can be deleted without an auto-apply checkbox',async({page})=>{
  await page.locator('.cm-content').fill('Bitte Zorbel');
  await markLastWord(page,'Zorbel');
  await expectStored(page,'Zorbel');
  // Ensure the consent and IndexedDB transaction are durable before reloading:
  // slower browsers may otherwise race the page teardown.
  await expect.poll(async()=>{
    return page.evaluate(async()=>{
      const request=indexedDB.open('anonymat-learned-rules',1);
      return new Promise<boolean>(resolve=>{
        request.onerror=()=>resolve(false);
        request.onsuccess=()=>{
          const db=request.result;
          const tx=db.transaction('rules','readonly');
          const rule=tx.objectStore('rules').get('zorbel');
          const consent=tx.objectStore('rules').get('\u0000anonymat-memory-consent');
          tx.oncomplete=()=>{resolve(rule.result?.term==='Zorbel'&&consent.result?.consent==='on');db.close();};
          tx.onerror=()=>{db.close();resolve(false);};
        };
      });
    });
  }).toBe(true);
  // Simulate file:// localStorage being unavailable after reload while IDB survives.
  await page.evaluate(()=>localStorage.removeItem('anonymat-learning-consent-v1'));
  await page.reload();
  // The IndexedDB rules are loaded asynchronously on startup; wait for that
  // state before testing detection in a new document.
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Zorbel löschen'})).toBeVisible();
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Zorbel');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.locator('.learned-row input[type="checkbox"]')).toHaveCount(0);
  await page.getByRole('button',{name:'Gelernten Begriff Zorbel löschen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Zorbel löschen'})).toHaveCount(0);
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
});

test('old stored suggestions become active rules without repeated confirmation',async({page})=>{
  await page.evaluate(async()=>{
    localStorage.setItem('anonymat-learning-consent-v1','on');
    const request=indexedDB.open('anonymat-learned-rules',1);
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      request.onupgradeneeded=()=>request.result.createObjectStore('rules',{keyPath:'key'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('rules','readwrite');
      for(const term of ['Zorbel','Bexima','Crenala'])tx.objectStore('rules').put({
        key:term.toLocaleLowerCase('de'),term,kind:'PERSON',autoApply:false,updatedAt:Date.now()
      });
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
    });
    db.close();
  });
  // The legacy preference is explicitly present on migration; this test is
  // about compatibility with old rule records, not file:// localStorage.
  await page.addInitScript(()=>localStorage.setItem('anonymat-learning-consent-v1','on'));
  await page.reload();
  await page.locator('.cm-content').fill('Zorbel, Bexima und Crenala.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(3);
  await expect(page.getByRole('dialog',{name:'Vorschläge zur Pseudonymisierung'})).not.toBeVisible();
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.placeholder-token')).toHaveCount(3);
});

test('three unconfirmed pattern names offer on-demand batch review without interrupting editing',async({page})=>{
  await page.locator('.cm-content').fill('Peter, Ulrich und Sabine.');
  const dialog=page.getByRole('dialog',{name:'Vorschläge zur Pseudonymisierung'});
  await expect(page.getByRole('button',{name:'Vorschläge prüfen (3)'})).toBeVisible();
  await page.waitForTimeout(1200); // exceeds the removed automatic popup delay
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button',{name:'Vorschläge prüfen (3)'}).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('3 mögliche personenbezogene Begriffe');
  await dialog.getByRole('button',{name:'Alle übernehmen'}).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('dialog',{name:'Ersetzungen dauerhaft merken?'})).not.toBeVisible();
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.placeholder-token')).toHaveCount(3);
});

test('open suggestions remain visible in output and trigger a one-time copy warning',async({page})=>{
  await page.locator('.cm-content').fill('Peter und Ulrich.');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(2);
  await expect(page.getByRole('button',{name:'Vorschläge prüfen (2)'})).toBeVisible();
  await expect(page.locator('.cm-anonymat-review').first()).toHaveAttribute('title',/Vorschlag – noch nicht pseudonymisiert/);
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview-suggestion')).toHaveCount(2);
  await expect(page.locator('.proposal-review-banner')).toContainText('2 Vorschläge sind noch ungeprüft');
  await page.getByRole('button',{name:'Text kopieren'}).click();
  const warning=page.getByRole('dialog',{name:'Ungeprüfte Vorschläge im Text'});
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('Trotzdem kopieren');
  await warning.getByRole('button',{name:'Trotzdem kopieren'}).click();
  await expect(warning).not.toBeVisible();
  await page.getByRole('button',{name:'Text kopieren'}).click();
  await expect(warning).not.toBeVisible();
});

test('touching an orange mark opens a bottom sheet with both decisions',async({browser})=>{
  const context=await browser.newContext({locale:'de-DE',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  await page.addInitScript(() => localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
  await page.goto(html);
  await page.locator('.cm-content').fill('Peter.');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(1);
  await page.locator('.cm-anonymat-review').tap();
  const sheet=page.getByRole('dialog',{name:'Markierung bearbeiten'});
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Vorschlag übernehmen'})).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Vorschlag verwerfen'})).toBeVisible();
  const bounds=await sheet.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y+bounds!.height).toBeGreaterThan(820);
  await sheet.getByRole('button',{name:'Vorschlag verwerfen'}).tap();
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(0);
  await context.close();
});


test('an active hit can be stored without opting subsequent selections into memory', async ({ page }) => {
  const editor = page.locator('.cm-content');
  await editor.fill('Frau Anna Müller.');
  const mark = page.locator('.cm-anonymat-active');
  await expect(mark).toHaveText('Anna Müller');
  await mark.click();

  const menu = page.getByRole('dialog', { name: 'Markierung bearbeiten' });
  await expect(menu.getByRole('checkbox', { name: 'Dauerhaft merken' })).toHaveCount(0);
  const save = menu.getByRole('button', { name: 'Diesen Begriff dauerhaft speichern' });
  await expect(save).toHaveCount(1);
  await save.click();
  await expectStored(page, 'Anna Müller');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('anonymat-remember-selection-v1'))).not.toBe('yes');
});

test('a learned hit offers permanent deletion while its current-text exclusion remains separate',async({page})=>{
  await page.locator('.cm-content').fill('Bitte Zorbel');
  await markLastWord(page,'Zorbel');
  await expectStored(page,'Zorbel');

  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  const mark=page.locator('.cm-anonymat-active');
  await expect(mark).toHaveText('Zorbel');
  await mark.click();
  const popup=page.getByRole('dialog',{name:'Markierung bearbeiten'});
  await expect(popup.getByRole('button',{name:'Aus Gedächtnis löschen'})).toBeVisible();
  await popup.getByRole('button',{name:'Begriff im ganzen Text nicht ersetzen'}).click();
  await expect(mark).toHaveCount(0);

  await page.getByRole('button',{name:/Ersetzungen anzeigen/}).click();
  const row=page.locator('.finding-row').filter({hasText:'Zorbel'});
  const deleteRule=row.getByRole('button',{name:'Aus lokalem Gedächtnis löschen: Zorbel'});
  await expect(deleteRule).toBeVisible();
  await deleteRule.click();
  await expect(deleteRule).toHaveCount(0);

  await page.getByRole('button',{name:'Ersetzungen schließen'}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Zorbel löschen'})).toHaveCount(0);
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
  await page.reload();
  await page.locator('.cm-content').fill('Zorbel antwortet.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
});

test('permanent deletion directly from a green learned mark survives reload',async({page})=>{
  await page.locator('.cm-content').fill('Bitte Zorbel');
  await markLastWord(page,'Zorbel');
  await expectStored(page,'Zorbel');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Zorbel meldete sich.');
  const mark=page.locator('.cm-anonymat-active');
  await expect(mark).toHaveText('Zorbel');
  await mark.click();
  const popup=page.getByRole('dialog',{name:'Markierung bearbeiten'});
  await popup.getByRole('button',{name:'Aus Gedächtnis löschen'}).click();
  await expect(mark).toHaveCount(0);
  await page.reload();
  await page.locator('.cm-content').fill('Zorbel meldete sich.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
});

test('deleting a derived surname from its menu removes the original stored full-name rule',async({page})=>{
  await page.locator('.cm-content').fill('Bitte Ulrich Xytronix');
  await markLastWord(page,'Ulrich Xytronix');
  await expectStored(page,'Ulrich Xytronix');

  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Xytronix meldete sich.');
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Xytronix');
  await page.locator('.cm-anonymat-active').click();
  await page.getByRole('dialog',{name:'Markierung bearbeiten'})
    .getByRole('button',{name:'Aus Gedächtnis löschen'}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Ulrich Xytronix löschen'})).toHaveCount(0);
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.locator('.cm-content').fill('Xytronix meldete sich.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(0);
});


test('session-only marks stay local even after permanent memory is enabled',async({page})=>{
  const editor=page.locator('.cm-content');
  await editor.fill('Bitte Zorbel');
  await markLastWord(page,'Zorbel',true);
  await expectStored(page,'Zorbel');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await editor.fill('Bitte Bexima');
  await markLastWord(page,'Bexima',false);
  await expect(page.getByRole('dialog',{name:'Ersetzungen dauerhaft merken?'})).not.toBeVisible();
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Bexima');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await editor.fill('Zorbel und Bexima.');
  await expect(page.locator('.cm-anonymat-active')).toHaveText('Zorbel');
  await page.reload();
  await editor.fill('Bitte Crenala');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  for(let i=0;i<'Crenala'.length;i++)await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.locator('.selection-popover').getByRole('checkbox',{name:'Dauerhaft merken'})).not.toBeChecked();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Zorbel löschen'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Gelernten Begriff Bexima löschen'})).toHaveCount(0);
});


test('an orange mark offers current counts and accepts its category in one action',async({page})=>{
  const editor=page.locator('.cm-content');
  await editor.fill('Peter und Ulrich.');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(2);
  await editor.fill('Peter, Ulrich und Sabine.');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(3);
  await page.locator('.cm-anonymat-review').first().click();
  const menu=page.getByRole('dialog',{name:'Markierung bearbeiten'});
  await expect(menu.getByRole('button',{name:'Alle offenen Vorschläge übernehmen (3)'})).toBeVisible();
  await menu.getByRole('button',{name:'Alle Vorschläge dieser Kategorie übernehmen (3)'}).click();
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(3);
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(0);
});


test('bulk permanent learning saves every explicitly selected term without a second dialog',async({page})=>{
  await page.locator('.cm-content').fill('Peter, Ulrich und Sabine.');
  await expect(page.locator('.cm-anonymat-review')).toHaveCount(3);
  await page.getByRole('button',{name:'Vorschläge prüfen (3)'}).click();
  const dialog=page.getByRole('dialog',{name:'Vorschläge zur Pseudonymisierung'});
  await dialog.getByRole('checkbox',{name:'Dauerhaft merken'}).check();
  await dialog.getByRole('button',{name:'Alle übernehmen'}).click();
  await expect(dialog).not.toBeVisible();
  await expectStored(page,'Peter');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  for(const name of ['Peter','Ulrich','Sabine'])
    await expect(page.getByRole('button',{name:'Gelernten Begriff '+name+' löschen'})).toBeVisible();
});

test('a stale permanent-choice preference cannot enable disabled memory on startup',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('anonymat-learning-consent-v1','off');
    localStorage.setItem('anonymat-remember-selection-v1','yes');
  });
  await page.reload();
  await page.locator('.cm-content').fill('Bitte Zorbel');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  for(let i=0;i<6;i++)await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.locator('.selection-popover').getByRole('checkbox',{name:'Dauerhaft merken'})).not.toBeChecked();
  await page.locator('.selection-popover').getByRole('button',{name:'Name',exact:true}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(page.getByRole('checkbox',{name:/Manuelle Ersetzungen merken/})).not.toBeChecked();
});
