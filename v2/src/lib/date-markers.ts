/** Square brackets are presentation, not a calendar format. Only consume
 * a complete surrounding pair when a recognized date is successfully restored.
 * Unresolved or malformed expressions keep their brackets for manual review.
 */
export function dateMarkerSpan(source:string,start:number,end:number):{start:number;end:number}{
  let left=start,right=end;
  while(left>0&&/[ \t\u00a0\u202f]/u.test(source[left-1]))left--;
  while(right<source.length&&/[ \t\u00a0\u202f]/u.test(source[right]))right++;
  return source[left-1]==='['&&source[right]===']'?{start:left-1,end:right+1}:{start,end};
}
export function hasDateMarker(source:string,start:number,end:number):boolean{
  return dateMarkerSpan(source,start,end).start!==start;
}
export function markShiftedDate(value:string):string{return '['+value+']';}
