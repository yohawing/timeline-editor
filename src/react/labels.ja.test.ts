import { expect, it } from "vitest";
import { DEFAULT_TIMELINE_EDITOR_LABELS, TIMELINE_EDITOR_LABELS_JA } from ".";

it("covers every label with a Japanese string of the same kind", () => {
  expect(Object.keys(TIMELINE_EDITOR_LABELS_JA).sort()).toEqual(Object.keys(DEFAULT_TIMELINE_EDITOR_LABELS).sort());
  for (const [key, english] of Object.entries(DEFAULT_TIMELINE_EDITOR_LABELS)) {
    const japanese = TIMELINE_EDITOR_LABELS_JA[key as keyof typeof TIMELINE_EDITOR_LABELS_JA];
    expect(typeof japanese, key).toBe(typeof english);
    if (typeof japanese === "string") expect(japanese, key).toMatch(/[ぁ-んァ-ヶ一-龠]/);
    else if (key !== "operationPresetName" && key !== "framesPerSecond") {
      const value = (japanese as (argument: string) => string)("Camera");
      expect(value, key).toContain("Camera");
      expect(value, key).toMatch(/[ぁ-んァ-ヶ一-龠]/);
    }
  }
  expect(TIMELINE_EDITOR_LABELS_JA.operationPresetName("default")).toBe("標準");
  expect(TIMELINE_EDITOR_LABELS_JA.operationPresetName("maya")).toBe("Maya");
});
