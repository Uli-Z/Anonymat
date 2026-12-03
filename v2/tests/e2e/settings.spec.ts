import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const html = pathToFileURL(resolve('dist/index.html')).href;

test.use({ locale: 'de-DE' });

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
  await page.goto(html);
});

test('dates use placeholders by default and optional shifting has expandable help', async ({page}) => {
  await expect(page.locator('#date-offset')).toHaveCount(0);
  await expect(page.locator('#source-date-order')).toBeHidden();
  await page.getByRole('button', {name:'Einstellungen öffnen'}).click();
  const settings = page.locator('dialog.settings-dialog');
  await expect(settings).toBeVisible();
  const shift = settings.getByRole('checkbox', {name:/Kalenderdaten verschieben/});
  await expect(shift).not.toBeChecked();
  await expect(settings.locator('#date-shift-mode')).toHaveCount(0);
  const help = settings.getByText('Wie funktioniert die Datumsverschiebung?', {exact:true});
  const example = settings.getByText(/aus dem 1. März der 15. März/);
  await expect(example).not.toBeVisible();
  await help.click();
  await expect(example).toBeVisible();

  await shift.check();
  await expect(settings.locator('#date-shift-mode')).toHaveValue('random');
  await expect(settings.locator('#partial-reference-year')).toHaveCount(0);
  await expect(settings.locator('#date-offset')).toHaveCount(0);
  await settings.getByRole('button', {name:'Neuen Zufallswert wählen'}).click();
  await settings.locator('#date-shift-mode').selectOption('manual');
  await expect(settings.locator('#date-offset')).toBeVisible();
  await settings.locator('#date-offset').fill('42');
  await expect(settings.locator('#date-offset')).toHaveValue('42');
  await settings.locator('#date-shift-mode').selectOption('random');
  await expect(settings.locator('#date-offset')).toHaveCount(0);
  await settings.getByRole('button', {name:'Schließen', exact:true}).click();
  await expect(settings).not.toBeVisible();
});

test('new text resets the date mode to placeholders', async ({page}) => {
  await page.getByRole('button', {name:'Einstellungen öffnen'}).click();
  const settings = page.locator('dialog.settings-dialog');
  await settings.getByRole('checkbox', {name:/Kalenderdaten verschieben/}).check();
  await settings.getByRole('button', {name:'Schließen', exact:true}).click();
  await page.locator('.cm-content').fill('Bitte prüfen');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.getByRole('button', {name:'Einstellungen öffnen'}).click();
  await expect(settings.getByRole('checkbox', {name:/Kalenderdaten verschieben/})).not.toBeChecked();
  await expect(settings.locator('#date-shift-mode')).toHaveCount(0);
  await settings.getByRole('button', {name:'Schließen', exact:true}).click();
  await page.locator('.cm-content').fill('Am 10.12.2024 war der Termin.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('[DATE_001]');
  await expect(page.locator('.shifted-date-mark')).toHaveCount(0);
});

test('yearless day/month shifts automatically and restores without a reference-year field',async({page})=>{
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const settings=page.locator('dialog.settings-dialog');
  await expect(settings.locator('#partial-reference-year')).toHaveCount(0);
  await settings.getByRole('checkbox',{name:/Kalenderdaten verschieben/}).check();
  await settings.locator('#date-shift-mode').selectOption('manual');
  await settings.locator('#date-offset').fill('30');
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();

  await page.locator('.cm-content').fill('Der Termin ist am 11. November.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('11. Dezember');
  await expect(page.locator('.preview')).not.toContainText('[DATE');
  await page.getByRole('button',{name:'Text kopieren'}).click();
  await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
  await page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'}).fill('Le rendez-vous est le 11 décembre.');
  await expect(page.locator('.restore-preview')).toContainText('11 novembre');
});

test('source editor stays the same height while findings change',async({page})=>{
  const editor=page.locator('.marked-editor');
  const input=page.locator('.cm-content');
  const height=await editor.evaluate(el=>el.getBoundingClientRect().height);
  await input.fill('Frau Anna Müller, anna@example.org');
  await expect(page.getByRole('button',{name:/Pseudonymisierten Text prüfen/})).toBeEnabled();
  const heightAfter=await editor.evaluate(el=>el.getBoundingClientRect().height);
  expect(Math.abs(heightAfter-height)).toBeLessThan(2);
  await expect(page.locator('dialog.findings-dialog')).not.toBeVisible();
  await expect(page.locator('.preview .placeholder-token')).toHaveCount(0);
  await page.getByRole('button',{name:/Ersetzungen anzeigen/}).click();
  await expect(page.getByRole('dialog',{name:'Erkannte Angaben'})).toBeVisible();
  await expect(page.locator('.findings-list .finding-row')).toHaveCount(2);
  await page.getByRole('button',{name:'Ersetzungen schließen'}).click();
  await expect(page.locator('dialog.findings-dialog')).not.toBeVisible();
});

test('number detection toggle persists and affects the next text',async({page})=>{
  const settings=page.locator('dialog.settings-dialog');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const numbers=settings.getByRole('checkbox',{name:'Zahlen',exact:true});
  await expect(numbers).not.toBeChecked();
  await expect(settings.getByRole('checkbox',{name:'IBAN'})).toBeVisible();
  await expect(settings.locator('.detection-category-option')).toHaveCount(18);
  await expect(settings.locator('details').filter({hasText:'Weitere Kategorien einzeln einstellen'})).toHaveCount(0);
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Die Länge beträgt 128 cm.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('128 cm');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(numbers).not.toBeChecked();
  await numbers.check();
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Die Länge beträgt 128 cm.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('[NUMBER_001] cm');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(numbers).toBeChecked();
});

test('European default and persistent English-only US date preference',async({page})=>{
  const settings=page.locator('dialog.settings-dialog');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const order=settings.locator('#source-date-order');
  await expect(order).toHaveValue('locale');
  await order.selectOption('locale-us');
  await settings.getByRole('checkbox',{name:/Kalenderdaten verschieben/}).check();
  await settings.locator('#date-shift-mode').selectOption('manual');
  await settings.locator('#date-offset').fill('30');
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Die Verlegung erfolgte am 10.12.2024.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('09.01.2025');
  await page.getByRole('button',{name:'Text kopieren'}).click();
  await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
  await page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'}).fill('Le patient a été transféré le 09/01/2025, puis le [12/02/2025]. Date historique: 14/07/1789.');
  await expect(page.locator('.restore-preview')).toContainText('10/12/2024');
  await expect(page.locator('.restore-preview')).toContainText('13/01/2025');
  await expect(page.locator('.restore-preview .restore-review-mark')).toContainText('14/07/1789');
  await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
  await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(order).toHaveValue('locale-us');
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(order).toHaveValue('locale-us');
});

test('AI instructions are off by default, configurable only in settings and persistent',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{localStorage.setItem('test-ai-copy',value);}}});
  });
  await page.reload();
  const settings=page.locator('dialog.settings-dialog');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const toggle=settings.getByRole('checkbox',{name:/KI-Hinweise beim Kopieren hinzufügen/});
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled(); // waits for the committed IndexedDB write
  await page.evaluate(()=>localStorage.removeItem('anonymat-ai-instructions-v1'));
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(toggle).toBeEnabled(); // waits for the durable preference load
  await expect(toggle).toBeChecked();
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Kontakt test@example.org');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.result-notices').getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button',{name:'Text kopieren'}).click();
  const copied=await page.evaluate(()=>localStorage.getItem('test-ai-copy'));
  expect(copied).toContain('Opaque identifiers');
  expect(copied).not.toContain('Calendar dates and month expressions in square brackets');
  expect(copied).toContain('Kontakt [EMAIL_001]');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await toggle.uncheck();
  await expect(toggle).toBeEnabled();
  await page.evaluate(()=>localStorage.setItem('anonymat-ai-instructions-v1','yes'));
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked(); // durable off wins over stale legacy preference
});
test('standalone months and full dates are marked and restored from bracketed French output',async({page})=>{
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const settings=page.locator('dialog.settings-dialog');
  await settings.getByRole('checkbox',{name:/Kalenderdaten verschieben/}).check();
  await settings.locator('#date-shift-mode').selectOption('manual');
  await settings.locator('#date-offset').fill('42');
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('August wurde er verlegt. Am 10.12.2024 wurde er entlassen.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.locator('.preview')).toContainText('[September] wurde er verlegt.');
  await expect(page.locator('.preview')).toContainText('[21.01.2025]');
  await page.getByRole('button',{name:'Text kopieren'}).click();
  await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
  await page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'}).fill('En [septembre], puis le [21/01/2025].');
  await expect(page.locator('.restore-preview')).toContainText('En août, puis le 10/12/2024.');
});

test('AI clipboard prefix contains examples only for actual shifted dates',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{localStorage.setItem('test-ai-copy',value);}}});
  });
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const settings=page.locator('dialog.settings-dialog');
  await settings.getByRole('checkbox',{name:/KI-Hinweise beim Kopieren hinzufügen/}).check();
  await settings.getByRole('checkbox',{name:/Kalenderdaten verschieben/}).check();
  await settings.locator('#date-shift-mode').selectOption('manual');
  await settings.locator('#date-offset').fill('42');
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Anfang August; 10.12.2024');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await page.getByRole('button',{name:'Text kopieren'}).click();
  const copied=await page.evaluate(()=>localStorage.getItem('test-ai-copy'));
  expect(copied).toContain('[18 octobre 2025]');
  expect(copied).toContain('[18 октября 2025]');
  expect(copied).toContain('[mi-septembre]');
  expect(copied).not.toContain('Opaque identifiers');
  expect(copied).not.toContain('Equivalent fictional yearless examples');
  expect(copied).not.toContain('10.12.2024');
  expect(copied).toContain('[Mitte September]; [21.01.2025]');
});


test('number context controls change the integer limit and disable only automatic numbers',async({page})=>{
  const settings=page.locator('dialog.settings-dialog');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await settings.getByRole('checkbox',{name:'Zahlen',exact:true}).check();
  await settings.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.locator('.cm-content').fill('Betrag 25 Euro; 74 Euro; anna@example.org.');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(3);
  await page.locator('.cm-anonymat-active').filter({hasText:'25'}).click();
  const menu=page.getByRole('dialog',{name:'Markierung bearbeiten'});
  const limit=menu.getByRole('spinbutton',{name:'Ganze Zahlen bis einschließlich (Betrag) beibehalten'});
  await limit.fill('25');
  await limit.press('Tab');
  await expect(page.locator('.cm-anonymat-active')).toHaveCount(2);
  await page.locator('.cm-anonymat-active').filter({hasText:'74'}).click();
  await menu.getByRole('button',{name:'Automatische Zahlenerkennung ausschalten'}).click();
  await expect(page.locator('.cm-anonymat-active')).toHaveText('anna@example.org');
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await expect(settings.getByRole('checkbox',{name:'Zahlen',exact:true})).not.toBeChecked();
  await expect(settings.getByRole('spinbutton',{name:'Ganze Zahlen bis einschließlich (Betrag) beibehalten'})).toHaveValue('25');
});


test('AI hint works for the current page even if saving that preference is blocked',async({page})=>{
  await page.addInitScript(()=>{
    const open=IDBFactory.prototype.open;
    IDBFactory.prototype.open=function(name,version){
      if(name==='anonymat-preferences')throw new Error('test blocked preference database');
      return open.call(this,name,version);
    };
    const setItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='anonymat-ai-instructions-v1')throw new Error('test blocked preference');
      return setItem.call(this,key,value);
    };
  });
  await page.reload();
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  const settings=page.locator('dialog.settings-dialog');
  const toggle=settings.getByRole('checkbox',{name:/KI-Hinweise beim Kopieren hinzufügen/});
  await toggle.check();
  await expect(toggle).toBeChecked();
  await expect(settings).toContainText('Diese Einstellung konnte nicht zuverlässig dauerhaft gespeichert werden.');
  await expect(settings.getByText('KI-Anweisung anzeigen')).toBeVisible();
});
