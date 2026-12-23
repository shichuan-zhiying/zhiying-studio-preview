import { onSave } from '../save-session';

export interface SkillDraft {
  base: string;
  content: string;
}
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const composeKey = ':compose';
const storageKey = (name: string) => 'zs.sk.draft.1.' + encodeURIComponent(name);

/**
 * Unsaved instructions must survive tab switches, but must not replace live skills.
 * The original content is retained for an exact conflict check before any write.
 */
export class SkillDrafts {
  private readonly cache = new Map<string, SkillDraft | null>();
  private readonly pending = new Set<string>();
  private readonly stored = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private unplug?: () => void;
  private revision = 0;
  error = false;
  busy = '';
  constructor(private readonly storage: () => DraftStorage) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  version = () => this.revision;
  private signal() {
    this.revision++;
    this.listeners.forEach((callback) => callback());
  }

  get(name: string) {
    if (!this.cache.has(name)) {
      let draft: SkillDraft | null = null;
      try {
        const raw = this.storage().getItem(storageKey(name));
        if (raw) {
          this.stored.add(name);
          const item: unknown = JSON.parse(raw);
          if (
            item &&
            typeof item === 'object' &&
            'base' in item &&
            'content' in item &&
            typeof item.base === 'string' &&
            typeof item.content === 'string'
          ) {
            draft = { base: item.base, content: item.content };
          }
        }
      } catch {
        /* Still allow in-memory editing if storage is unavailable. */
      }
      this.cache.set(name, draft);
    }
    return this.cache.get(name) || null;
  }

  private watch() {
    if (this.unplug) return;
    this.unplug = onSave('drafts', async () => {
      while (this.running) await this.running;
      return this.flush();
    });
  }
  private settled() {
    if (!this.pending.size && !this.running) {
      this.unplug?.();
      this.unplug = undefined;
    }
  }

  /** Set keep=true while a save of this document is in progress, including undo to the previous text. */
  edit(name: string, base: string, content: string, keep = false) {
    const before = this.get(name);
    if (before?.content === content && before.base === base && (keep || content !== base)) return;
    this.cache.set(name, content === base && !keep ? null : { base, content });
    this.pending.add(name);
    this.watch();
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 260);
    this.signal();
  }

  drop(name: string) {
    if (!this.get(name) && !this.pending.has(name)) return;
    this.cache.set(name, null);
    this.pending.add(name);
    this.flush();
    this.signal();
  }

  /** A save acknowledgement may arrive after further typing, even on another view. */
  acknowledge(name: string, submitted: string, saved: string) {
    const latest = this.get(name);
    if (!latest || latest.content === submitted || latest.content === saved) this.drop(name);
    else {
      this.edit(name, saved, latest.content);
      this.flush();
    }
  }

  flush() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    for (const name of this.pending) {
      try {
        const item = this.cache.get(name);
        if (item) {
          this.storage().setItem(storageKey(name), JSON.stringify(item));
          this.stored.add(name);
        } else if (this.stored.has(name)) {
          this.storage().removeItem(storageKey(name));
          this.stored.delete(name);
        }
        this.pending.delete(name);
      } catch {
        /* Retain pending writes so the exit hook can retry. */
      }
    }
    const failed = this.pending.size > 0;
    if (this.error !== failed) {
      this.error = failed;
      this.signal();
    }
    if (failed) this.watch();
    this.settled();
    return !failed;
  }

  /** Registry operations read and rewrite one shared file. Never overlap two mutations. */
  async run(label: string, fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = label;
    this.watch();
    const job = Promise.resolve().then(fn);
    this.running = job.then(
      () => {},
      () => {}
    );
    this.signal();
    try {
      await job;
    } finally {
      this.running = undefined;
      this.busy = '';
      this.flush();
      this.signal();
    }
  }
}

export const skillDrafts = new SkillDrafts(() => window.localStorage);
