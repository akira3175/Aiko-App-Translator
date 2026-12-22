import type { Chapter } from "../types";
import { containsCjkOrHangul } from "./gemini";

type Review = Pick<Chapter, "review" | "localReviewText" | "localReviewData">;
interface Steps {
  save: (chapter: Chapter, pronouns?: string) => Promise<void>;
  polish?: (text: string) => Promise<string>;
  repair: (text: string, attempt: number) => Promise<string>;
  pronouns?: (text: string) => Promise<string>;
  review?: (text: string) => Promise<Review>;
  signal: AbortSignal;
}

export async function finishTranslation(item: Chapter, translated: { title: string; content: string },
  memory: string, steps: Steps) {
  let chapter: Chapter = { ...item, translatedTitle: translated.title, translation: translated.content,
    review: "", localReviewText: undefined, localReviewData: undefined };
  let pronouns = memory;
  let saved = false;
  let savedMemory = memory;
  let stage = "Lưu chương";
  const existing = !!item.translation.trim();

  async function commit(final = false) {
    // A failed retranslation must leave the user's previous version intact.
    if (existing && !final) return;
    stage = "Lưu chương";
    chapter = { ...chapter, updatedAt: new Date().toISOString() };
    await steps.save(chapter, pronouns === savedMemory ? undefined : pronouns);
    savedMemory = pronouns;
    saved = true;
  }

  try {
    await commit();
    if (steps.polish) {
      steps.signal.throwIfAborted();
      stage = "Hiệu đính";
      let content = await steps.polish(chapter.translation);
      for (let attempt = 0; attempt < 3 && containsCjkOrHangul(content); attempt++) {
        steps.signal.throwIfAborted();
        stage = "Sửa ký tự ngoại ngữ";
        content = await steps.repair(content, attempt);
      }
      if (!content.trim()) throw new Error("Kết quả trống.");
      chapter = { ...chapter, translation: content };
      await commit();
    }
    if (steps.pronouns) {
      steps.signal.throwIfAborted();
      stage = "Xưng hô";
      pronouns = await steps.pronouns(chapter.translation);
      await commit();
    }
    if (steps.review) {
      steps.signal.throwIfAborted();
      stage = "Review";
      chapter = { ...chapter, ...await steps.review(chapter.translation) };
    }
    if (existing || steps.review) await commit(true);
    return { chapter, pronouns, needsCheck: containsCjkOrHangul(chapter.translation) };
  } catch (error) {
    const detail = steps.signal.aborted ? "Đã dừng." : error instanceof Error ? error.message : "Tác vụ thất bại.";
    const kept = saved ? "Bản dịch vẫn được lưu. " : existing ? "Đã giữ bản dịch cũ. " : "";
    throw new Error("Chương " + item.order + " · " + stage + ". " + kept + detail);
  }
}
