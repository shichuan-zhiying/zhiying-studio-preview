export type CommandScope = 'all' | 'projects' | 'create' | 'system';
export type CommandTarget = 'workflow' | 'canvas';
export interface CommandDescriptor {
  id: string;
  scope: Exclude<CommandScope, 'all'>;
  title: string;
  aliases: string;
  detail: string;
  keys?: string;
}

export const scopeLabels = [
  ['all', '全部'],
  ['projects', '项目'],
  ['create', '创作'],
  ['system', '设置'],
] as const;

const compact = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·•_\-—]+/g, '');
const letters = 'ABCDEFGHJKLMNOPQRSTWXYZ'.toLowerCase();
const boundaries = Array.from('吖八嚓哒妸发旮哈讥咔垃妈拿喔趴七然仨他挖夕丫匝');
const byPinyin = new Intl.Collator('zh-CN-u-co-pinyin');
const cache = new Map<string, string>();

// A local search hint only. Never use approximated initials as a display name or a project ID.
function initials(text: string) {
  return Array.from(text)
    .map((char) => {
      if (!/\p{Script=Han}/u.test(char)) return /[a-z0-9]/.test(char) ? char : '';
      let hint = cache.get(char);
      if (hint) return hint;
      let i = 0,
        j = boundaries.length;
      while (i + 1 < j) {
        const mid = (i + j) >> 1;
        if (byPinyin.compare(char, boundaries[mid]) < 0) j = mid;
        else i = mid;
      }
      hint = letters[i];
      if (cache.size < 4096) cache.set(char, hint);
      return hint;
    })
    .join('');
}

function intent(token: string): CommandTarget | undefined {
  if (['画布', '无限画布', 'canvas'].includes(token)) return 'canvas';
  if (['工作台', '创作者工作台', 'workflow'].includes(token)) return 'workflow';
}

export function rankCommands<T extends CommandDescriptor>(
  commands: T[],
  query: string,
  scope: CommandScope
): { item: T; target?: CommandTarget }[] {
  const words = query.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map(compact);
  const full = compact(query);
  const shortcut = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace('−', '-')
      .replace(/^ctrl\+(.+)/, 'ctrl$1');
  const shortcutQuery = shortcut(query);
  const only = scope === 'all' ? commands : commands.filter((c) => c.scope === scope);
  if (!words.length) return only.map((item) => ({ item }));
  const ranked: { item: T; score: number; target?: CommandTarget }[] = [];
  for (const item of only) {
    const title = compact(item.title);
    const isProject = item.scope === 'projects';
    // Keep exact project names ahead of route suffixes or translated keywords.
    if (title === full && full) {
      ranked.push({ item, score: isProject ? 10001 : 10000 });
      continue;
    }
    if (item.keys && shortcut(item.keys) === shortcutQuery) {
      ranked.push({ item, score: 9000 });
      continue;
    }
    const alias = item.aliases.normalize('NFKC').split(/\s+/).map(compact).filter(Boolean);
    const detail = compact(item.detail);
    let score = 0;
    let target: CommandTarget | undefined;
    for (const [index, word] of words.entries()) {
      if (!word) continue;
      if (isProject && index > 0 && index === words.length - 1 && intent(word)) {
        target = intent(word);
        score += 30;
      } else if (word === title) score += 150;
      else if (title.startsWith(word)) score += 110;
      else if (alias.includes(word)) score += isProject ? 57 : 85;
      else if (title.includes(word)) score += 82;
      else if (alias.some((a) => a.includes(word))) score += 38;
      else if (
        /^[a-z][a-z0-9]{1,}$/i.test(word) &&
        (initials(title).includes(word) || (isProject && initials(detail).includes(word)))
      )
        score += 26;
      else if (detail.includes(word)) score += 12;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) ranked.push({ item, target, score });
  }
  // Stable ties retain the visual order of the project list, including stars and recent visits.
  return ranked.sort((a, b) => b.score - a.score);
}

export function rememberCommand(history: string[], id: string) {
  return [id, ...history.filter((key) => key !== id)].slice(0, 5);
}

export function moveSelection(index: number, length: number, key: string, page: number) {
  if (!length) return 0;
  switch (key) {
    case 'ArrowUp':
      return (index + length - 1) % length;
    case 'ArrowDown':
      return (index + 1) % length;
    case 'PageUp':
      return Math.max(index - page, 0);
    case 'PageDown':
      return Math.min(index + page, length - 1);
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
    default:
      return index;
  }
}

// Keep a single list for pointer selection, key navigation and accessibility indexes.
export function groupCommands<T extends CommandDescriptor & { group: string }>(
  commands: T[],
  query: string,
  scope: CommandScope,
  history: string[]
) {
  const ranked = rankCommands(commands, query, scope);
  type Match = ReturnType<typeof rankCommands<T>>[number];
  const results: (Match & { header?: string })[] = [];
  function section(title: string, rows: Match[]) {
    rows.forEach((match, i) => results.push(i ? match : { ...match, header: title }));
  }
  if (query.trim()) {
    section('搜索结果', ranked);
    return results;
  }
  const groups = new Map<string, Match[]>();
  const projects = scope === 'all' ? ranked.filter((m) => m.item.scope === 'projects') : [];
  const entries = scope === 'all' ? ranked.filter((m) => m.item.scope !== 'projects') : ranked;
  const byId = new Map(entries.map((m) => [m.item.id, m]));
  const recent =
    scope === 'all'
      ? Array.from(new Set(history))
          .flatMap((id) => byId.get(id) ?? [])
          .slice(0, 3)
      : [];
  section('项目', projects.slice(0, 3));
  section('最近使用', recent);
  for (const m of entries) {
    if (recent.includes(m)) continue;
    const group = m.item.group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(m);
  }
  for (const [name, matches] of groups) section(name, matches);
  section('更多项目', projects.slice(3));
  return results;
}
