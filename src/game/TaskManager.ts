import { Observable } from "@babylonjs/core/Misc/observable";
import type { Human } from "../entities/Human";
import type { DistrictId } from "../world/Layout";
import { ChaosSystem } from "./ChaosSystem";
import { NpcMemory } from "./NpcMemory";

export interface Task {
  id: string;
  title: string; // shown in the task list
  district: DistrictId; // which neighborhood's list it appears in (the prank itself may work anywhere)
  hint: string; // one line explaining how to do it (shown in the prank book)
  points: number; // base points for finishing the prank
  target: number; // 1 for simple pranks, more for "do it N times" pranks
  progress: number;
  done: boolean;
}

export interface TaskDefinition {
  id: string;
  title: string;
  district: DistrictId;
  hint?: string;
  points: number;
  target?: number;
}

// Owns the list of pranks. The prank modules (src/game/pranks/) define their pranks here and
// report progress. Finishing a prank gives chaos points, angers the victim and they remember it.
export class TaskManager {
  readonly tasks: Task[] = [];

  readonly onChange = new Observable<void>(); // a task changed (progress or done)
  readonly onTaskComplete = new Observable<Task>();
  readonly onAllComplete = new Observable<void>();

  constructor(
    private chaos: ChaosSystem,
    private memory: NpcMemory,
  ) {}

  define(def: TaskDefinition): Task {
    if (this.tasks.some((t) => t.id === def.id)) throw new Error(`Prank "${def.id}" is defined twice`);
    const task: Task = { hint: "", target: 1, ...def, progress: 0, done: false };
    this.tasks.push(task);
    this.onChange.notifyObservers();
    return task;
  }

  get(id: string): Task | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  isDone(id: string): boolean {
    return this.get(id)?.done ?? false;
  }

  get doneCount(): number {
    return this.tasks.filter((task) => task.done).length;
  }

  // Moves a prank forward. `victim` is the person it was done to: they get angrier and remember it.
  progress(id: string, amount = 1, victim: Human | null = null): void {
    const task = this.get(id);
    if (!task || task.done) return;
    this.setProgress(id, task.progress + amount, victim);
  }

  // Sets a prank's progress to an exact value (for "how many right now" pranks).
  setProgress(id: string, value: number, victim: Human | null = null): void {
    const task = this.get(id);
    if (!task || task.done) return;
    const next = Math.max(0, Math.min(task.target, value));
    if (next === task.progress && next < task.target) return;
    task.progress = next;

    if (task.progress >= task.target) {
      task.done = true;
      if (victim) {
        victim.wronged();
        this.memory.record(victim.name);
      }
      this.chaos.add(task.points, `PRANK! ${task.title}`, true);
      this.onTaskComplete.notifyObservers(task);
      if (this.tasks.every((t) => t.done)) this.onAllComplete.notifyObservers();
    }
    this.onChange.notifyObservers();
  }

  complete(id: string, victim: Human | null = null): void {
    const task = this.get(id);
    if (task) this.setProgress(id, task.target, victim);
  }
}
