import { expect, it } from "vitest";
import { appendedText, reviewRows, reviewChanges, changedRegion } from "@shared/sync-review";
import type { CanvasNodeData } from "@shared/canvas-types";
function fixture() {
  const data: CanvasNodeData = {
    kind: "video_gen",
    title: "雨夜",
    durationSec: 5,
    prompt: "🎤 大雨。",
    aspectRatio: "16:9",
    status: "done",
    syncConflict: true,
    importedBase: {
      title: "雨中",
      durationSec: 3.88,
      prompt: "🎬 大雨。",
      aspectRatio: "9:16",
      conflictFields: ["durationSec", "title", "prompt", "aspectRatio"],
    },
  };
  return [{ id: "a", data }];
}
it("combines choices and marks only affected generated downstream nodes", () => {
  const v = fixture(),
    src = v[0].data;
  const clip = { ...src, syncConflict: false };
  v.push(
    { id: "b", data: clip },
    { id: "c", data: { ...clip, isImportedMedia: true } },
  );
  const rows = reviewRows(v);
  expect(rows.map((r) => r.field)).toEqual([
    "title",
    "durationSec",
    "aspectRatio",
    "prompt",
  ]);
  const patches = reviewChanges(
    v,
    rows,
    ["local", "incoming", "incoming", "local"],
    () => ["b", "c"],
  )!;
  expect(patches.get("a")).toMatchObject({
    syncConflict: false,
    status: "stale",
    durationSec: 3.88,
    aspectRatio: "9:16",
  });
  expect(patches.get("a")!.prompt).toBeUndefined();
  expect(patches.get("a")!.title).toBeUndefined();
  expect(patches.get("a")!.importedBase).toEqual({
    title: "雨中",
    durationSec: 3.88,
    prompt: "🎬 大雨。",
    aspectRatio: "9:16",
  });
  expect(patches.get("b")).toEqual({ status: "stale" });
  expect(patches.has("c")).toBe(false);
  expect(src.syncConflict).toBe(true);
});
it("never writes partial or outdated reviews", () => {
  const v = fixture(),
    rows = reviewRows(v);
  expect(reviewChanges(v, rows, ["local"], () => [])).toBeNull();
  v[0].data.prompt = "新写的";
  expect(
    reviewChanges(
      v,
      rows,
      rows.map(() => "incoming"),
      () => [],
    ),
  ).toBeNull();
  expect(
    reviewChanges(
      [],
      rows,
      rows.map(() => "incoming"),
      () => [],
    ),
  ).toBeNull();
});
it("allows empty document text but never erases a legacy edit when a source is missing", () => {
  const v = fixture();
  v[0].data.importedBase = {};
  let rows = reviewRows(v);
  expect(rows).toHaveLength(1);
  expect(reviewChanges(v, rows, ["incoming"], () => [])).toBeNull();
  expect(reviewChanges(v, rows, ["local"], () => [])!.get("a")).toEqual({
    syncConflict: false,
    importedBase: {},
  });
  v[0].data.importedBase = { prompt: "" };
  rows = reviewRows(v);
  expect(reviewChanges(v, rows, ["incoming"], () => [])!.get("a")!.prompt).toBe(
    "",
  );
});
it("only changing a title keeps media current and any new media survives", () => {
  const v = fixture(),
    rows = reviewRows(v);
  v[0].data.previewVideoUrl = "vid2";
  const p = reviewChanges(
    v,
    rows,
    ["incoming", "local", "local", "local"],
    () => ["b"],
  )!.get("a")!;
  expect({ ...v[0].data, ...p }).toMatchObject({
    title: "雨中",
    previewVideoUrl: "vid2",
    status: "done",
    syncConflict: false,
  });
});
it("highlights a change without dividing an emoji or losing common characters", () => {
  expect(changedRegion("🎤 大雨。", "🎬 大雨。")).toEqual([0, 4]);
  expect(changedRegion("走廊", "长走廊")).toEqual([0, 2]);
  expect(changedRegion("走廊灯亮", "走廊灯灭")).toEqual([3, 0]);
  expect(changedRegion("", "")).toEqual([0, 0]);
});

it('offers filling a shorter excerpt only when its entire prefix matches the source',()=>{
const row=reviewRows(fixture())[3];
expect(appendedText({...row,local:'雨',incoming:'雨停了。'})).toBe(3);
expect(appendedText({...row,local:'雨停',incoming:'雨大了。'})).toBe(0);
expect(appendedText({...row,local:'',incoming:'雨停了。'})).toBe(0);
expect(appendedText({...row,field:'title',local:'雨',incoming:'雨停了。'})).toBe(0);
})
