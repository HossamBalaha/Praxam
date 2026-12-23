/**
 * Workspace-stats collector — the data source of the privacy-first
 * telemetry dashboard: tiny local counters (languages touched, lines
 * written, runs started, AI interactions) for THIS browser's
 * workspace, persisted under the app's STORAGE_PREFIX so several
 * instances on the same domain never collide.
 *
 * Local-only by design — nothing leaves the device; no network, no analytics beacons.
 */

import {STORAGE_PREFIX} from "@/lib/config";

/** The persisted record — one flat bag of counters, never a history. */
export interface WorkspaceStats {
  /** Touches per language id (the open/save path records one per file). */
  languagesUsed: Record<string, number>;
  /** Files opened or edited — advanced by callers that save merged records. */
  filesTouched: number;
  /** Lines written through the editor's save path. */
  linesWritten: number;
  /** Runs the IDE started (the run button and the console kernel). */
  runsStarted: number;
  /** Prompts sent to the AI panels. */
  aiInteractions: number;
  /** When the last counter moved (epoch ms; 0 = never active). */
  lastActiveAt: number;
  /** The record's birth stamp — written once, on the very first save. */
  firstSeenAt: number;
}

/** The single localStorage key every read and write goes through. */
export const WORKSPACE_STATS_KEY: string = `${STORAGE_PREFIX}.workspaceStats`;

/** The all-zero record — the shape of every fresh, missing or corrupt store. */
function emptyStats(): WorkspaceStats {
  return {languagesUsed: {}, filesTouched: 0, linesWritten: 0, runsStarted: 0, aiInteractions: 0, lastActiveAt: 0, firstSeenAt: 0};
}

/** Read one stored counter — finite non-negative numbers survive, everything else reads as zero. */
function readCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return 0;
}

/** Resolve the storage surface — the browser's own localStorage, the
 *  test double installed on globalThis, or null where neither exists
 *  (SSR never calls the mutators, so every access degrades to zeros
 *  instead of throwing). */
function storage(): Storage | null {
  try {
    if (typeof window !== "undefined") {
      return window.localStorage;
    }
    if (typeof localStorage !== "undefined") {
      return localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

/** Load the record. A missing key, corrupt JSON or a wrong-shaped
 *  value all read as the all-zero record — the dashboard never
 *  renders invented numbers. */
export function LoadWorkspaceStats(): WorkspaceStats {
  const store = storage();
  if (store === null) {
    return emptyStats();
  }
  try {
    const raw = store.getItem(WORKSPACE_STATS_KEY);
    if (!raw) {
      return emptyStats();
    }
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return emptyStats();
    }
    const record = parsed as Record<string, unknown>;
    const stats = emptyStats();
    stats.filesTouched = readCount(record.filesTouched);
    stats.linesWritten = readCount(record.linesWritten);
    stats.runsStarted = readCount(record.runsStarted);
    stats.aiInteractions = readCount(record.aiInteractions);
    stats.lastActiveAt = readCount(record.lastActiveAt);
    stats.firstSeenAt = readCount(record.firstSeenAt);
    const languages = record.languagesUsed;
    if (typeof languages === "object" && languages !== null && !Array.isArray(languages)) {
      for (const [language, count] of Object.entries(languages as Record<string, unknown>)) {
        if (!language) {
          continue;
        }
        const safe = readCount(count);
        if (safe > 0) {
          stats.languagesUsed[language] = safe;
        }
      }
    }
    return stats;
  } catch {
    return emptyStats();
  }
}

/** Persist the record. The very first save stamps firstSeenAt (the
 *  active-days baseline); a storage that refuses writes — private
 *  mode, quota — is swallowed so the session's counters never crash
 *  the feature that touched them. */
export function SaveWorkspaceStats(stats: WorkspaceStats): void {
  const store = storage();
  if (store === null) {
    return;
  }
  const stamped = stats.firstSeenAt > 0 ? stats : {...stats, firstSeenAt: Date.now()};
  try {
    store.setItem(WORKSPACE_STATS_KEY, JSON.stringify(stamped));
  } catch {
    /* private mode — nothing is lost on screen, the counts simply stay in this session's memory. */
  }
}

/** The shared spine of every mutator — load, apply one delta, stamp the activity clock, persist. */
function mutate(apply: (stats: WorkspaceStats) => void): void {
  const stats = LoadWorkspaceStats();
  apply(stats);
  stats.lastActiveAt = Date.now();
  SaveWorkspaceStats(stats);
}

/** Record one touch of a language — the open/save path calls this per file. */
export function RecordLanguageTouch(language: string): void {
  const clean = language.trim();
  if (!clean) {
    return;
  }
  mutate((stats) => {
    stats.languagesUsed[clean] = (stats.languagesUsed[clean] ?? 0) + 1;
  });
}

/** Record a batch of written lines — non-positive and non-finite batches are ignored. */
export function RecordLinesWritten(lines: number): void {
  if (!Number.isFinite(lines) || lines <= 0) {
    return;
  }
  mutate((stats) => {
    stats.linesWritten += Math.floor(lines);
  });
}

/** Record one started run. */
export function RecordRunStarted(): void {
  mutate((stats) => {
    stats.runsStarted += 1;
  });
}

/** Record one AI interaction. */
export function RecordAiInteraction(): void {
  mutate((stats) => {
    stats.aiInteractions += 1;
  });
}

/** Humanize a record for the dashboard — the total language touches,
 *  the top five languages with their rounded share of that total, and
 *  the days elapsed since the record's birth (0 while the record has
 *  never been active). Pure apart from the one Date.now() read the
 *  day math needs. */
export function RenderStatsHumanized(stats: WorkspaceStats): {totalLanguageTouches: number; topLanguages: Array<{language: string; count: number; share: number}>; activeDays: number} {
  const totalLanguageTouches = Object.values(stats.languagesUsed).reduce((sum, count) => sum + count, 0);
  const topLanguages = Object.entries(stats.languagesUsed)
    .map(([language, count]) => ({language, count, share: totalLanguageTouches > 0 ? Math.round((100 * count) / totalLanguageTouches) : 0}))
    .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language))
    .slice(0, 5);
  const activeDays = stats.lastActiveAt === 0 ? 0 : 1 + Math.floor((Date.now() - stats.firstSeenAt) / 86_400_000);
  return {totalLanguageTouches, topLanguages, activeDays};
}
