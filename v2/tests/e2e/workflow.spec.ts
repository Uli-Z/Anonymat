import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const html = pathToFileURL(resolve('dist/index.html')).href;
test.use({locale:'de-DE',reducedMotion:'reduce'});

for(const viewport of [{width:1280,height:800},{width:390,height:740}]){
  test('explicit stage navigation and isolated text scrolling at '+viewport.width,async({page})=>{
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
    await page.goto(html);
    const input=page.locator('.cm-content');
    const source='kontakt: test@example.org\n'+'befund ohne weitere auffälligkeiten.\n'.repeat(100);
    await input.fill(source);
    const next=page.getByRole('button',{name:'Pseudonymisierten Text prüfen'});
    await expect(next).toBeEnabled();
    await expect(next).toBeInViewport();
    const scroller=page.locator('.cm-scroller');
    await scroller.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await scroller.hover();
    await page.mouse.wheel(0,1600);
    await expect(next).toBeInViewport();
    await expect(page.locator('[data-step="2"]')).toHaveAttribute('inert','');
    expect(await page.evaluate(()=>window.scrollY)).toBe(0);
    await next.click();
    const preview=page.locator('.preview');
    await expect(page.getByRole('button',{name:'Text kopieren'})).toBeInViewport();
    await preview.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    expect(await preview.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    await preview.hover();
    await page.mouse.wheel(0,1600);
    await expect(page.getByRole('button',{name:'Text kopieren'})).toBeInViewport();
    await expect(page.locator('[data-step="3"]')).toHaveAttribute('inert','');
    expect(await page.evaluate(()=>window.scrollY)).toBe(0);
    await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
    const reply=page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'});
    await reply.fill('[EMAIL_001]\n'+'antwort.\n'.repeat(100));
    await expect(page.locator('.restore-preview')).toContainText('test@example.org');
    await expect(page.getByRole('button',{name:'Zum pseudonymisierten Text'})).toBeInViewport();
    await page.getByRole('button',{name:'Zum pseudonymisierten Text'}).click();
    await expect(page.getByRole('button',{name:'Text kopieren'})).toBeInViewport();
    await page.getByRole('button',{name:'Originaltext bearbeiten'}).click();
    await expect(next).toBeInViewport();
    // CodeMirror virtualizes long documents; the first line is not in the DOM
    // when the editor restores its previous scroll position at the bottom.
    await scroller.evaluate(el=>{el.scrollTop=0;});
    await expect(input).toContainText('test@example.org');
    await page.getByRole('button',{name:'Neuer Text',exact:true}).click();
    await page.getByRole('dialog',{name:'Neuen Text beginnen?'}).getByRole('button',{name:'Verwerfen und neu beginnen'}).click();
    await expect(next).toBeDisabled();
  });
}

for(const viewport of [{width:1280,height:800},{width:390,height:740}]){
  test('per-occurrence restoration review and clipboard at '+viewport.width,async({page})=>{
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{
      localStorage.setItem('anonymat-first-run-ack-v2','accepted');
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async(value:string)=>{
        document.body.dataset.clipboard=value;
      }}});
    });
    await page.goto(html);
    await page.locator('.cm-content').fill('Frau Müller; Kontakt test@example.org.');
    await page.getByRole('button',{name:'Pseudonymisierten Text prüfen'}).click();
    await page.getByRole('button',{name:'Text kopieren'}).click();
    await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
    const reply=page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'});
    const answer='[PERSON_001]; [PERSON_001]; [PERSON_999].'+'\nBefund.'.repeat(120);
    await reply.fill(answer);
    const result=page.getByRole('region',{name:'Wiederhergestellter Text'});
    await expect(result.getByRole('button',{name:'Wiederhergestellt: Müller'})).toHaveCount(2);
    await expect(result.getByRole('button',{name:'Zu prüfen: [PERSON_999]'})).toBeVisible();
    await expect(result.getByText('Nicht wiedergefunden:',{exact:false})).toHaveCount(0);
    await page.getByRole('button',{name:'Markierungen'}).click();
    const input=page.getByRole('region',{name:'Antwort der KI'});
    await input.getByRole('button',{name:'Wiederhergestellt: [PERSON_001]'}).nth(1).click();
    const dialog=page.getByRole('dialog',{name:'Wiederhergestellt'});
    await expect(dialog.getByText('[PERSON_001]',{exact:true})).toBeVisible();
    await dialog.getByLabel('Zuordnung auswählen').selectOption({label:'[EMAIL_001] → test@example.org'});
    await expect(dialog.getByLabel('Text an dieser Stelle')).toHaveValue('test@example.org');
    await dialog.getByLabel('Text an dieser Stelle').fill('Meier');
    await dialog.getByRole('button',{name:'Stelle übernehmen'}).click();
    await result.getByRole('button',{name:'Kopieren'}).click();
    await expect(page.locator('body')).toHaveAttribute('data-clipboard',answer.replace('[PERSON_001]; [PERSON_001]','Müller; Meier'));
    await page.getByRole('button',{name:'Markierungen'}).click();
    await reply.fill('Befund: '+answer);
    await expect(result.getByRole('button',{name:'Manuell bearbeitet: Meier'})).toBeVisible();
    await result.getByRole('button',{name:'Manuell bearbeitet: Meier'}).click();
    await page.getByRole('button',{name:'KI-Text beibehalten'}).click();
    await expect(result.getByRole('button',{name:'Manuell bearbeitet: [PERSON_001]'})).toBeVisible();
    await result.getByRole('button',{name:'Manuell bearbeitet: [PERSON_001]'}).click();
    await page.getByRole('button',{name:'Automatische Zuordnung'}).click();
    await expect(result.getByRole('button',{name:'Wiederhergestellt: Müller'})).toHaveCount(2);
  });
}

test('a pasted reply keeps its export mapping and session data does not survive a reload',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('anonymat-first-run-ack-v2','accepted');
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}});
  });
  await page.goto(html);
  const input=page.locator('.cm-content');
  const review=page.getByRole('button',{name:'Pseudonymisierten Text prüfen'});
  const copy=page.getByRole('button',{name:'Text kopieren'});
  const goToReply=page.getByRole('button',{name:'KI-Antwort einfügen'});
  const reply=page.getByRole('textbox',{name:'KI-Antwort mit Platzhaltern'});
  const output=page.getByRole('region',{name:'Wiederhergestellter Text'});

  await input.fill('erste@example.org');
  await review.click();
  await copy.click();
  await expect(copy.filter({hasText:'Kopiert!'})).toBeVisible();
  await goToReply.click();
  await reply.fill('[EMAIL_001]');
  await expect(output.getByRole('button',{name:'Wiederhergestellt: erste@example.org'})).toBeVisible();

  await page.getByRole('button',{name:'Originaltext bearbeiten'}).click();
  await input.fill('zweite@example.org');
  await review.click();
  await copy.click();
  await expect(copy.filter({hasText:'Kopiert!'})).toBeVisible();
  await goToReply.click();
  await expect(output.getByRole('button',{name:'Wiederhergestellt: erste@example.org'})).toBeVisible();
  await output.getByRole('button',{name:'Letzten Export verwenden'}).click();
  await expect(output.getByRole('button',{name:'Wiederhergestellt: zweite@example.org'})).toBeVisible();

  await output.getByRole('button',{name:'Wiederhergestellt: zweite@example.org'}).click();
  await page.getByLabel('Text an dieser Stelle').fill('lokale-korrektur');
  await page.getByRole('button',{name:'Stelle übernehmen'}).click();
  await page.reload();
  await expect(review).toBeDisabled();
  await expect(page.locator('.reply-editor')).toHaveValue('');
  await expect(page.getByText('lokale-korrektur',{exact:true})).toHaveCount(0);
});

test('unmarked derived dates can be reversed or kept for review',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('anonymat-first-run-ack-v2','accepted'));
  await page.goto(html);
  await page.locator('.cm-content').fill('10.12.2025 PDK-Anlage');
  await page.getByRole('button',{name:'Pseudonymisierten Text prüfen'}).click();
  const preview=page.locator('.preview');
  await expect(preview).toContainText('PDK-Anlage');
  const shifted=(await preview.innerText()).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/)!;
  const next=new Date(Date.UTC(+shifted[3],+shifted[2]-1,+shifted[1]+1)).toISOString().slice(0,10);
  await page.getByRole('button',{name:'KI-Antwort einfügen'}).click();
  await page.locator('.reply-editor').fill(next);
  const output=page.locator('.restore-preview');
  await expect(output.locator('[data-status="derived"]')).toHaveText('2025-12-11');
  await page.getByRole('checkbox',{name:/Neue Daten auch ohne/}).uncheck();
  await expect(output.locator('[data-status="review"]')).toHaveText(next);
  await page.locator('.reply-editor').fill('['+next+']');
  await expect(output.locator('[data-status="derived"]')).toHaveText('2025-12-11');
});
