import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
test('actual production bundle keeps V1 handoff despite URL/storage activation attempts',async({page},info)=>{
 test.skip(!process.env.IRONFORGE_E22_PRODUCTION_URL,'Requires an explicit local production preview.');
 await page.addInitScript(()=>{
  localStorage.setItem('VITE_E2E','1');localStorage.setItem('techniqueEnabled','true');
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{(window as any).__copied=text;}}});
 });
 await page.goto(`${process.env.IRONFORGE_E22_PRODUCTION_URL}/?VITE_E2E=1&technique=1&formatVersion=2`);
 await page.waitForFunction(async()=>{const dbs=await indexedDB.databases();return dbs.some(db=>db.name==='workout_mvp_db');});
 await page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open('workout_mvp_db');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction(['bodyMetrics','app_meta'],'readwrite');
   tx.objectStore('bodyMetrics').put({id:'prod-e22-body',date:Date.now(),weight:190,weightLb:190,waistIn:34,bodyFatPct:18});
   tx.objectStore('app_meta').put({key:'techniqueEnabled',valueJson:'true',updatedAt:Date.now()});
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
  });db.close();
 });
 await page.reload();const card=page.getByTestId('gym-coach-handoff');
 await card.getByRole('button',{name:'Copy Gym Coach Handoff'}).click();await expect(card.getByRole('status')).toContainText('Gym Coach Handoff copied');
 const text=await page.evaluate(()=>(window as any).__copied);
 expect(text).toContain('Format Version: 1');expect(text).not.toContain('IF WORKOUT VERSION 2');expect(text).not.toContain('Structured completed observations');
 await card.getByRole('button',{name:'Copy Gym Coach Handoff'}).scrollIntoViewIfNeeded();
 const dir=reviewOutputDirectory('IRONFORGE_I7E22_DIRECTORY', 'ironforge-production-v1');await page.screenshot({path:`${dir}/production-v1-${info.project.name}.png`});
 fs.writeFileSync(`${dir}/production-bundle-${info.project.name}.json`,JSON.stringify({realProductionBundle:true,v1:true,structuredHidden:true,urlAndStorageBypassRejected:true,characters:text.length}));
});
