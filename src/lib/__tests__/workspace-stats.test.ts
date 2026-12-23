/**
 * workspace-stats.test — the local-only collector's contract, pinned
 * against a Map-backed localStorage double installed on globalThis:
 * zeros for a fresh or corrupt store, the mutators persisting through
 * a reload, the share ranking, and the active-days math.
 */
import {beforeEach, describe, expect, it} from "vitest";
import {LoadWorkspaceStats, RecordAiInteraction, RecordLanguageTouch, RecordLinesWritten, RecordRunStarted, RenderStatsHumanized, SaveWorkspaceStats, WORKSPACE_STATS_KEY, type WorkspaceStats} from "@/components/workspace-stats-collector";

/** A minimal localStorage double — the three methods the collector
 *  uses plus the Storage surface's remaining members, all backed by
 *  one Map. */
function makeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => void store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

/** The one double every test shares — emptied between tests via its
 *  clear, then reinstalled on globalThis in beforeEach. */
let storageMock: Storage;

beforeEach(() => {
  if (!storageMock) {
    storageMock = makeLocalStorage();
  } else {
    storageMock.clear();
  }
  globalThis.localStorage = storageMock;
});

/** A hand-built record for the pure humanizer's inputs. */
function makeStats(overrides: {languagesUsed?: Record<string, number>; lastActiveAt?: number; firstSeenAt?: number}): WorkspaceStats {
  return {languagesUsed: overrides.languagesUsed ?? {}, filesTouched: 0, linesWritten: 0, runsStarted: 0, aiInteractions: 0, lastActiveAt: overrides.lastActiveAt ?? 0, firstSeenAt: overrides.firstSeenAt ?? 0};
}

describe("workspace-stats collector", () => {
  it("loads zeros when nothing is stored yet", () => {
    const stats = LoadWorkspaceStats();
    expect(stats).toEqual({languagesUsed: {}, filesTouched: 0, linesWritten: 0, runsStarted: 0, aiInteractions: 0, lastActiveAt: 0, firstSeenAt: 0});
  });

  it("ranks the touched languages with rounded shares", () => {
    RecordLanguageTouch("python");
    RecordLanguageTouch("python");
    RecordLanguageTouch("javascript");
    const human = RenderStatsHumanized(LoadWorkspaceStats());
    expect(human.totalLanguageTouches).toBe(3);
    expect(human.topLanguages[0]).toEqual({language: "python", count: 2, share: 67});
    expect(human.topLanguages[1]).toEqual({language: "javascript", count: 1, share: 33});
  });

  it("persists the run, AI and line counters across a reload", () => {
    RecordRunStarted();
    RecordAiInteraction();
    RecordLinesWritten(40);
    const stats = LoadWorkspaceStats();
    expect(stats.runsStarted).toBe(1);
    expect(stats.aiInteractions).toBe(1);
    expect(stats.linesWritten).toBe(40);
    expect(stats.lastActiveAt).toBeGreaterThan(0);
  });

  it("stamps firstSeenAt once, on the first save", () => {
    RecordRunStarted();
    const first = LoadWorkspaceStats();
    expect(first.firstSeenAt).toBeGreaterThan(0);
    RecordRunStarted();
    const second = LoadWorkspaceStats();
    expect(second.firstSeenAt).toBe(first.firstSeenAt);
    expect(second.runsStarted).toBe(2);
  });

  it("ignores empty language touches and non-positive line batches", () => {
    RecordLanguageTouch("   ");
    RecordLinesWritten(0);
    RecordLinesWritten(-5);
    const stats = LoadWorkspaceStats();
    expect(stats.languagesUsed).toEqual({});
    expect(stats.linesWritten).toBe(0);
  });

  it("reads a corrupt JSON string as zeros", () => {
    globalThis.localStorage.setItem(WORKSPACE_STATS_KEY, "{corrupt — not json");
    expect(LoadWorkspaceStats()).toEqual(makeStats({}));
  });

  it("reads a wrong-shaped record as zeros", () => {
    globalThis.localStorage.setItem(WORKSPACE_STATS_KEY, JSON.stringify(["not", "an", "object"]));
    const stats = LoadWorkspaceStats();
    expect(stats.languagesUsed).toEqual({});
    expect(stats.linesWritten).toBe(0);
  });

  it("renders zero active days for a never-active record", () => {
    const human = RenderStatsHumanized(makeStats({lastActiveAt: 0, firstSeenAt: 0}));
    expect(human.activeDays).toBe(0);
    expect(human.topLanguages).toEqual([]);
    expect(human.totalLanguageTouches).toBe(0);
  });

  it("counts the days since the record's birth", () => {
    const now = Date.now();
    const human = RenderStatsHumanized(makeStats({lastActiveAt: now, firstSeenAt: now - 3 * 86_400_000}));
    expect(human.activeDays).toBe(4);
  });

  it("caps the language list at the top five, biggest first", () => {
    const human = RenderStatsHumanized(makeStats({languagesUsed: {python: 9, javascript: 7, "c++": 5, go: 3, ruby: 2, lua: 1}}));
    expect(human.topLanguages).toHaveLength(5);
    expect(human.topLanguages[0].language).toBe("python");
    expect(human.totalLanguageTouches).toBe(27);
  });

  it("keeps working when the storage refuses writes (private mode)", () => {
    const refusing = makeLocalStorage();
    refusing.setItem = () => {
      throw new Error("the quota is exceeded");
    };
    globalThis.localStorage = refusing;
    expect(() => { RecordRunStarted(); SaveWorkspaceStats(LoadWorkspaceStats()); }).not.toThrow();
    globalThis.localStorage = storageMock;
    expect(LoadWorkspaceStats().runsStarted).toBe(0);
  });
});
