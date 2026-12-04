// Independent verification decoder for the self-contained format-2 text rules.
// This is not required by a receiving coach and supplies no analytical values.
export function expandCompactExposureTables(text: string): string {
  const lines = text.split('\n');
  if (!lines.some(line => /^(?:Complete export|Training Exposure compact) format: 2\./.test(line))) return text;
  const definition = lines.find(line => line.startsWith('Class defaults = '));
  const defaults = definition ? JSON.parse(definition.slice('Class defaults = '.length)) : undefined;
  const templates = new Map(lines.flatMap(line => {
    const match = /^(V\d+) = (.*)$/.exec(line);
    return match ? [[match[1], JSON.parse(match[2])] as [string, string]] : [];
  }));
  const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const overlay = (base: any, patch: any): any => {
    const result = structuredClone(base);
    for (const key of Object.keys(patch)) result[key] = isObject(patch[key]) && isObject(result[key]) ? overlay(result[key], patch[key]) : patch[key];
    return result;
  };
  const classes = new Map<string, any>();
  const number = (cell: string): number | null => /^\d+(?:of\d+)?$/.test(cell) ? Number(cell.split('of')[0]) : null;
  const signed = (n: number | null) => n===null?'-':n>0?`+${n}`:String(n);
  const vector = (cell: string): string[] => cell==='z'?['0','0','0','0']:cell==='~z'?['~0','~0','~0','~0']:cell==='-'?['-','-','-','-']:[...cell.split(','),'0','0','0','0'].slice(0,4);
  const withDelta = (cell: string, exercise: boolean): string => {
    if(cell==='.') return cell;
    if(!exercise) {
      const fields=cell.split('/');
      if(fields.length===3)return cell;
      if(fields.length!==2)throw Error('Invalid summary count cell');
      const current=number(fields[0]),previous=number(fields[1]);
      return `${cell}/${signed(current===null||previous===null?null:current-previous)}`;
    }
    if(cell.includes(';'))return cell;
    const fields=cell.split('>');
    if(fields.length!==2)throw Error('Invalid exercise count cell');
    const current=vector(fields[0]),previous=vector(fields[1]);
    const deltas=current.map((value,i)=>{const a=number(value),b=number(previous[i]);return signed(a===null||b===null?null:a-b);});
    if(deltas.every(n=>n==='0'))return `${cell};z`;
    if(deltas.every(n=>n==='-'))return `${cell};-`;
    while(deltas.length>1&&deltas[deltas.length-1]==='0')deltas.pop();
    return `${cell};${deltas.join(',')}`;
  };
  let width = 0, countStart = -1;
  return lines.map(line => {
    if (/^C\d+ = /.test(line)) {
      const [ref, value] = line.split(' = ');
      const chained=/^(C\d+) \+ (.*)$/.exec(value);
      if(chained&&!classes.has(chained[1]))throw Error('Unresolved class base');
      const expanded=chained?overlay(classes.get(chained[1]),JSON.parse(chained[2])):defaults?overlay(defaults,JSON.parse(value)):JSON.parse(value);
      classes.set(ref,expanded);
      return `${ref} = ${JSON.stringify(expanded).replaceAll('|', '\\u007c')}`;
    }
    if (!line.startsWith('|')) { width = 0; countStart = -1; return line; }
    const cells = line.slice(1, -1).split('|');
    if (!width) {
      width = cells.length;
      countStart = cells[0] === 'Metric [canonical field]' ? 1 : cells[0] === 'Canonical ID' && cells[2] === 'Source ID' ? 5 : -1;
    } else if (countStart >= 0 && cells[0] !== '---') {
      if (cells.length > width) throw Error('Too many compact table columns');
      while (cells.length < width) cells.push('');
      for (let i = countStart; i < width; i++) {
        if (!cells[i]) cells[i] = '.';
        else if (cells[i] === '=') {
          if (i === countStart) throw Error('Repeat without preceding count cell');
          cells[i] = cells[i - 1];
        } else if (/^V\d+$/.test(cells[i])) {
          if (!templates.has(cells[i])) throw Error('Unresolved count template');
          cells[i] = templates.get(cells[i])!;
        }
      }
      for(let i=countStart;i<width;i++)cells[i]=withDelta(cells[i],countStart===5);
      if (countStart === 5) { if (!cells[2]) cells[2] = '='; if (!cells[4]) cells[4] = '-'; }
    }
    return `| ${cells.join(' | ')} |`;
  }).join('\n');
}
