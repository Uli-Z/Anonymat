/** Markers are a presentation convention, never a calendar format. */
export const MARKER_PAIRS={
  square:['[',']'],doubleSquare:['[[',']]'],curly:['{','}'],doubleCurly:['{{','}}'],
  unicode:['⟦','⟧'],angle:['<','>'],none:['','']
} as const;
export type MarkerStyle=keyof typeof MARKER_PAIRS;
export type MarkerChoice='auto'|MarkerStyle;
const order:MarkerStyle[]=['square','doubleCurly','unicode','doubleSquare','curly','angle'];
export function markerCollides(source:string,style:MarkerStyle):boolean{
  const [left,right]=MARKER_PAIRS[style];
  return !!left&&(source.includes(left)||source.includes(right));
}
export function chooseMarker(source:string,choice:MarkerChoice):MarkerStyle{
  if(choice!=='auto')return choice;
  return order.find(style=>!markerCollides(source,style))??'none';
}
export function wrapMarker(value:string,style:MarkerStyle):string{
  const [left,right]=MARKER_PAIRS[style];
  return left+value+right;
}
export function dateMarkerSpan(source:string,start:number,end:number,style:MarkerStyle='square'):{start:number;end:number}{
  const [open,close]=MARKER_PAIRS[style];
  if(!open)return {start,end};
  let left=start,right=end;
  while(left>0&&/[ \t\u00a0\u202f]/u.test(source[left-1]))left--;
  while(right<source.length&&/[ \t\u00a0\u202f]/u.test(source[right]))right++;
  const from=left-open.length,to=right+close.length;
  if(from<0||source.slice(from,left)!==open||source.slice(right,to)!==close)return {start,end};
  if(source.slice(from-open.length,from)===open||source.slice(to,to+close.length)===close)return {start,end};
  return {start:from,end:to};
}
export function hasDateMarker(source:string,start:number,end:number,style:MarkerStyle='square'):boolean{
  return dateMarkerSpan(source,start,end,style).start!==start;
}
export function markShiftedDate(value:string):string{return wrapMarker(value,'square');}
export function markedExpressions(source:string,style:MarkerStyle):{start:number;end:number;text:string}[]{
  const [open,close]=MARKER_PAIRS[style];
  if(!open)return [];
  const result:{start:number;end:number;text:string}[]=[];
  let cursor=0;
  while(cursor<source.length){
    const start=source.indexOf(open,cursor);
    if(start<0)break;
    const finish=source.indexOf(close,start+open.length);
    const nested=source.indexOf(open,start+open.length);
    if(nested>=0&&(finish<0||nested<finish)){cursor=nested;continue;}
    if(finish<0){
      const newline=source.indexOf('\n',start);
      const end=Math.min(newline<0?source.length:newline,start+256);
      result.push({start,end,text:source.slice(start,end)});break;
    }
    const end=finish+close.length;
    result.push({start,end,text:source.slice(start,end)});cursor=end;
  }
  return result;
}
