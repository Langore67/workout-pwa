/** Independent documented-table reader. No production formatter/projection imports. */
export function decodeStructuredTrainingEvidence(text:string){
  const lines=text.replace(/\r\n/g,'\n').split('\n');
  let headerIndex=-1;
  for(let i=1;i<lines.length;i++)if(lines[i-1]==='Structured completed observations'&&lines[i].startsWith('Structured evidence: '))headerIndex=i;
  const header=lines[headerIndex];
  if(!header)return undefined;
  const version=/Structured evidence: ([^;]+); scope=([^;]+); generatedAt=(\d+)/.exec(header);
  if(!version)throw Error('Malformed structured evidence header');
  const tableIndex=lines.findIndex((line,i)=>i>headerIndex&&line.startsWith('|Set ID|Session ref|'));
  if(tableIndex<0)throw Error('Missing structured table');
  const definitions:Record<string,any>={};
  // Human observations may contain literal reference-like prose. Definitions
  // belong only to this section, before its table, never arbitrary note lines.
  for(const line of lines.slice(headerIndex+1,tableIndex)){const definition=/^([A-Z]{2}\d+) = (.*)$/.exec(line);if(definition)definitions[definition[1]]=JSON.parse(definition[2]);}
  if(header.includes('encoding=structured_compact_2')) {
    const get=(name:string|null):any=>{
      if(name===null)return null;
      if(!Object.hasOwn(definitions,name))throw Error(`Dangling reference ${name}`);
      return definitions[name];
    };
    const record=(keys:string[],values:any[])=>{
      if(keys.length!==values.length)throw Error('Schema/value arity mismatch');
      return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
    };
    const designation=(name:string|null)=>{
      const value=get(name);
      if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,'executionStandard'))return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,key==='executionStandard'?get(v as string):v]));
      return value;
    };
    const candidate=(name:string)=>{const [eligible,reasons]=get(name);return{eligible,reasons:get(reasons)};};
    const start=tableIndex;
    if(start<0)throw Error('Missing compact structured table');
    const rows=[];
    for(const line of lines.slice(start+2)){
      if(!line.startsWith('|'))break;
      const cells=line.slice(1,-1).split('|');
      if(cells.length!==10)throw Error('Malformed compact structured row');
      const [id,ss,st,completed,mv,cx,el,ev,pv,notes]=cells;
      const completedAt=JSON.parse(completed),measurement=JSON.parse(mv),contextRef=JSON.parse(cx);
      const session=record(['id','name','startedAt','endedAt','endedAtIso'],get(ss));
      const identity=record(['trackId','sourceExerciseId','canonicalExerciseId','exerciseName','trackingMode','metricMode'],get(st));
      let context=null;
      if(contextRef!==null){const [source,state,objective,exposure,execution,provenance,issues]=get(contextRef);context={source,state,objective,exposure,executionStandard:get(execution),provenance:get(provenance),issues:get(issues)};}
      const [ip,strength,comparisonGroup,pr,kp,loadMeaning]=get(el);
      const intent=ip===null?null:(()=>{const [qualifyingExposure,ordinaryStrengthComparison,reasons]=get(ip);return{qualifyingExposure,ordinaryStrengthComparison,reasons:get(reasons)};})();
      const [compatible,cohortReasons]=get(kp),event=JSON.parse(ev);
      let exposureEvent=null;
      if(event!==null){const [kind,canonicalExerciseId]=get(event[0]);exposureEvent={kind,at:event.length===1?completedAt:event[1],canonicalExerciseId};}
      const [occurrence,createdAt,snapshotCell]=JSON.parse(pv);
      let snapshot=null;
      if(snapshotCell!==null){
        const [operation,fc]=get(snapshotCell[0]),[exerciseId,setType,track,performed,override]=get(fc);
        snapshot={capturedAt:snapshotCell.length===1?completedAt:snapshotCell[1],operation,exerciseId,setType,track:get(track),performedExercise:designation(performed),setOverride:designation(override)};
      }
      // Clone the reconstructed row once, rather than cloning every dictionary
      // lookup. Distinct observations never share mutable reconstructed objects.
      rows.push(structuredClone({setId:JSON.parse(id),session,identity,completedAt,measurement:record(get(measurement[0]),measurement.slice(1)),loadMeaning,rawObservationRefs:JSON.parse(notes).map((name:string)=>get(name)[0]),provenance:{occurrenceId:get(occurrence),createdAt,snapshot},context,eligibility:{intent,exposureEvent,strengthSignalMeasurementCandidate:candidate(strength),comparisonGroup,prCandidate:candidate(pr),prCohortSupport:{compatible,reasons:get(cohortReasons)}}}));
    }
    return{version:version[1],scope:version[2],generatedAt:Number(version[3]),rows};
  }
  const start=tableIndex;
  if(start<0)throw Error('Missing structured table');
  const rows=[];
  for(const line of lines.slice(start+2)){
    if(!line.startsWith('|'))break;
    const [id,session,identity,completed,measurement,context,provenance,notes]=line.slice(1,-1).split('|');
    const resolve=(ref:string)=>{if(!definitions[ref])throw Error(`Dangling reference ${ref}`);return structuredClone(definitions[ref]);};
    rows.push({setId:JSON.parse(id),session:resolve(session),identity:resolve(identity),completedAt:JSON.parse(completed),measurement:JSON.parse(measurement),...resolve(context),provenance:JSON.parse(provenance),rawObservationRefs:JSON.parse(notes).map((ref:string)=>resolve(ref).evidenceId)});
  }
  return{version:version[1],scope:version[2],generatedAt:Number(version[3]),rows};
}
