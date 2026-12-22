import { describe, expect, it, vi } from "vitest";
import { finishTranslation } from "./finishTranslation";
import type { Chapter } from "../types";

const item: Chapter = { id: "c", projectId: "p", order: 12, source: "천안", title: "천안", translation: "", updatedAt: "" };
const translation = { title: "Thiên Nhãn", content: "Mưa tạnh." };
function setup() {
  const controller = new AbortController();
  return {
    controller, signal: controller.signal,
    save: vi.fn(async (_chapter: Chapter, _memory?: string) => {}),
    polish: vi.fn(async () => "Mưa đã tạnh."),
    repair: vi.fn(async (text: string) => text),
    pronouns: vi.fn(async () => "new"),
    review: vi.fn(async () => ({ review: "ok" })),
  };
}
describe("saving translation stages", () => {
  it("keeps a complete draft when polishing is interrupted", async () => {
    const steps = setup();
    steps.polish.mockImplementation(async () => {
      expect(steps.save.mock.calls[0][0].translation).toBe(translation.content);
      throw new Error("HTTP 503");
    });
    await expect(finishTranslation(item, translation, "", steps)).rejects.toThrow(/Hiệu đính.*503/);
    expect(steps.save).toHaveBeenCalledTimes(1);
  });

  it("warns on remaining Korean after three repairs and finishes later stages", async () => {
    const steps = setup();
    steps.polish.mockResolvedValue("Mưa đã tạnh. 천안");
    const result = await finishTranslation(item, translation, "", steps);
    expect(steps.repair).toHaveBeenCalledTimes(3);
    expect(result.needsCheck).toBe(true);
    expect(steps.save.mock.calls.at(-1)?.[0]).toMatchObject({ translation: "Mưa đã tạnh. 천안", review: "ok" });
    expect(steps.save.mock.calls.filter(([,memory]) => memory === "new")).toHaveLength(1);
  });

  it("uses the repaired text when a later step fails", async () => {
    const steps = setup();
    steps.polish.mockResolvedValue("천안");
    steps.repair.mockResolvedValue("Thiên Nhãn");
    steps.pronouns.mockRejectedValue(new Error("429"));
    await expect(finishTranslation(item, translation, "", steps)).rejects.toThrow(/Xưng hô.*429/);
    expect(steps.save.mock.calls.at(-1)?.[0].translation).toBe("Thiên Nhãn");
  });

  it("retains updated pronouns when review parsing fails", async () => {
    const steps = setup();
    steps.review.mockRejectedValue(new Error("bad JSON"));
    await expect(finishTranslation(item, translation, "", steps)).rejects.toThrow(/Review.*bad JSON/);
    expect(steps.save.mock.calls.at(-1)?.[1]).toBe("new");
  });

  it("protects an existing translation if retranslation fails", async () => {
    const steps = setup();
    steps.review.mockRejectedValue(new Error("bad JSON"));
    await expect(finishTranslation({ ...item, translation: "manual" }, translation, "", steps)).rejects.toThrow(/bản dịch cũ/);
    expect(steps.save).not.toHaveBeenCalled();
  });

  it("keeps a finished translation when stopped before polish", async () => {
    const steps = setup();
    steps.controller.abort();
    await expect(finishTranslation(item, translation, "", steps)).rejects.toThrow(/Đã dừng/);
    expect(steps.save).toHaveBeenCalledTimes(1);
    expect(steps.polish).not.toHaveBeenCalled();
  });
});
