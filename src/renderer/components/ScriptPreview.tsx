import React from 'react';

// Use plain React text nodes only. Nothing in the import preview loads an external URL.
const cells = (s: string) => {
  const row = s.trim();
  if (!row.startsWith('|') || !row.endsWith('|') || row.length < 2) return [];
  return row
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((c) =>
      c
        .trim()
        .replace(/\\\|/g, '|')
        .replace(/<br\s*\/?>/gi, '\n')
    );
};
export function ScriptPreview({ text, type }: { text: string; type: string }) {
  const limit = 5200;
  const rows = text
    .slice(0, limit)
    .replace(/[\ud800-\udbff]$/, '')
    .split('\n');
  const result: React.ReactNode[] = [];
  let cutoff = text.length > limit;
  const formatted = type !== '纯文本';
  for (let i = 0; i < rows.length; i++) {
    if (result.length >= 140) {
      cutoff = true;
      break;
    }
    const s = rows[i];
    if (!s.trim()) continue;
    const title = formatted && s.match(/^(#{1,6})\s+(.+)/);
    if (title) {
      result.push(title[1].length === 1 ? <h3 key={i}>{title[2]}</h3> : <h4 key={i}>{title[2]}</h4>);
      continue;
    }
    const header = formatted ? cells(s) : [];
    if (header.length && i + 1 < rows.length) {
      const divider = cells(rows[i + 1]);
      if (divider.length === header.length && divider.every((v) => /^:?-{3,}:?$/.test(v))) {
        const first = i;
        const body: string[][] = [];
        ++i;
        while (i + 1 < rows.length) {
          const line = cells(rows[i + 1]);
          if (header.length !== line.length) break;
          body.push(line);
          i++;
        }
        result.push(
          <div className="zs-reading-table" key={first}>
            <table>
              <thead>
                <tr>
                  {header.map((v, x) => (
                    <th key={x} scope="col">
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((line, y) => (
                  <tr key={y}>
                    {line.map((v, x) => (
                      <td key={x}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
    }
    result.push(<p key={i}>{s}</p>);
  }
  return (
    <article className="zs-read-paper" tabIndex={0} aria-label="正文预览">
      {result}
      {cutoff && <aside>仅预览开头，创建时会导入全部正文。</aside>}
    </article>
  );
}
