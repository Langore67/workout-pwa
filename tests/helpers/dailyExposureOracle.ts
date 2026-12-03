// Independent exclusion proof: only remove a resolved exercise when every retained
// observed AND availability-aware comparison field proves measured zero.
export const retainedKinds=['week_to_date','previous_complete_week','rolling_14_days','rolling_28_days','rolling_90_days'] as const;
const measures=['qualifyingSets','controlSets','performedSideSets','controlPerformedSideSets'];
export function provenIrrelevant(row:any):boolean {
  return !!row.canonicalExerciseId && retainedKinds.every(kind=>{
    const period=row.windows[kind];
    return !!period && !!period.previous && measures.every(key=>
      period.current?.[key]===0 && period.previous[key]===0 &&
      period.differences?.[key]?.current===0 && period.differences[key].previous===0 && period.differences[key].difference===0);
  });
}
export function expectedDaily(evidence:any,report:any={},keepAll=false):any {
  const result=structuredClone(evidence);
  delete result.comparisons.windows.all_history;
  result.exercises=result.exercises.filter((row:any)=>keepAll||!provenIrrelevant(row));
  for(const row of result.exercises)delete row.windows.all_history;
  const ids=new Set(result.exercises.flatMap((row:any)=>[row.canonicalExerciseId,row.sourceExerciseId]).filter(Boolean));
  const programming=report.programmingContext??{};
  for(const row of [...(programming.exerciseProgression??[]),...(programming.strengthGoalProgress??[])])if(row.exerciseId)ids.add(row.exerciseId);
  const names=new Set([...(programming.strength?.anchors??[]).map((r:any)=>r.exerciseName),...(programming.trainingRoles??[]).flatMap((r:any)=>r.exercises??[]),report.performance?.anchor?.currentMovement?.exerciseName].filter(Boolean));
  result.catalogLaterality=result.catalogLaterality.filter((row:any)=>keepAll||ids.has(row.id)||names.has(row.name));
  return result;
}
