import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const html=pathToFileURL(resolve('dist/index.html')).href;

test.use({ locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('anonymat-first-run-ack-v2', 'accepted'));
});

test('analysis can be aborted and restarted without releasing stale output',async({page})=>{
  test.setTimeout(45000);
  await page.goto(html);
  const text=('Frau Anna Müller wohnt in Bremen, Mohnblumenweg 12. '+
    'Die Waren wurden geliefert, Hb 8,1 g/dl.\n').repeat(120);
  await page.locator('.cm-content').fill(text);
  // Cancel during the 500 ms debounce before a scan starts: deterministic
  // across slow and fast CI browsers, without a huge CodeMirror paste.
  await page.getByRole('button',{name:'Abbrechen'}).click({timeout:10000});
  await expect(page.getByText(/Analyse abgebrochen/)).toBeVisible();
  await expect(page.locator('.output-copy-button')).toBeDisabled();
  await page.getByRole('button',{name:'Erneut analysieren'}).click();
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click({timeout:25000});
  await expect(page.getByRole('button',{name:'Text kopieren'})).toBeEnabled();
  await expect(page.locator('.placeholder-token').first()).toBeVisible();
  // Technical scan details now live behind Settings, not above the editor.
  await page.getByRole('button',{name:'Einstellungen öffnen'}).click();
  await page.getByText('Lexika und Quellen').click();
  await expect(page.getByText(/Letzter vollständiger Scan/)).toBeVisible();
});

test('quick edits never expose an earlier pseudonymization preview',async({page})=>{
  await page.goto(html);
  const input=page.locator('.cm-content');
  await input.fill('Frau Anna Müller wohnt in Bremen.');
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.getByRole('button',{name:'Text kopieren'})).toBeEnabled();
  await page.getByRole('button',{name:'Originaltext bearbeiten'}).click();
  await input.fill('Frau Carla Becker wohnt in Berlin.');
  await expect(page.locator('.output-copy-button')).toBeDisabled();
  await page.getByRole('button',{name:/Pseudonymisierten Text prüfen/}).click();
  await expect(page.getByRole('button',{name:'Text kopieren'})).toBeEnabled();
  await expect(page.locator('.preview')).not.toContainText('Müller');
  await expect(page.locator('.preview')).not.toContainText('Bremen');
});


for(const viewport of [{width:390,height:740},{width:1280,height:800}]){
  test('typing debounce and in-button progress keep the editor stationary at '+viewport.width,async({page})=>{
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{
      const original=Worker.prototype.postMessage;
      const state={count:0,postedAt:0,release:()=>{}};
      Object.defineProperty(window,'__scanTest',{value:state});
      Worker.prototype.postMessage=function(message:unknown,...args:unknown[]){
        if((message as {type?:string})?.type==='analyze'){
          state.count++;
          state.postedAt=performance.now();
          // Hold the real request until the test has inspected progress geometry.
          state.release=()=>{Reflect.apply(original,this,[message,...args]);};
          return;
        }
        Reflect.apply(original,this,[message,...args]);
      };
    });
    await page.goto(html);
    const input=page.locator('.cm-content');
    const editor=page.locator('.marked-editor');
    const next=page.getByRole('button',{name:'Pseudonymisierten Text prüfen'});
    const initial=await editor.boundingBox();
    const buttonInitial=await next.boundingBox();
    await expect(page.getByRole('heading',{name:'Anonymat',exact:true})).toBeVisible();
    await expect(page.locator('.brand-subtitle,.page-heading')).toHaveCount(0);
    await input.fill('Frau A');
    await page.waitForTimeout(100);
    await page.keyboard.insertText('nna');
    await page.waitForTimeout(100);
    await page.keyboard.insertText(' Müller');
    const lastEdit=await page.evaluate(()=>performance.now());
    await expect(next).toBeDisabled();
    await expect(page.locator('.analysis-next-fill')).toHaveCount(0);
    await expect(page.locator('.analysis-banner')).toHaveCount(0);
    expect(await page.evaluate(()=>(window as unknown as {__scanTest:{count:number}}).__scanTest.count)).toBe(0);
    await expect.poll(()=>page.evaluate(()=>(window as unknown as {__scanTest:{count:number}}).__scanTest.count)).toBe(1);
    const posted=await page.evaluate(()=>(window as unknown as {__scanTest:{postedAt:number}}).__scanTest.postedAt);
    expect(posted-lastEdit).toBeGreaterThanOrEqual(430);
    await expect(page.locator('.analysis-next-fill')).toBeVisible();
    await expect(page.locator('.analysis-banner')).toHaveCount(0);
    const during=await editor.boundingBox(),buttonDuring=await next.boundingBox();
    expect(during).toEqual(initial);
    expect(buttonDuring).toEqual(buttonInitial);
    await page.evaluate(()=>(window as unknown as {__scanTest:{release:()=>void}}).__scanTest.release());
    await expect(next).toBeEnabled({timeout:25000});
    await expect(page.locator('.analysis-next-fill')).toHaveCount(0);
    expect(await editor.boundingBox()).toEqual(initial);
    expect(await next.boundingBox()).toEqual(buttonInitial);
  });
}
