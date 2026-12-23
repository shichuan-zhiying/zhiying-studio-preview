/** Suggest a distinct Windows-safe name without consuming another asset or task. */
export function suggestVariantName(source:string,existing:readonly string[]):string {
  const names=new Set([...existing,source].map(s=>s.trim().toLowerCase()));
  const base=source.replace(/ · 副本(?: \d+)?$/,'') || source;
  for(let i=1;;i++){
    const suffix=' · 副本'+(i===1?'':' '+i);
    // The filesystem layer limits names to 80 UTF-16 units. Never split a supplementary character.
    const prefix=base.slice(0,80-suffix.length).replace(/[\ud800-\udbff]$/,'').trimEnd();
    const name=prefix+suffix;
    if(!names.has(name.toLowerCase())) return name;
  }
}
