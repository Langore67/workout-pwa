import { expect, test, type Page } from "@playwright/test";

const run = `IF-MC-${Date.now().toString(36)}`;
function dateString(date: Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`; }
function shiftDate(value: string, days: number) { const date = new Date(`${value}T12:00:00`); date.setDate(date.getDate()+days); return dateString(date); }
function syntheticPlan(args: { sourceId: string; name: string; start: string; exerciseId: string; trackId: string; templateId: string; revision?: number }) {
  const weeks = Array.from({ length: 8 }, (_, index) => ({ number: index+1, startDate: shiftDate(args.start,index*7), endDate: shiftDate(args.start,index*7+6), ...(index===7?{type:"recovery" as const}: {}) }));
  return { format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId: args.sourceId, name: args.name, objective: "Synthetic eight-week test plan", startDate: weeks[0].startDate, endDate: weeks[7].endDate, programmingNotes: ["Acceptance fixture only"], revision: { sourceRevisionId: `${args.sourceId}-revision-${args.revision ?? 1}`, number: args.revision ?? 1 } },
    weeks,
    workoutDefinitions: [{ id: `${args.sourceId}-upper`, name: "Synthetic Upper", templateId: args.templateId, selectionMode: "all", exerciseOccurrences: [
      { id: `${args.sourceId}-press-a`, exerciseId: args.exerciseId, trackId: args.trackId, orderIndex: 0, prescription: { warmupSets: 0, workingSets: 1, repMin: 6, repMax: 8, rirMin: 2 } },
      { id: `${args.sourceId}-press-b`, exerciseId: args.exerciseId, trackId: args.trackId, orderIndex: 1, selection: "optional", prescription: { warmupSets: 1, workingSets: 2, repMin: 8, repMax: 10, rirMin: 1 } },
    ] }],
    scheduledOccurrences: weeks.map((week,index) => ({ id: `${args.sourceId}-occ-${week.number}`, workoutDefinitionId: `${args.sourceId}-upper`, weekNumber: week.number, date: week.startDate, orderIndex: 0,
      prescriptionOverrides: { [`${args.sourceId}-press-b`]: { workingSets: 2 + index % 3, repMin: 8 + index % 2, repMax: 10 + index % 2 } } })),
  };
}

async function readTemplateBinding(page: Page, name: string) {
  return page.evaluate(async (templateName: string) => {
    const request = indexedDB.open("workout_mvp_db");
    const database = await new Promise<IDBDatabase>((resolve,reject) => { request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error); });
    const read = (table: string) => new Promise<any[]>((resolve,reject)=>{ const tx=database.transaction(table,"readonly"), query=tx.objectStore(table).getAll(); query.onsuccess=()=>resolve(query.result); query.onerror=()=>reject(query.error); });
    const [templates,items,tracks,exercises] = await Promise.all([read("templates"),read("templateItems"),read("tracks"),read("exercises")]);
    const template=templates.find(row=>row.name===templateName), item=items.find(row=>row.templateId===template?.id), track=tracks.find(row=>row.id===item?.trackId);
    database.close(); return { templateId: template?.id, exerciseId: track?.exerciseId, trackId: track?.id };
  },name);
}

async function readRows(page: Page, stores: string[]) {
  return page.evaluate(async (names: string[]) => {
    const request = indexedDB.open("workout_mvp_db");
    const database = await new Promise<IDBDatabase>((resolve,reject) => { request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error); });
    const rows = await Promise.all(names.map(name => new Promise<any[]>((resolve,reject) => {
      const tx=database.transaction(name,"readonly"), query=tx.objectStore(name).getAll();
      query.onsuccess=()=>resolve(query.result); query.onerror=()=>reject(query.error);
    })));
    database.close(); return Object.fromEntries(names.map((name,index)=>[name,rows[index]]));
  }, stores);
}

async function makeTemplate(page: Page, name: string, exerciseSearch: string) {
  await page.getByRole("link",{name:"Templates",exact:true}).click();
  page.once("dialog",dialog=>dialog.accept(name));
  await page.getByRole("button",{name:"New Template",exact:true}).click();
  const editor=page.getByRole("dialog");
  await expect(editor.getByText(`Edit: ${name}`)).toBeVisible();
  await editor.getByPlaceholder(/Search exercises/i).fill(exerciseSearch);
  await editor.getByRole("button",{name:"Add",exact:true}).first().click();
  await editor.getByRole("button",{name:"Add another occurrence"}).click();
  await editor.getByRole("button",{name:"Done",exact:true}).click();
  await expect(page.getByText(name,{exact:true})).toBeVisible();
}

async function importPlan(page: Page, document: unknown) {
  await page.goto("/import-activity");
  await page.getByLabel("Completed activity").fill(JSON.stringify(document));
  await expect(page.getByRole("heading",{name:(document as any).mesocycle.name})).toBeVisible();
  await expect(page.getByText("Read-only preview",{exact:true})).toBeVisible();
  const confirmation=page.getByLabel("I confirm the reviewed plan, calendar, exercise bindings and prescriptions.");
  await confirmation.check();
  await page.getByRole("button",{name:"Import draft mesocycle",exact:true}).click();
  await expect(page).toHaveURL(/\/mesocycles$/);
  await expect(page.getByRole("button",{name:new RegExp((document as any).mesocycle.name)})).toBeVisible();
}

async function expectHandoffContains(page: Page, text: string) {
  const preview = page.getByLabel("Gym Coach Handoff preview");
  if (!(await preview.count())) await page.getByRole("button",{name:"Advanced / Preview"}).click();
  await expect(page.getByLabel("Gym Coach Handoff preview")).toHaveValue(new RegExp(text));
}
async function handoffPayload(page: Page) {
  const preview = page.getByLabel("Gym Coach Handoff preview");
  if (!(await preview.count())) await page.getByRole("button",{name:"Advanced / Preview"}).click();
  return preview.inputValue();
}
function section(value: string, title: string) {
  const index = value.indexOf(title);
  if (index < 0) return "";
  const next = value.indexOf("\n\n", index);
  return value.slice(index, next < 0 ? undefined : next).trimEnd();
}

test("isolated Preview starts empty with no planned training or storage writes",async({page})=>{
  await page.goto("/");
  await expect(page.getByTestId("gym-coach-handoff")).toBeVisible();
  const emptyHandoff=await handoffPayload(page);
  expect(emptyHandoff).not.toContain("Mesocycle Planning Context");
  const before=await page.evaluate(async()=>{const request=indexedDB.open("workout_mvp_db");const database=await new Promise<IDBDatabase>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});const counts=await Promise.all(["sessions","sets","trackPrs","mesocycles"].map(name=>new Promise<number>((resolve,reject)=>{const tx=database.transaction(name,"readonly"),r=tx.objectStore(name).count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})));database.close();return counts});
  await page.goto("/import-activity");
  const example={format:"ironforge.mesocycle",version:1,mesocycle:{sourceId:"bad",name:"",startDate:"bad",endDate:"bad",revision:{}},weeks:[],workoutDefinitions:[],scheduledOccurrences:[]};
  await page.getByLabel("Completed activity").fill(JSON.stringify(example));
  await expect(page.getByRole("alert").filter({hasText:"Cannot import"}).first()).toBeVisible();
  const after=await page.evaluate(async()=>{const request=indexedDB.open("workout_mvp_db");const database=await new Promise<IDBDatabase>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});const counts=await Promise.all(["sessions","sets","trackPrs","mesocycles"].map(name=>new Promise<number>((resolve,reject)=>{const tx=database.transaction(name,"readonly"),r=tx.objectStore(name).count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})));database.close();return counts});
  expect(after).toEqual(before);
});

test("UI import, two consecutive cycles, explicit activation, frozen occurrence and Coach Export context",async({page})=>{
  test.setTimeout(90_000);
  await page.addInitScript(() => Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async(text:string)=>{(window as any).__copied=text;}}}));
  const start=dateString(new Date()), name=`${run} Template`, sourceId=`${run}-cycle-a`;
  await page.goto("/"); await makeTemplate(page,name,"Bench Press");
  const binding=await readTemplateBinding(page,name); expect(binding.exerciseId).toBeTruthy(); expect(binding.trackId).toBeTruthy();
  const first=syntheticPlan({sourceId,name:`${run} Cycle A`,start,exerciseId:binding.exerciseId,trackId:binding.trackId,templateId:binding.templateId});
  const second=syntheticPlan({sourceId:`${run}-cycle-b`,name:`${run} Cycle B`,start:shiftDate(start,56),exerciseId:binding.exerciseId,trackId:binding.trackId,templateId:binding.templateId});
  const beforeRows=await readRows(page,["sessions","sets","trackPrs","mesocycles"]);
  const countsBefore=[beforeRows.sessions.length,beforeRows.sets.length,beforeRows.trackPrs.length,beforeRows.mesocycles.length];
  await page.goto("/import-activity"); await page.getByLabel("Completed activity").fill(JSON.stringify(first));
  await expect(page.getByRole("heading",{name:first.mesocycle.name})).toBeVisible();
  await expect(page.getByText(/Week 8 · Recovery/)).toBeVisible();
  const previewRows=await readRows(page,["sessions","sets","trackPrs","mesocycles"]);
  const countsAfterPreview=[previewRows.sessions.length,previewRows.sets.length,previewRows.trackPrs.length,previewRows.mesocycles.length];
  expect(countsAfterPreview).toEqual(countsBefore);
  await page.getByLabel("I confirm the reviewed plan, calendar, exercise bindings and prescriptions.").check();
  await page.getByRole("button",{name:"Import draft mesocycle",exact:true}).click();
  await expect(page).toHaveURL(/\/mesocycles$/);
  await page.getByRole("button",{name:/Cycle A/}).click();
  await page.getByRole("button",{name:"Activate schedule"}).click();
  await expect(page.getByText("Mesocycle activated.")).toBeVisible();
  await importPlan(page,second);
  await page.getByRole("button",{name:/Cycle B/}).click();
  await page.getByRole("button",{name:"Activate schedule"}).click();
  await expect(page.getByText("Mesocycle activated.")).toBeVisible();
  await page.evaluate(async () => {
    const today = new Date(), todayDay = today.getDay() || 7;
    const entries = Array.from({ length: 7 }, (_, index) => index + 1 === todayDay
      ? { dayOfWeek: index + 1, dayType: "training", sessionName: "Legacy conflicting workout", focus: "Must not replace M1" }
      : { dayOfWeek: index + 1, dayType: "recovery" });
    await (window as any).__db.app_meta.put({ key: "training.schedule.v1", valueJson: JSON.stringify({ id: "synthetic-weekly", active: true, entries, createdAt: 1, updatedAt: 1 }), updatedAt: 1 });
  });
  await page.goto("/");
  await expect(page.getByTestId("today-scheduled-workout")).toBeVisible();
  await expect(page.getByTestId("today-scheduled-workout")).toContainText("Cycle A");
  await expect(page.getByText("Synthetic Upper",{exact:true})).toBeVisible();
  await expectHandoffContains(page,"Mesocycle Planning Context");
  await expectHandoffContains(page,"TODAY OCCURRENCE \\(scheduled\\)");
  await expect(page.getByTestId("today-scheduled-workout")).not.toContainText("Legacy conflicting workout");
  const previewText=await handoffPayload(page);
  expect(previewText).toContain("Authoritative source: mesocycle");
  expect(previewText).not.toContain("Legacy conflicting workout");
  await page.getByRole("button",{name:"Copy Gym Coach Handoff"}).click();
  await expect.poll(()=>page.evaluate(()=>((window as any).__copied as string)??"")).toContain("Mesocycle Planning Context");
  expect(await page.evaluate(()=>((window as any).__copied as string)??"")).toBe(previewText);
  await page.getByRole("button",{name:"Copy Coaching Instructions"}).click();
  const protocolText=await page.evaluate(()=>((window as any).__copied as string)??"");
  expect(protocolText).not.toContain("Mesocycle Planning Context");
  await page.goto("/progress");
  await page.getByRole("button",{name:"Copy Coach Export",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>((window as any).__copied as string)??"")).toContain("Mesocycle Planning Context");
  const progressExport=await page.evaluate(()=>((window as any).__copied as string)??"");
  expect(progressExport).toContain("Authoritative schedule for");
  expect(progressExport).toContain("Authoritative schedule for");
  expect(progressExport).toContain(": mesocycle; state scheduled.");
  expect(section(progressExport,"Mesocycle Planning Context")).toBe(section(previewText,"Mesocycle Planning Context"));
  await page.goto("/");
  await page.getByRole("button",{name:"Review and start",exact:true}).click();
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("button",{name:"Start this planned workout",exact:true}).click();
  await expect(page).toHaveURL(/\/gym\//);
  const sessionId=new URL(page.url()).pathname.split("/").pop()!;
  const executionRows=await readRows(page,["sessions","sessionItems","sets"]);
  const execution={session:executionRows.sessions.find((row:any)=>row.id===sessionId),items:executionRows.sessionItems.filter((row:any)=>row.sessionId===sessionId).sort((a:any,b:any)=>a.orderIndex-b.orderIndex),sets:executionRows.sets.filter((row:any)=>row.sessionId===sessionId)};
  expect(execution.session.plannedOccurrenceId).toBeTruthy();
  expect(execution.session.mesocycleRevisionId).toBeTruthy();
  expect(execution.items.map((item:any)=>item.plannedExerciseOccurrenceId)).toEqual([`${sourceId}-press-a`,`${sourceId}-press-b`]);
  expect(execution.items.map((item:any)=>item.prescriptionSnapshot.prescription.workingSets.value)).toEqual([1,2]);
  expect(execution.items.every((item:any)=>item.prescriptionSnapshot.source==="mesocycle"&&item.prescriptionSnapshot.mesocycleRevisionId===execution.session.mesocycleRevisionId)).toBeTruthy();
  expect(execution.sets.every((row:any)=>!row.completedAt)).toBeTruthy();
  await page.reload(); await expect(page.getByText("Gym Mode")).toBeVisible();
  const resumedRows=await readRows(page,["sessionItems"]);
  const resume=resumedRows.sessionItems.filter((item:any)=>item.sessionId===sessionId).sort((a:any,b:any)=>a.orderIndex-b.orderIndex).map((item:any)=>item.prescriptionSnapshot.prescription.workingSets.value);
  expect(resume).toEqual([1,2]);
  await page.goto("/"); await expectHandoffContains(page,"Mesocycle Planning Context");
  await expectHandoffContains(page,"TODAY OCCURRENCE \\(started\\)");
  const finalRows=await readRows(page,["sessions","mesocycleOccurrences","sets","trackPrs"]);
  const final={session:finalRows.sessions.find((row:any)=>row.id===sessionId),occ:finalRows.mesocycleOccurrences.find((row:any)=>row.sessionId===sessionId),sets:finalRows.sets.filter((row:any)=>row.sessionId===sessionId),prs:finalRows.trackPrs};
  expect(final.session.endedAt).toBeUndefined(); expect(final.occ.status).toBe("started"); expect(final.sets.every((row:any)=>!row.completedAt)).toBeTruthy(); expect(final.prs).toHaveLength(0);
});
