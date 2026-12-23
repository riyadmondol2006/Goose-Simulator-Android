// NPCs remember the goose. Every prank done to a person is counted here and saved in local storage,
// so the same person is warier in the next run ("Not YOU again!").
// A Human reads its grudge from here when it is created.
const KEY = "goose.memory";

export interface NpcRecord {
  pranked: number; // pranks suffered in every run so far, including this one
  thisRun: number; // pranks suffered in this run
}

export class NpcMemory {
  private records = new Map<string, NpcRecord>();

  constructor(private storage: Storage | null = safeStorage()) {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) ?? "{}") as Record<string, number>;
      for (const [name, pranked] of Object.entries(saved)) this.records.set(name, { pranked: Number(pranked) || 0, thisRun: 0 });
    } catch {
      // Broken save data: start fresh.
    }
  }

  // How many pranks this person suffered before this run started.
  grudgeFromEarlierRuns(name: string): number {
    const r = this.records.get(name);
    return r ? r.pranked - r.thisRun : 0;
  }

  get(name: string): NpcRecord {
    return this.records.get(name) ?? { pranked: 0, thisRun: 0 };
  }

  record(name: string): NpcRecord {
    const r = this.records.get(name) ?? { pranked: 0, thisRun: 0 };
    r.pranked++;
    r.thisRun++;
    this.records.set(name, r);
    this.save();
    return r;
  }

  // Everyone the goose has ever pranked, most pranked first.
  all(): { name: string; record: NpcRecord }[] {
    return [...this.records.entries()].map(([name, record]) => ({ name, record })).sort((a, b) => b.record.pranked - a.record.pranked);
  }

  forgetAll(): void {
    this.records.clear();
    this.storage?.removeItem(KEY);
  }

  private save(): void {
    const out: Record<string, number> = {};
    for (const [name, r] of this.records) out[name] = r.pranked;
    try {
      this.storage?.setItem(KEY, JSON.stringify(out));
    } catch {
      // Storage full or blocked (private mode): memory only lasts for this run.
    }
  }
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
