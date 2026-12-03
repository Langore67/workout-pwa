import fs from 'node:fs';
import { createHash } from 'node:crypto';
export const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21-review';
export const headings = ['IronForge Coach Export','Current Context','Goals','Performance','Comparable Strength Preservation','Recent Session Observations','Body / Recovery','Training Signals (Recent Sessions)','Stimulus / Coverage',"What's Working",'Watch Now','Cardio','Training Exposure / Schedule','Training Exposure','Aerobic Base Exposure','Programming Context','Next Workout Focus','Progression Guardrails','Methods / Definitions'];
export const size = text => ({characters:text.length,bytesUtf8:Buffer.byteLength(text),lines:text.split('\n').length,estimatedTokens:Math.ceil(text.length/4)});
export function inventory(text) {
  const lines=text.split('\n');
  // Only recognize headings outside raw observations. Notes can contain headings.
  const observationStart=lines.indexOf('Recent Session Observations');
  const bodyStart=lines.lastIndexOf('Body / Recovery');
  const observationEnd=bodyStart<0?lines.lastIndexOf('Training Exposure'):bodyStart;
  const starts=lines.flatMap((line,index)=>headings.includes(line)&&!(observationStart>=0&&index>observationStart&&index<observationEnd)?[{section:line,index}]:[]);
  const sections=starts.map((r,i)=>{const block=lines.slice(r.index,starts[i+1]?.index).join('\n')+(i<starts.length-1?'\n':'');return{section:r.section,...size(block),percent:100*block.length/text.length};});
  if(sections.reduce((n,r)=>n+r.characters,0)!==text.length)throw Error('Section inventory does not partition complete text');
  return {total:size(text),tokenMethod:'Estimate only: ceil(UTF-16 characters / 4), not a model tokenizer or ChatGPT consumption/capacity claim. No tokenizer available in installed dependencies.',sections,ranked:sections.slice().sort((a,b)=>b.characters-a.characters)};
}
if(process.argv.includes('--baseline')) {
  fs.mkdirSync(directory,{recursive:true});
  const baseline=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review/after-chromium.json'));
  const text=baseline.protectedEvidence.text;
  if(text.length!==102275)throw Error('Wrong frozen export baseline');
  fs.writeFileSync(`${directory}/frozen-before-chromium.txt`,text);
  const exposure=text.slice(text.indexOf('\nTraining Exposure\n')+1,text.indexOf('\nAerobic Base Exposure\n'));
  const rows=exposure.split('\n').filter(l=>/^\| "/.test(l));
  const repeatedLines=Object.entries(text.split('\n').reduce((r,l)=>(r[l]=(r[l]??0)+1,r),{})).filter(([l,n])=>l&&n>1).map(([line,count])=>({line,count,duplicateCharacters:(line.length+1)*(count-1)})).sort((a,b)=>b.duplicateCharacters-a.duplicateCharacters);
  const result={baseline:'5b45b4e',...inventory(text),exposure:{...size(exposure),exerciseRows:287,catalogRows:34,classificationDefinitions:33,classificationCharacters:(exposure.match(/^C\d+ = .*/gm)??[]).reduce((n,l)=>n+l.length+1,0),identityRowsCharacters:rows.reduce((n,l)=>n+l.length+1,0)},rawObservations:{count:baseline.protectedEvidence.report.recentSessionObservations.length,characters:baseline.protectedEvidence.report.recentSessionObservations.reduce((n,r)=>n+r.rawText.length,0)},repeatedLines,backupSha256:createHash('sha256').update(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).digest('hex').toUpperCase()};
  fs.writeFileSync(`${directory}/baseline-size-and-redundancy.json`,JSON.stringify(result,null,2));
  console.log(JSON.stringify({...result,repeatedLines:result.repeatedLines.slice(0,5)},null,2));
}
if(process.argv.includes('--redundancy')) {
  const source=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review/after-chromium.json')).protectedEvidence.metrics.trainingExposureEvidence;
  const frequencies=values=>Object.entries(values.reduce((r,value)=>(r[value]=(r[value]??0)+1,r),{})).map(([literal,count])=>({literal,count})).sort((a,b)=>b.count-a.count);
  const result={};
  for(const variant of ['before','after']) {
    const text=fs.readFileSync(`${directory}/frozen-${variant}-chromium.txt`,'utf8');
    const exposure=text.slice(text.lastIndexOf('\nTraining Exposure\n')+1,text.lastIndexOf('\nAerobic Base Exposure\n'));
    const lines=exposure.split('\n'),tables=lines.filter(line=>line.startsWith('|'));
    const literalCount=value=>value?text.split(value).length-1:0;
    const depths={};
    for(const line of lines){const match=/^(C\d+) = (?:(C\d+) \+ )?/.exec(line);if(match)depths[match[1]]=match[2]?(depths[match[2]]??0)+1:1;}
    result[variant]={
      interpretation:'Literal repetition inventory only. Equal numbers/names do not establish identical evidence, units, time window, provenance or meaning; no raw observation is deduplicated.',
      definitions:Object.fromEntries(['H','C','D','L','V'].map(prefix=>{const definitions=lines.filter(line=>new RegExp(`^${prefix}\\d+ = `).test(line));return[prefix,{count:definitions.length,characters:definitions.reduce((n,line)=>n+line.length+1,0)}]})),
      maximumClassInheritanceDepth:Math.max(0,...Object.values(depths)),
      tableRowsIncludingHeaders:tables.length,markdownPaddingCharacters:variant==='before'?tables.reduce((n,line)=>n+line.length-(`|${line.slice(2,-2).split(' | ').join('|')}|`).length,0):0,
      identities:source.exercises.map(row=>({canonicalExerciseId:row.canonicalExerciseId,canonicalLiteralOccurrences:literalCount(row.canonicalExerciseId),name:row.name,nameSubstringOccurrences:literalCount(row.name)})),
      canonicalIdentityContentCharacters:source.exercises.reduce((n,row)=>n+(row.canonicalExerciseId?.length??0),0),
      repeatedMeasurementLiterals:frequencies(text.match(/\b\d+(?:\.\d+)? (?:lb|kg|bpm|min|sec|mi|km)\b/g)??[]).filter(row=>row.count>1),
      repeatedDateLiterals:frequencies(text.match(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?\b/g)??[]).filter(row=>row.count>1),
      reportingLabelOccurrences:Object.fromEntries(['WTD','PFW','R14','R28','R90','ALL'].map(label=>[label,(exposure.match(new RegExp(`\\b${label}\\b`,'g'))??[]).length])),
      rawHumanObservationDeduplicationApplied:false,
    };
  }
  fs.writeFileSync(`${directory}/supplemental-redundancy-inventory.json`,JSON.stringify(result,null,2));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(result).map(([k,r])=>[k,{definitions:r.definitions,padding:r.markdownPaddingCharacters,identityContentCharacters:r.canonicalIdentityContentCharacters,maxClassDepth:r.maximumClassInheritanceDepth}]))));
}
