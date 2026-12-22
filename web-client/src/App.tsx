import { finishTranslation } from "./services/finishTranslation";
import { sendAIRequest, freeRouterModels, isFreeRouterId, labels, models, providers, resolveTask } from "./services/ai";
import type { ConfigTask, Provider } from "./types";
import { WorkspaceContext, WorkspaceSettings, PaneGrip, usePairedScroll, useWorkspacePreferences, workspaceStyle } from "./components/WorkspacePreferences";
import workspaceIcon from "../../web/assets/icons/workspace.svg";
import charactersIcon from "../../web/assets/icons/characters.svg";
import terminologyIcon from "../../web/assets/icons/terminology.svg";
import pronounsIcon from "../../web/assets/icons/pronouns.svg";
import settingsIcon from "../../web/assets/icons/settings.svg";
import { useContext, useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  DotsThree,
  CornersOut,
  CornersIn,
  ArrowsDownUp,
  SidebarSimple,
  House,
  CaretLeft,
  CaretRight,
  BookOpenText,
  CaretDown,
  ClipboardText,
  DownloadSimple,
  FilePlus,
  EyeSlash,
  MagnifyingGlass,
  Eye,
  PencilSimple,
  Plus,
  Sparkle,
  Stop,
  Trash,
  Translate,
  UploadSimple,
} from "@phosphor-icons/react";
import { db, deleteProject } from "./db/database";
import { MarkdownEditor } from "./components/MarkdownEditor";
import type { MarkdownEditorHandle } from "./components/MarkdownEditor";
import { MarkdownPreview, markdownToClipboardHtml, markdownToPlainText } from "./components/MarkdownPreview";
import {
  charactersPrompt,
  contextPrompt,
  DEFAULT_POLISH_ROLE,
  DEFAULT_POLISH_TASK,
  DEFAULT_TRANSLATION_ROLE,
  DEFAULT_TRANSLATION_TASK,
  type GenerateOptions,
  GeminiRequestError,
  geminiRetryAction,
  polishPrompt,
  parseTranslationStream,
  parseTranslationResponse,
  parseReviewResponse,
  pronounsPrompt,
  reviewPrompt,
  reviewResultText,
  translationPrompt,
} from "./services/gemini";
import { createChapterImportPreview, parseNovelFile } from "./services/importNovel";
import { resumeChapterId } from "./services/chapterSelection";
import type { ChapterImportPreview, ImportedNovel } from "./services/importNovel";
import { exportLocalProject, importLocalProject, projectContextYaml } from "./services/localProjectArchive";
import type { AiTaskKind, AiTaskSettings, AppSettings, Chapter, Project, ProjectAsset, WorkspaceView } from "./types";
import { parse, stringify } from "yaml";

const BASE_TASK_SETTINGS: Omit<AiTaskSettings, "systemInstruction"> = {
  model: "gemini-3.5-flash",
  maxOutputTokens: null,
};

const DEFAULT_TASKS: Record<ConfigTask, AiTaskSettings> = {
  translate: { ...BASE_TASK_SETTINGS, systemInstruction: "" },
  polish: { ...BASE_TASK_SETTINGS, model: "gemini-3-flash-preview", systemInstruction: "" },
  pronouns: { ...BASE_TASK_SETTINGS, model: "gemini-3.1-flash-lite-preview", systemInstruction: "" },
  characters: { ...BASE_TASK_SETTINGS, systemInstruction: "" },
  glossary: { ...BASE_TASK_SETTINGS, maxOutputTokens: 16000, systemInstruction: "" },
  review: { ...BASE_TASK_SETTINGS, model: "gemini-3.1-flash-lite-preview", systemInstruction: "" },
};

const DEFAULT_SETTINGS: AppSettings = {
  id: "app",
  model: "gemini-2.5-flash",
  maxOutputTokens: 65536,
  defaults: DEFAULT_TASKS.translate,
  tasks: DEFAULT_TASKS,
  geminiStreaming: false,
  rememberApiKey: false,
};

const navItems: Array<{ id: WorkspaceView; label: string; icon: string }> = [
  { id: "translate", label: "Biên dịch", icon: workspaceIcon },
  { id: "characters", label: "Hồ sơ nhân vật", icon: charactersIcon },
  { id: "context", label: "Thuật ngữ", icon: terminologyIcon },
  { id: "pronouns", label: "Xưng hô", icon: pronounsIcon },
  { id: "settings", label: "Thiết lập", icon: settingsIcon },
];

function now() {
  return new Date().toISOString();
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function parseApiKeys(value: string) {
  return [...new Set(value.split(/\r?\n/).map((key) => key.trim()).filter(Boolean))];
}

export function chapterDisplayTitle(chapter: Chapter) {
  const stored = chapter.translatedTitle?.trim();
  if (stored && stored !== chapter.title.trim()) return stored;
  if (chapter.translation.trim()) {
    const firstContentLine = chapter.translation.split(/\r?\n/).map((line) => line.replace(/^\s*#{1,6}\s*/, "").trim()).find(Boolean);
    if (firstContentLine) return firstContentLine;
  }
  return stored || chapter.title;
}

// Match cores/context/glossary.py, indexing the chapter only once per prompt.
function foldGlossaryText(text: string) {
  // Per-character folding avoids context-dependent final sigma and expands ß.
  return text.replace(/[^\x00-\x7f]/gu, char =>
    char === "ı" ? char : char === "ẞ" ? "ss" : char.toUpperCase().toLowerCase()
  ).toLowerCase();
}

export function relevantGlossary(rawText: string, entries: NonNullable<Project["glossary"]>) {
  const text = foldGlossaryText(rawText);
  const words = new Set(text.match(/[\p{L}\p{N}]+/gu));
  const cjk = [...new Set(text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]+/gu))];
  return entries.filter(entry => {
    const term = foldGlossaryText(entry.source.trim());
    if (!term) return false;
    if (text.includes(term)) return true;
    if (term.match(/[\p{L}\p{N}]+/gu)?.some(word => words.has(word))) return true;
    return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/u.test(term)
      && cjk.some(part => term.includes(part));
  });
}

export function translationContextYaml(project: Project, rawText: string) {
  let context: Record<string, unknown> = {};
  try { context = parse(projectContextYaml(project)) as Record<string, unknown> || {}; } catch { /* projectContextYaml always emits valid YAML */ }
  for (const key of ["index", "prompt_preset", "prompt_role", "prompt_task", "polish_prompt_preset", "polish_prompt_role", "polish_prompt_task"]) delete context[key];
  const glossary = relevantGlossary(rawText, project.glossary || []);
  if (glossary.length) context.glossary = glossary.map((entry) => `${entry.source} = ${entry.target}`).join("\n");
  else delete context.glossary;
  return stringify(context, { lineWidth: 0 });
}

function characterPrompt(batch: Chapter[], glossary: Project["glossary"]) {
  const raw = batch.map((item) => `### ${item.title}\n${item.source}`).join("\n\n");
  const glossaryText = glossary?.map((item) => `${item.source} = ${item.target}`).join("\n") || "(Chua co glossary)";
  return `# Vai tro
Ban la tro ly bien tap chuyen phan tich nhan vat trong tieu thuyet fantasy Han Quoc.

---

# Nhiem vu
Doc doan van ban goc ben duoi, sau do **trich xuat / cap nhat** thong tin nhan vat.

---

# Van ban goc (raw):
${raw}

---

# Glossary ten nhan vat / thuat ngu (bat buoc dung lam ten header):
${glossaryText}

---

# Du lieu nhan vat hien co:
Doc tep characters.md dinh kem neu co de tranh mau thuan va chi bo sung thong tin moi.

---

# Yeu cau chi tiet

1. **Trich xuat** tat ca nhan vat QUAN TRONG (co thoai, hanh dong, tac dong den plot).
2. **Bo qua** NPC phu khong dang ke, chi xuat hien 1 lan.
3. Voi moi nhan vat, dien day du thong tin theo template ben duoi.
4. Neu nhan vat da co trong "Du lieu hien co", hay **hop nhat va bo sung** (khong xoa du lieu cu, chi cap nhat).
5. Thong tin bang tieng Viet. Ten nhan vat va thuat ngu theo glossary (neu biet).

**QUY TAC DAT TEN HEADER (BAT BUOC):**
- Header \`## Ten nhan vat\` PHAI la **ten day du, chinh thuc theo Glossary**.
- Neu nhan vat da co trong "Du lieu hien co", **giu nguyen ten header do**.
- Khong dung biet danh, danh hieu, hoac ten tat lam header.
- Neu ten khong co trong Glossary, dung ten rieng day du nhat co the tu van ban.

---

# Template cho moi nhan vat (bat buoc):

\`\`\`
## [Ten nhan vat]

### Thong tin co ban
- **Ten goc**: (ten trong nguyen tac Han/Han/Anh)
- **Biet danh / Danh hieu**: (neu co)
- **Gioi tinh**: Nam / Nu / Khong xac dinh
- **Tuoi / Do tuoi uoc luong**:
- **Chung toc / Xuat than**:
- **Dia vi / Chuc vu**:
- **Phe / To chuc**:

### Ghi chu dich thuat
- (Ten goc, cach dich dac biet, luu y khi dich thoai...)
\`\`\`

---

# Dinh dang dau ra
> Bat dau bang dong \`###START###\`
> Ket thuc bang dong \`###END###\`
> O giua: **toan bo** noi dung Markdown theo template tren cho tung nhan vat.
> KHONG them bat ky giai thich hay text nao ngoai phan giua hai marker.`;
}

export function extractCharacterBlock(response: string) {
  const cleaned = response.trim().replace(/^```(?:markdown|md)?\s*/i, "").replace(/\s*```$/, "").replace(/^\\(?=#+\s*(?:(?:CHAR_)?START|(?:CHAR_)?END))/gm, "");
  const start = cleaned.match(/^\s*###\s*(?:CHAR_)?START\s*###\s*$/im);
  const end = cleaned.match(/^\s*###\s*(?:CHAR_)?END\s*###\s*$/im);
  if (start?.index !== undefined && end?.index !== undefined && end.index > start.index + start[0].length) return cleaned.slice(start.index + start[0].length, end.index).trim();
  return /^##\s+\S/m.test(cleaned) ? cleaned : "";
}

function characterBlocks(value: string) {
  return Object.fromEntries(value.split(/\n(?=## )/).map((block) => block.trim()).filter((block) => block.startsWith("## ")).map((block) => [block.split("\n")[0].slice(3).trim(), block]));
}

export function mergeCharacterMarkdown(existing: string, incoming: string) {
  const merged = characterBlocks(existing);
  for (const [name, nextBlockValue] of Object.entries(characterBlocks(incoming))) {
    let nextBlock = nextBlockValue;
    const oldBlock = merged[name];
    if (oldBlock) {
      const newFields = new Set([...nextBlock.matchAll(/^- \*\*(.+?)\*\*\s*:/gm)].map((match) => match[1].trim().toLocaleLowerCase("vi")));
      const preserved = oldBlock.split("\n").filter((line) => { const field = line.match(/^- \*\*(.+?)\*\*\s*:/); return field && !newFields.has(field[1].trim().toLocaleLowerCase("vi")); });
      if (preserved.length) nextBlock = `${nextBlock.trim()}\n\n### Thông tin được bảo toàn\n${preserved.join("\n")}`;
    }
    merged[name] = nextBlock;
  }
  return Object.keys(merged).sort((a, b) => a.localeCompare(b, "vi")).map((name) => merged[name]).join("\n\n---\n\n");
}

export function glossaryImportIndex(saved: number, before: Pick<Chapter, "id" | "source" | "title">[], after: Pick<Chapter, "id" | "source" | "title">[]) {
  const limit = Math.max(0, Math.min(saved, before.length, after.length));
  for (let i = 0; i < limit; i++) {
    if (before[i].id !== after[i].id || before[i].source !== after[i].source || before[i].title !== after[i].title) return i;
  }
  return limit;
}

function glossaryPrompt(batch: Chapter[], existing: Project["glossary"]) {
  const raw = batch.map((item) => `${item.title}\n${item.source}`).join("\n\n");
  const text = raw.toLowerCase();
  const old = existing?.filter(item => item.source.trim() && text.includes(item.source.trim().toLowerCase()))
    .map((item) => `${item.source} = ${item.target}`).join("\n") || "";
  return `Bạn là công cụ xây dựng glossary cho bản dịch tiểu thuyết.

Từ nội dung raw dưới đây, trích xuất thuật ngữ, danh hiệu, xưng hô, tên riêng
và địa danh cần giữ nhất quán. Bỏ qua từ phổ thông và vật dụng đời thường.
Tên riêng ngoại lai phải chuyển về dạng La-tinh gốc nếu nhận diện được.
Thuật ngữ và danh hiệu dịch sang tiếng Việt hiện đại, đúng ngữ cảnh.

Thuật ngữ đã có trong đoạn này (giữ nguyên, chỉ xuất thuật ngữ mới):
${old}

Nội dung raw:
${raw}

Chỉ xuất mỗi dòng theo dạng:
Nguyên văn = Bản dịch

Nếu không có thuật ngữ mới, chỉ ghi NO_NEW_TERMS giữa hai marker.
Bắt đầu bằng ###START### và kết thúc bằng ###END###.
Không thêm Markdown hoặc lời giải thích.`;
}

export function parseGlossaryResponse(response: string) {
  const start = response.indexOf("###START###");
  const end = response.indexOf("###END###", start + 11);
  if (start < 0 || end < 0) throw new Error("AI trả glossary thiếu marker START/END.");
  const body = response.slice(start + 11, end).trim();
  if (body === "NO_NEW_TERMS") return [];
  const terms = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const separator = line.indexOf("=");
    if (separator <= 0) return null;
    const source = line.slice(0, separator).trim();
    const target = line.slice(separator + 1).trim();
    return source && target ? { source, target } : null;
  }).filter((item): item is { source: string; target: string } => Boolean(item));
  if (!terms.length) throw new Error("Glossary trống hoặc sai định dạng. Tiến độ quét chưa thay đổi.");
  return terms;
}

const CHARACTER_HEADER = "# Hồ Sơ Nhân Vật\n\n> File được tạo tự động. Bạn có thể chỉnh sửa trực tiếp; lần phân tích sau sẽ đọc và bổ sung dữ liệu hiện có.\n\n---\n\n";

interface PendingChapterImport {
  fileName: string;
  imported: ImportedNovel;
  preview: ChapterImportPreview;
  conflict: "skip" | "overwrite";
}

interface ManualTranslationDraft {
  prompt: string;
  result: string;
}

export function App() {
  const workspace = useWorkspacePreferences();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem("aiko-web-sidebar") === "compact"; }
    catch { return false; }
  });
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("aiko-web-recent") || "[]");
      return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
    } catch { return []; }
  });
  useEffect(() => {
    if (projectId) setRecent(ids => [projectId, ...ids.filter(id => id !== projectId)].slice(0, 50));
  }, [projectId]);
  useEffect(() => {
    try {
      localStorage.setItem("aiko-web-recent", JSON.stringify(recent));
      localStorage.setItem("aiko-web-sidebar", compact ? "compact" : "full");
    } catch { /* Preferences are optional. */ }
  }, [recent, compact]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [view, setView] = useState<WorkspaceView>("translate");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  function editSetting<T>(setter: (value: T) => void) {
    return (value: T) => { setter(value); setRevision(n => n + 1); };
  }
  const [openrouterKey, setOpenrouterKey] = useState("");
  const [deepseekKey, setDeepseekKey] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<AiTaskKind | "translate-all" | "characters" | "context" | null>(null);
  const [streamStatus, setStreamStatus] = useState<{ chapterId: string; stage: "translate" | "polish"; line: number | null } | null>(null);
  const [importingNovel, setImportingNovel] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [chapterImport, setChapterImport] = useState<PendingChapterImport | null>(null);
  const [manualTranslation, setManualTranslation] = useState<ManualTranslationDraft | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const projectMenu = useRef<HTMLDialogElement>(null);
  const backupImportRef = useRef<HTMLInputElement>(null);
  const novelImportRef = useRef<HTMLInputElement>(null);
  const chapterImportRef = useRef<HTMLInputElement>(null);

  const project = projects.find((item) => item.id === projectId);
  const chapter = chapters.find((item) => item.id === chapterId);

  const refreshProjects = useCallback(async (preferredId?: string) => {
    const items = await db.projects.orderBy("updatedAt").reverse().toArray();
    setProjects(items);
    setProjectId(preferredId || "");
    setView("translate");
  }, []);

  useEffect(() => {
    void (async () => {
      const saved = await db.settings.get("app");
      const legacyTask = saved ? {
        model: saved.model,
        maxOutputTokens: saved.maxOutputTokens,
        systemInstruction: "",
      } : DEFAULT_TASKS.translate;
      const tasks = Object.fromEntries((Object.keys(DEFAULT_TASKS) as ConfigTask[]).map((kind) => [
        kind,
        { ...DEFAULT_TASKS[kind], inherit: !saved, ...(kind === "translate" ? legacyTask : {}), ...saved?.tasks?.[kind] },
      ])) as Record<ConfigTask, AiTaskSettings>;
      const next = { ...DEFAULT_SETTINGS, ...saved, tasks };
      if (saved && !saved.tasks?.glossary && tasks.translate.model && tasks.translate.model !== "none")
        tasks.glossary.model = tasks.translate.model;
      setSettings(next);
      setOpenrouterKey(next.rememberApiKey ? next.openrouterKey || "" : sessionStorage.getItem("openrouter-api-key") || "");
      setDeepseekKey(next.rememberApiKey ? next.deepseekKey || "" : sessionStorage.getItem("deepseek-api-key") || "");
      setApiKey(next.rememberApiKey ? next.apiKey || "" : sessionStorage.getItem("gemini-api-key") || "");
      await refreshProjects();
      setReady(true);
    })().catch((reason) => setError(reason instanceof Error ? reason.message : "Không thể mở dữ liệu cục bộ."));
  }, [refreshProjects]);

  useEffect(() => {
    if (!projectId) {
      setChapters([]);
      setAssets([]);
      setChapterId("");
      return;
    }
    void Promise.all([
      db.chapters.where("projectId").equals(projectId).sortBy("order"),
      db.assets.where("projectId").equals(projectId).toArray(),
    ]).then(([items, storedAssets]) => {
      setChapters(items);
      setAssets(storedAssets);
      setChapterId((current) => items.some((item) => item.id === current) ? current : resumeChapterId(items));
    });
  }, [projectId]);

  useEffect(() => {
    if (!deleteModalOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDeleteModalOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [deleteModalOpen]);

  function showStart() {
    setNotice("");
    setError("");
    setProjectId("");
  }

  async function createProject() {
    const stamp = now();
    const item: Project = {
      id: crypto.randomUUID(),
      name: `Dự án ${projects.length + 1}`,
      sourceLanguage: "Tiếng Hàn",
      targetLanguage: "Tiếng Việt",
      characters: "",
      contextV1: "index: []\nstyle_notes: []\nglossary: []",
      createdAt: stamp,
      updatedAt: stamp,
    };
    await db.projects.add(item);
    await refreshProjects(item.id);
    setView("translate");
    setNotice("Đã tạo dự án. Dữ liệu đang được lưu trong trình duyệt này.");
  }

  async function updateProject(fields: Partial<Project>) {
    if (!project) return;
    const updated = { ...project, ...fields, updatedAt: now() };
    setProjects((items) => items.map((item) => item.id === updated.id ? updated : item));
    await db.projects.put(updated);
  }

  async function confirmDeleteProject() {
    if (!project) return;
    const deletedName = project.name;
    await deleteProject(project.id);
    setDeleteModalOpen(false);
    setChapters([]);
    setAssets([]);
    setChapterId("");
    await refreshProjects();
    setView("translate");
    setNotice(`Đã xóa truyện “${deletedName}” cùng toàn bộ chương và ảnh.`);
  }

  async function createChapter() {
    if (!project) return;
    const item: Chapter = {
      id: crypto.randomUUID(),
      projectId: project.id,
      title: `Chương ${chapters.length + 1}`,
      source: "",
      translation: "",
      order: chapters.length + 1,
      updatedAt: now(),
    };
    await db.chapters.add(item);
    setChapters((items) => [...items, item]);
    setChapterId(item.id);
  }

  async function updateChapter(fields: Partial<Chapter>) {
    if (!chapter) return;
    const updated = { ...chapter, ...fields, updatedAt: now() };
    setChapters((items) => items.map((item) => item.id === updated.id ? updated : item));
    await db.chapters.put(updated);
  }

  async function runTask(kind: AiTaskKind | "characters" | "context") {
    if (!project || !chapter?.source.trim()) {
      setError("Hãy chọn dự án và nhập nội dung chương nguồn trước.");
      return;
    }
    if (!readyFor(kind === "context" ? "translate" : kind)) return;
    if ((kind === "polish" || kind === "review") && !chapter.translation.trim()) {
      setError("Chương cần có bản dịch trước khi hiệu đính hoặc review.");
      return;
    }
    if (kind === "translate") {
      await translateSelectedChapter();
      return;
    }
    setBusy(kind);
    setError("");
    setNotice("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const projectContext = translationContextYaml(project, `${chapter.title}\n${chapter.source}\n${chapters[chapters.findIndex((item) => item.id === chapter.id) + 1]?.source || ""}`);
      const prompt = kind === "polish"
          ? polishPrompt(chapter.source, chapter.translation, projectContext, project.polishPromptRole, project.polishPromptTask)
          : kind === "pronouns"
            ? pronounsPrompt(chapter.source, chapter.translation, project.pronouns || "")
            : kind === "review"
              ? reviewPrompt({ chapterId: chapter.localFileName?.replace(/\.md$/i, "") || chapter.id, chapterNumber: chapter.order, rawTitle: chapter.title, source: chapter.source, translatedTitle: chapter.translatedTitle || chapter.title, translation: chapter.translation, context: projectContext })
              : kind === "characters"
                ? charactersPrompt(chapter.source)
                : contextPrompt(chapter.source, projectContext);
      const taskKind: ConfigTask = kind === "context" ? "translate" : kind;
      const taskSettings = resolveTask(settings, taskKind);
      let result: string;
      if (kind === "polish") {
        const original = chapter.translation;
        let streamed = "";
        let renderedLines = 0;
        result = await requestAI(0, {
          ...taskSettings,
          ...prompt,
          document: project.characters.trim() ? { name: "characters.md", mimeType: "text/markdown", content: project.characters } : undefined,
          systemInstruction: taskSettings.systemInstruction.trim() || prompt.systemInstruction,
          signal: controller.signal,
          onText: (delta) => {
            streamed += delta;
            const incoming = streamed.split("\n");
            const ready = Math.max(0, incoming.length - 1);
            if (ready <= renderedLines) return;
            renderedLines = ready;
            const next = original.split("\n");
            for (let line = 0; line < ready; line += 1) next[line] = incoming[line];
            showStreamedChapter(chapter.id, { translation: next.join("\n") }, "polish", ready - 1);
          },
        }, () => {
          streamed = "";
          renderedLines = 0;
          showStreamedChapter(chapter.id, { translation: original }, "polish", null);
        });
        showStreamedChapter(chapter.id, { translation: result }, "polish", Math.max(0, result.split("\n").length - 1));
      } else result = await requestAI(0, {
          ...taskSettings,
          ...prompt,
          document: project.characters.trim() ? { name: "characters.md", mimeType: "text/markdown", content: project.characters } : undefined,
          systemInstruction: taskSettings.systemInstruction.trim() || prompt.systemInstruction,
          signal: controller.signal,
        });
      if (kind === "polish") await updateChapter({ translation: result });
      if (kind === "pronouns") await updateProject({ pronouns: result });
      if (kind === "review") {
        const parsed = parseReviewResponse(result);
        const review = reviewResultText(parsed);
        await updateChapter({ review, localReviewText: review, localReviewData: { chapter_number: chapter.order, score: parsed.overall_score, issue_count: parsed.issues.length, gender_ok: parsed.gender_ok, address_ok: parsed.address_ok, issues: parsed.issues, summary: parsed.summary } });
      }
      if (kind === "characters") await updateProject({ characters: result });
      if (kind === "context") await updateProject({ contextV1: result.replace(/^```(?:yaml)?\s*|\s*```$/g, "") });
      const messages: Record<typeof kind, string> = {
        polish: "Đã hiệu đính và cập nhật bản dịch.",
        pronouns: "Đã cập nhật xưng hô dự án.", review: "Đã lưu review của chương.",
        characters: "Đã cập nhật hồ sơ nhân vật.", context: "Đã cập nhật Context V1.",
      };
      setNotice(messages[kind]);
    } catch (reason) {
      if (kind === "polish") setChapters((items) => items.map((item) => item.id === chapter.id ? chapter : item));
      if (reason instanceof DOMException && reason.name === "AbortError") setNotice("Đã dừng tác vụ.");
      else setError(reason instanceof Error ? reason.message : "Tác vụ thất bại.");
    } finally {
      abortRef.current = null;
      setStreamStatus(null);
      setBusy(null);
    }
  }

  function keysFor(provider: Provider) {
    return parseApiKeys(provider === "openrouter" ? openrouterKey : provider === "deepseek" ? deepseekKey : apiKey);
  }

  function readyFor(kind: ConfigTask) {
    const stages: ConfigTask[] = [kind];
    if (kind === "translate") stages.push(...(["polish", "pronouns", "review"] as const).filter(taskEnabled));
    for (const stage of stages) {
      const { provider, model } = resolveTask(settings, stage);
      if (provider === "openrouter" && !isFreeRouterId(model)) {
        setView("settings");
        setError(labels[stage] + " cần model OpenRouter có đuôi :free hoặc openrouter/free.");
        return false;
      }
      if (!model || model.toLowerCase() === "none" || !keysFor(provider).length) {
        setView("settings");
        setError(labels[stage] + " cần model và API key " + providers[provider] + " trong Thiết lập.");
        return false;
      }
    }
    return true;
  }

  async function requestAI(startIndex: number, options: Omit<GenerateOptions, "apiKey"> & { onText?: (text: string) => void }, onAttempt?: () => void) {
    const provider = options.provider ?? "gemini";
    const keys = keysFor(provider);
    if (!keys.length) throw new Error("Thiếu API key " + providers[provider]);
    let keyIndex = startIndex % keys.length;
    for (let retry = 0; ; retry++) {
      try {
        return await sendAIRequest({ ...options, apiKey: keys[keyIndex] }, settings.geminiStreaming, onAttempt);
      } catch (reason) {
        if (!(reason instanceof GeminiRequestError)) throw reason;
        const action = geminiRetryAction(reason.status);
        const rotate = action === "rotate-key";
        if (action === "fail" || retry >= Math.max(2, keys.length - 1)
            || (rotate && reason.status !== 429 && retry + 1 >= keys.length)) throw reason;
        if (rotate) keyIndex = (keyIndex + 1) % keys.length;
        const wait = Math.min(5 * (retry + 1), 60);
        setNotice(providers[provider] + " lỗi " + reason.status + (rotate && keys.length > 1 ? ", đổi API key" : "") + ", thử lại sau " + wait + "s…");
        await waitForRetry(wait * 1000, options.signal);
      }
    }
  }

  function waitForRetry(milliseconds: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException("Đã dừng tác vụ.", "AbortError"));
      const timeout = window.setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, milliseconds);
      const abort = () => { window.clearTimeout(timeout); reject(new DOMException("Đã dừng tác vụ.", "AbortError")); };
      signal?.addEventListener("abort", abort, { once: true });
    });
  }

  function showStreamedChapter(chapterId: string, fields: Partial<Chapter>, stage: "translate" | "polish", line: number | null) {
    setChapters((items) => items.map((item) => item.id === chapterId ? { ...item, ...fields } : item));
    setStreamStatus({ chapterId, stage, line });
  }

  function taskEnabled(kind: AiTaskKind) {
    const model = (resolveTask(settings, kind)).model.trim().toLowerCase();
    return model !== "" && model !== "none";
  }

  function contextForChapter(item: Chapter, itemIndex: number) {
    return project ? translationContextYaml(project, `${item.title}\n${item.source}\n${chapters[itemIndex + 1]?.source || ""}`) : "";
  }

  function previousChapterContext(itemIndex: number, chapterState: Chapter[]) {
    return chapterState.slice(Math.max(0, itemIndex - 3), itemIndex).filter((item) => item.translation.trim()).map((item) => `${item.translatedTitle || item.title}\n${item.translation}`).join("\n\n\n\n\n");
  }

  function openManualTranslation() {
    if (!project || !chapter?.source.trim()) return;
    const itemIndex = chapters.findIndex((item) => item.id === chapter.id);
    const request = translationPrompt({
      title: chapter.title,
      source: chapter.source,
      context: contextForChapter(chapter, itemIndex),
      pronouns: project.pronouns || "",
      previousChapters: previousChapterContext(itemIndex, chapters),
      from: project.sourceLanguage,
      to: project.targetLanguage,
      role: project.promptRole,
      task: project.promptTask,
    });
    const customSystem = (resolveTask(settings, "translate")).systemInstruction.trim();
    setManualTranslation({ prompt: [customSystem, request.prompt].filter(Boolean).join("\n\n"), result: "" });
  }

  async function applyManualTranslation() {
    if (!manualTranslation) return;
    try {
      const translated = parseTranslationResponse(manualTranslation.result);
      await updateChapter({ translatedTitle: translated.title, translation: translated.content });
      setManualTranslation(null);
      setNotice("Đã lưu kết quả dịch thủ công.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể đọc kết quả dịch thủ công.");
    }
  }

  async function translateChapterPipeline(item: Chapter, itemIndex: number, chapterState: Chapter[], keyOffset: number, signal: AbortSignal, pronounMemory: string) {
    if (!project) throw new Error("Không tìm thấy dự án.");
    const translateSettings = resolveTask(settings, "translate");
    const context = contextForChapter(item, itemIndex);
    const prompt = translationPrompt({
      title: item.title,
      source: item.source,
      context,
      pronouns: pronounMemory,
      previousChapters: previousChapterContext(itemIndex, chapterState),
      from: project.sourceLanguage,
      to: project.targetLanguage,
      role: project.promptRole,
      task: project.promptTask,
    });
    let translated: { title: string; content: string } | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let streamFrame: number | null = null;
      try {
        let streamed = "";
        let pending: ReturnType<typeof parseTranslationStream> = null;
        const renderPending = () => {
          streamFrame = null;
          if (!pending) return;
          const partial = pending;
          pending = null;
          const line = partial.content ? partial.content.split("\n").length - 1 : null;
          showStreamedChapter(item.id, { translatedTitle: partial.title || item.title, translation: partial.content }, "translate", line);
        };
        const response = await requestAI(keyOffset + attempt, {
          ...translateSettings,
          ...prompt,
          document: project.characters.trim() ? { name: "characters.md", mimeType: "text/markdown", content: project.characters } : undefined,
          systemInstruction: translateSettings.systemInstruction.trim() || prompt.systemInstruction,
          signal,
          onText: (delta) => {
            streamed += delta;
            const partial = parseTranslationStream(streamed);
            if (!partial) return;
            pending = partial;
            if (streamFrame === null) streamFrame = window.requestAnimationFrame(renderPending);
          },
        }, () => {
          if (streamFrame !== null) window.cancelAnimationFrame(streamFrame);
          streamed = "";
          streamFrame = null;
          pending = null;
          showStreamedChapter(item.id, { translatedTitle: item.title, translation: "" }, "translate", null);
        });
        translated = parseTranslationResponse(response);
        showStreamedChapter(item.id, { translatedTitle: translated.title, translation: translated.content }, "translate", Math.max(0, translated.content.split("\n").length - 1));
        break;
      } catch (reason) {
        lastError = reason;
        if (reason instanceof GeminiRequestError || signal.aborted) throw reason;
      } finally {
        if (streamFrame !== null) window.cancelAnimationFrame(streamFrame);
      }
    }
    if (!translated) throw lastError || new Error("Không thể dịch chương sau 3 lần thử.");

    const polishSettings = resolveTask(settings, "polish");
    let previousTranslation = item.translation;
    return finishTranslation(item, translated, pronounMemory, {
      signal,
      save: async (chapter, pronouns) => {
        await db.transaction("rw", db.chapters, db.projects, async () => {
          const current = await db.chapters.get(chapter.id);
          if (!current) throw new Error("Không tìm thấy chương.");
          if (current.source !== item.source || current.translation !== previousTranslation) {
            throw new Error("Nội dung đã thay đổi trong lúc dịch. Đã giữ bản chỉnh sửa.");
          }
          const { translation, translatedTitle, review, localReviewText, localReviewData, updatedAt } = chapter;
          await db.chapters.update(chapter.id, { translation, translatedTitle, review, localReviewText, localReviewData, updatedAt });
          const fields = pronouns === undefined ? {} : { pronouns };
          if (!await db.projects.update(project.id, { ...fields, updatedAt: chapter.updatedAt })) throw new Error("Không tìm thấy dự án.");
        });
        previousTranslation = chapter.translation;
        setChapters(items => items.map(current => current.id === chapter.id ? chapter : current));
        if (pronouns !== undefined) setProjects(items => items.map(current => current.id === project.id ? { ...current, pronouns } : current));
      },
      polish: taskEnabled("polish") ? async content => {
        const polish = polishPrompt(item.source, content, context, project.polishPromptRole, project.polishPromptTask);
        const original = content;
        let streamed = "";
        let renderedLines = 0;
        content = await requestAI(keyOffset + 1, { ...polishSettings, ...polish, systemInstruction: polishSettings.systemInstruction.trim() || polish.systemInstruction, document: project.characters.trim() ? { name: "characters.md", mimeType: "text/markdown", content: project.characters } : undefined, signal, onText: (delta) => {
          streamed += delta;
          const incoming = streamed.split("\n");
          const ready = Math.max(0, incoming.length - 1);
          if (ready <= renderedLines) return;
          renderedLines = ready;
          const next = original.split("\n");
          for (let line = 0; line < ready; line += 1) next[line] = incoming[line];
          showStreamedChapter(item.id, { translation: next.join("\n") }, "polish", ready - 1);
        } }, () => {
          streamed = "";
          renderedLines = 0;
          showStreamedChapter(item.id, { translation: original }, "polish", null);
        });
        showStreamedChapter(item.id, { translation: content }, "polish", Math.max(0, content.split("\n").length - 1));
        return content;
      } : undefined,
      repair: (content, attempt) => requestAI(keyOffset + attempt + 2, { ...polishSettings, systemInstruction: "Bạn sửa bản dịch còn sót chữ Hán, Nhật hoặc Hàn. Dịch hết phần còn sót sang tiếng Việt, giữ nguyên đầy đủ nội dung, Markdown ảnh và dấu hội thoại. Chỉ trả về bản dịch hoàn chỉnh.", prompt: `# Nguyên tác\n${item.source}\n\n# Bản dịch còn sót chữ ngoại ngữ\n${content}`, signal }),
      pronouns: taskEnabled("pronouns") ? async content => {
        const pronounSettings = resolveTask(settings, "pronouns");
        const pronoun = pronounsPrompt(item.source, content, pronounMemory);
        return requestAI(keyOffset + 2, { ...pronounSettings, ...pronoun, systemInstruction: pronounSettings.systemInstruction.trim() || pronoun.systemInstruction, signal });
      } : undefined,
      review: taskEnabled("review") ? async content => {
        const reviewSettings = resolveTask(settings, "review");
        const reviewRequest = reviewPrompt({ chapterId: item.localFileName?.replace(/\.md$/i, "") || item.id, chapterNumber: item.order, rawTitle: item.title, source: item.source, translatedTitle: translated.title, translation: content, context });
        const response = await requestAI(keyOffset + 3, { ...reviewSettings, ...reviewRequest, systemInstruction: reviewSettings.systemInstruction.trim() || reviewRequest.systemInstruction, signal });
        const parsed = parseReviewResponse(response);
        const review = reviewResultText(parsed);
        const localReviewData = { chapter_number: item.order, score: parsed.overall_score, issue_count: parsed.issues.length, gender_ok: parsed.gender_ok, address_ok: parsed.address_ok, issues: parsed.issues, summary: parsed.summary };
        return { review, localReviewText: review, localReviewData };
      } : undefined,
    });
  }

  async function restoreSavedChapter(id: string) {
    const saved = await db.chapters.get(id);
    if (saved) setChapters(items => items.map(item => item.id === id ? saved : item));
  }

  async function translateSelectedChapter() {
    if (!chapter) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy("translate");
    setError("");
    setNotice(`Đang chạy pipeline: ${chapter.title}`);
    try {
      const index = chapters.findIndex((item) => item.id === chapter.id);
      const result = await translateChapterPipeline(chapter, index, chapters, 0, controller.signal, project?.pronouns || "");
      setNotice(result.needsCheck
        ? "Đã lưu bản dịch. Cần kiểm tra ký tự Hán, Nhật hoặc Hàn còn sót."
        : "Đã lưu bản dịch và hoàn tất các tác vụ đã bật.");
    } catch (reason) {
      await restoreSavedChapter(chapter.id);
      if (reason instanceof DOMException && reason.name === "AbortError") setNotice("Đã dừng tác vụ.");
      else setError(reason instanceof Error ? reason.message : "Pipeline dịch thất bại.");
    } finally {
      abortRef.current = null;
      setStreamStatus(null);
      setBusy(null);
    }
  }

  async function analyzeCharacters() {
    if (!project || !chapters.length) return;
    if (!readyFor("characters")) return;
    const savedIndex = Math.min(project.characterIndex || 0, chapters.length);
    const startIndex = savedIndex >= chapters.length ? 0 : savedIndex;
    const batchSize = Math.min(100, Math.max(1, Math.trunc(project.characterBatchSize || 10)));
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy("characters");
    setError("");
    let body = Object.values(characterBlocks(project.characters)).join("\n\n---\n\n");
    try {
      for (let offset = startIndex; offset < chapters.length; offset += batchSize) {
        const segment = chapters.slice(offset, offset + batchSize);
        const batch = segment.filter((item) => item.source.trim());
        if (!batch.length) continue;
        setNotice(`Hồ sơ nhân vật: chương ${offset + 1}-${offset + batch.length}/${chapters.length}`);
        const prompt = characterPrompt(batch, project.glossary);
        let block = "";
        let lastError: unknown;
        for (let attempt = 0; attempt < 3 && !block; attempt += 1) {
          try {
            const response = await requestAI(attempt, { ...resolveTask(settings, "characters"), prompt: attempt ? `${prompt}\n\nLƯU Ý SỬA OUTPUT: Trả ít nhất một header \`## Tên nhân vật\` giữa \`###START###\` và \`###END###\`.` : prompt, document: body.trim() ? { name: "characters.md", mimeType: "text/markdown", content: `${CHARACTER_HEADER}${body}` } : undefined, signal: controller.signal });
            block = extractCharacterBlock(response);
            if (!Object.keys(characterBlocks(block)).length) block = "";
          } catch (reason) { lastError = reason; if (reason instanceof DOMException && reason.name === "AbortError") throw reason; }
        }
        if (!block) throw lastError || new Error("AI trả hồ sơ nhân vật sai marker sau 3 lần; tiến độ chưa được tăng.");
        body = mergeCharacterMarkdown(body, block);
        const characterIndex = Math.min(offset + segment.length, chapters.length);
        const characters = CHARACTER_HEADER + body;
        await db.projects.update(project.id, { characters, characterIndex, updatedAt: now() });
        setProjects((items) => items.map((item) => item.id === project.id ? { ...item, characters, characterIndex, updatedAt: now() } : item));
      }
      setNotice(`Đã cập nhật hồ sơ nhân vật từ ${chapters.length - startIndex} chương.`);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") setNotice("Đã dừng phân tích nhân vật; tiến độ các batch hoàn tất đã được lưu.");
      else setError(reason instanceof Error ? reason.message : "Phân tích nhân vật thất bại.");
    } finally { abortRef.current = null; setBusy(null); }
  }

  async function analyzeGlossary() {
    if (!project || !chapters.length) return;
    if (!readyFor("glossary")) return;
    const savedIndex = Math.min(project.glossaryIndex || 0, chapters.length);
    const startIndex = savedIndex >= chapters.length ? 0 : savedIndex;
    const batchSize = Math.min(100, Math.max(1, Math.trunc(project.glossaryBatchSize || 30)));
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy("context");
    setError("");
    let glossary = [...(project.glossary || [])];
    let scanned = 0, added = 0;
    try {
      for (let offset = startIndex; offset < chapters.length; offset += batchSize) {
        const segment = chapters.slice(offset, offset + batchSize);
        const batch = segment.filter((item) => item.source.trim());
        if (!batch.length) throw new Error(`Chưa có bản gốc từ chương ${offset + 1} đến ${offset + segment.length}. Hãy nhập nội dung trước khi quét.`);
        setNotice(`Glossary: chương ${offset + 1}-${offset + segment.length}/${chapters.length}`);
        const prompt = glossaryPrompt(batch, glossary);
        let incoming: ReturnType<typeof parseGlossaryResponse> | undefined;
        let lastError: unknown;
        for (let attempt = 0; attempt < 3 && !incoming; attempt += 1) {
          try {
            const response = await requestAI(attempt, { ...resolveTask(settings, "glossary"), prompt, signal: controller.signal });
            incoming = parseGlossaryResponse(response);
          } catch (reason) { lastError = reason; if (reason instanceof DOMException && reason.name === "AbortError") throw reason; }
        }
        if (!incoming) throw lastError || new Error("AI không trả về glossary hợp lệ sau 3 lần; tiến độ chưa được tăng.");
        const glossaryIndex = Math.min(offset + segment.length, chapters.length);
        await db.transaction("rw", db.projects, async () => {
          const latest = await db.projects.get(project.id);
          if (!latest) throw new Error("Không tìm thấy dự án.");
          glossary = [...(latest.glossary || [])];
          const known = new Set(glossary.map(item => item.source.trim()));
          for (const term of incoming) {
            if (known.has(term.source)) continue;
            glossary.push({ id: crypto.randomUUID(), ...term });
            known.add(term.source);
            added++;
          }
          await db.projects.update(project.id, { glossary, glossaryIndex, updatedAt: now() });
        });
        scanned += batch.length;
        setProjects((items) => items.map((item) => item.id === project.id ? { ...item, glossary, glossaryIndex, updatedAt: now() } : item));
      }
      setNotice(`Đã quét ${scanned} chương. ${added ? `Đã thêm ${added} thuật ngữ mới.` : "Không có thuật ngữ mới."}`);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") setNotice("Đã dừng tạo glossary; tiến độ các batch hoàn tất đã được lưu.");
      else setError(reason instanceof Error ? reason.message : "Tạo glossary thất bại.");
    } finally { abortRef.current = null; setBusy(null); }
  }

  async function translateToEnd() {
    if (!project || !chapter) return;
    if (!readyFor("translate")) return;
    const startIndex = chapters.findIndex((item) => item.id === chapter.id);
    const queue = chapters.slice(Math.max(0, startIndex)).filter((item) => item.source.trim() && !item.translation.trim());
    if (!queue.length) {
      setNotice("Không còn chương chưa dịch từ vị trí hiện tại.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy("translate-all");
    setError("");
    let activeItem: Chapter | null = null;
    const needsCheck: number[] = [];
    try {
      let workingChapters = [...chapters];
      let pronounMemory = project.pronouns || "";
      for (let index = 0; index < queue.length; index += 1) {
        const item = queue[index];
        activeItem = item;
        setChapterId(item.id);
        setNotice(`Pipeline ${index + 1}/${queue.length}: ${item.title}`);
        const itemIndex = workingChapters.findIndex((current) => current.id === item.id);
        const result = await translateChapterPipeline(item, itemIndex, workingChapters, index, controller.signal, pronounMemory);
        if (result.needsCheck) needsCheck.push(item.order);
        pronounMemory = result.pronouns;
        workingChapters = workingChapters.map((current) => current.id === result.chapter.id ? result.chapter : current);
      }
      const warning = needsCheck.length ? " Kiểm tra ký tự Hán, Nhật hoặc Hàn ở chương " + needsCheck.join(", ") + "." : "";
      setNotice("Đã lưu " + queue.length + " chương." + warning);
    } catch (reason) {
      if (activeItem) await restoreSavedChapter(activeItem.id);
      if (reason instanceof DOMException && reason.name === "AbortError") setNotice("Đã dừng dịch đến hết sau chương vừa hoàn thành.");
      else setError(reason instanceof Error ? reason.message : "Dịch đến hết thất bại.");
    } finally {
      abortRef.current = null;
      setStreamStatus(null);
      setBusy(null);
    }
  }

  async function saveSettings() {
    const stored: AppSettings = {
      ...settings,
      openrouterKey: settings.rememberApiKey ? openrouterKey.trim() : undefined,
      deepseekKey: settings.rememberApiKey ? deepseekKey.trim() : undefined,
      apiKey: settings.rememberApiKey ? apiKey.trim() : undefined,
    };
    if (saving) return;
    setSaving(true);
    try {
      await db.settings.put(stored);
      for (const [provider, keys] of Object.entries({ gemini: apiKey, deepseek: deepseekKey, openrouter: openrouterKey })) {
        const key = provider + "-api-key";
        if (settings.rememberApiKey) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, keys.trim());
      }
      setSavedRevision(revision);
    } catch {
      setError("Không lưu được thiết lập. Hãy kiểm tra quyền lưu trữ của trình duyệt.");
    } finally {
      setSaving(false);
    }
  }

  async function handleExport() {
    if (!project) return;
    const data = await exportLocalProject(project, chapters, assets);
    const blob = new Blob([data.buffer as ArrayBuffer], { type: "application/zip" });
    downloadBlob(`${project.name.replace(/[^\p{L}\p{N}._-]+/gu, "-")}.zip`, blob);
    setNotice("Đã xuất ZIP tương thích cấu trúc app local.");
  }

  async function handleImport(file?: File) {
    if (!file) return;
    try {
      if (!file.name.toLocaleLowerCase().endsWith(".zip")) throw new Error("Chỉ hỗ trợ bản sao ZIP của app local.");
      const archive = await importLocalProject(await file.arrayBuffer());
      const duplicate = projects.some((item) => item.name.toLocaleLowerCase("vi") === archive.project.name.toLocaleLowerCase("vi"));
      if (duplicate) archive.project.name = `${archive.project.name} (khôi phục)`;
      await db.transaction("rw", db.projects, db.chapters, db.assets, async () => {
        await db.projects.add(archive.project);
        if (archive.chapters.length) await db.chapters.bulkAdd(archive.chapters);
        if (archive.assets.length) await db.assets.bulkAdd(archive.assets);
      });
      const id = archive.project.id;
      await refreshProjects(id);
      setNotice("Đã khôi phục truyện cùng raw, translated, ảnh và bộ nhớ dự án.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tệp sao lưu không hợp lệ.");
    }
  }

  async function handleNovelImport(file?: File) {
    if (!file) return;
    setImportingNovel(true);
    setError("");
    setNotice("");
    try {
      const imported = await parseNovelFile(file);
      const stamp = now();
      const importedProject: Project = {
        id: crypto.randomUUID(),
        name: imported.name,
        sourceLanguage: "Tự động nhận diện",
        targetLanguage: "Tiếng Việt",
        characters: "",
        contextV1: "index: []\nstyle_notes: []\nglossary: []",
        createdAt: stamp,
        updatedAt: stamp,
      };
      const importedChapters: Chapter[] = imported.chapters.map((item, index) => ({
        id: crypto.randomUUID(),
        projectId: importedProject.id,
        title: item.title,
        source: item.source,
        translation: "",
        order: index + 1,
        updatedAt: stamp,
      }));
      const importedAssets: ProjectAsset[] = imported.assets.map((asset) => ({ ...asset, projectId: importedProject.id }));
      await db.transaction("rw", db.projects, db.chapters, db.assets, async () => {
        await db.projects.add(importedProject);
        await db.chapters.bulkAdd(importedChapters);
        if (importedAssets.length) await db.assets.bulkAdd(importedAssets);
      });
      await refreshProjects(importedProject.id);
      setView("translate");
      setNotice(`Đã nhập ${importedChapters.length} chương và ${importedAssets.length} ảnh từ ${file.name}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể nhập tệp truyện.");
    } finally {
      setImportingNovel(false);
      if (novelImportRef.current) novelImportRef.current.value = "";
    }
  }

  async function handleChapterImport(file?: File) {
    if (!file || !project) return;
    setImportingNovel(true);
    setError("");
    setNotice("");
    try {
      const imported = await parseNovelFile(file);
      const preview = createChapterImportPreview(
        imported.chapters,
        chapters.map((item) => ({ title: item.title, source: item.source })),
      );
      setChapterImport({ fileName: file.name, imported, preview, conflict: "skip" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể phân tích tệp chương mới.");
    } finally {
      setImportingNovel(false);
      if (chapterImportRef.current) chapterImportRef.current.value = "";
    }
  }

  async function confirmChapterImport() {
    if (!project || !chapterImport) return;
    const { imported, preview, conflict } = chapterImport;
    const selected = preview.chapters.filter((item) => item.selected && item.sourceIndex >= preview.sourceFrom && item.sourceIndex <= preview.sourceTo);
    if (!selected.length) {
      setError("Hãy chọn ít nhất một chương để nhập.");
      return;
    }
    const stamp = now();
    const next = [...chapters];
    const changed: Chapter[] = [];
    let importedCount = 0;
    let skipped = 0;
    let overwritten = 0;
    for (const source of selected) {
      const targetIndex = preview.targetStart + source.sourceIndex - preview.sourceFrom;
      const existing = next[targetIndex];
      if (existing && conflict === "skip") {
        skipped += 1;
        continue;
      }
      if (existing) {
        const updated = { ...existing, title: source.title, source: source.source, updatedAt: stamp };
        next[targetIndex] = updated;
        changed.push(updated);
        overwritten += 1;
      } else {
        const item: Chapter = { id: crypto.randomUUID(), projectId: project.id, title: source.title, source: source.source, translation: "", order: targetIndex + 1, updatedAt: stamp };
        next.push(item);
        changed.push(item);
        importedCount += 1;
      }
    }
    next.sort((left, right) => left.order - right.order).forEach((item, index) => { item.order = index + 1; });
    const glossaryIndex = glossaryImportIndex(project.glossaryIndex || 0, chapters, next);
    const referencedAssets = new Set(selected.flatMap((item) => [...item.source.matchAll(/asset:\/\/([\w-]+)/g)].map((match) => match[1])));
    const importedAssets: ProjectAsset[] = imported.assets.filter((asset) => referencedAssets.has(asset.id)).map((asset) => ({ ...asset, projectId: project.id }));
    await db.transaction("rw", db.projects, db.chapters, db.assets, async () => {
      if (changed.length) await db.chapters.bulkPut(changed);
      await Promise.all(next.map((item) => db.chapters.update(item.id, { order: item.order })));
      if (importedAssets.length) await db.assets.bulkPut(importedAssets);
      await db.projects.update(project.id, { glossaryIndex, updatedAt: stamp });
    });
    setProjects(items => items.map(item => item.id === project.id ? { ...item, glossaryIndex, updatedAt: stamp } : item));
    setChapters(next);
    setAssets((items) => [...items.filter((item) => !referencedAssets.has(item.id)), ...importedAssets]);
    if (changed[0]) setChapterId(changed[0].id);
    setChapterImport(null);
    setNotice(`Đã thêm ${importedCount} chương${overwritten ? `, cập nhật ${overwritten} chương` : ""}${skipped ? `, bỏ qua ${skipped} chương trùng` : ""}.`);
  }

  if (!ready) return <div className="boot-state">Đang mở studio cục bộ...</div>;

  return (
    <WorkspaceContext.Provider value={workspace}>
    <main style={workspaceStyle(workspace.prefs)} className={!project ? "app-shell welcome" : compact ? "app-shell compact-nav" : "app-shell"}>
      <aside className="sidebar">
        <div className="brand">
          <button disabled={!!busy} title="Trang bắt đầu" aria-label="Trang bắt đầu" onClick={showStart}>
            <img src="/aiko-logo-256.png" alt="" /><strong>Aiko Translator</strong>
          </button>
          <button className="collapse-nav" title={compact ? "Mở rộng thanh bên" : "Thu gọn thanh bên"} aria-expanded={!compact} onClick={() => setCompact(value => !value)}><SidebarSimple size={19} /></button>
        </div>
        <div className="select-wrap">
          <select id="project-select" aria-label="Chọn dự án" disabled={!!busy} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            {!projects.length && <option value="">Chưa có dự án</option>}
            {projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
          <CaretDown size={15} weight="bold" />
        </div>
        <input ref={novelImportRef} hidden type="file" accept=".epub,.txt,application/epub+zip,text/plain" onChange={(event) => void handleNovelImport(event.target.files?.[0])} />
        <input ref={chapterImportRef} hidden type="file" accept=".epub,.txt,application/epub+zip,text/plain" onChange={(event) => void handleChapterImport(event.target.files?.[0])} />

        <nav aria-label="Khu vực làm việc">
          {workspace.prefs.order.filter(id => !workspace.prefs.hidden.includes(id)).map(id => navItems.find(item => item.id === id)!).map(item => (
            <button className={view === item.id ? "nav-item active" : "nav-item"} key={item.id} title={item.label} aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)}><span aria-hidden="true" className="nav-glyph" style={{ maskImage: `url("${item.icon}")`, WebkitMaskImage: `url("${item.icon}")` }} />{item.label}</button>
          ))}
        </nav>

        <div className="sidebar-tools">
          <a className="desktop-app-link" href="https://github.com/akira3175/Aiko-App-Translator/releases" target="_blank" rel="noreferrer"><span><strong>Aiko App Translator</strong><small>Bản desktop có đầy đủ chức năng hơn</small></span><DownloadSimple size={18} /></a>
          <input ref={backupImportRef} hidden type="file" accept=".zip,application/zip" onChange={(event) => void handleImport(event.target.files?.[0])} />
        </div>
      </aside>

      <section className="workspace">
        {project && <header className="topbar has-project">
          <div className="topbar-project">
            <input className="project-title" aria-label="Tên dự án" value={project.name} onChange={(event) => void updateProject({ name: event.target.value })} />
            <p>{chapters.length} chương · Tự động lưu trên trình duyệt này</p>
            <select className="mobile-project-select" aria-label="Chọn dự án" disabled={!!busy} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </div>
          {busy ? <button className="button danger" onClick={() => abortRef.current?.abort()}><Stop size={17} weight="fill" />Dừng tác vụ</button> :
            <button className="button outline manage-project" aria-label="Quản lý dự án" aria-haspopup="dialog" onClick={() => projectMenu.current?.showModal()}>
              <DotsThree weight="bold" size={22} /><span>Quản lý dự án</span>
            </button>}
        </header>}
        <dialog className="project-menu" aria-labelledby="project-menu-title" ref={projectMenu}
          onClick={(event) => { if (event.target === event.currentTarget) projectMenu.current?.close(); }}>
          <div>
            <header><strong id="project-menu-title">Quản lý dự án</strong><button aria-label="Đóng" onClick={() => projectMenu.current?.close()}><X size={18} /></button></header>
            <div onClick={(event) => { if ((event.target as Element).closest("button")) projectMenu.current?.close(); }}>
              <button onClick={showStart}><House />Trang bắt đầu</button>
              <button onClick={() => void createProject()}><Plus />Tạo dự án trống</button>
              <button disabled={importingNovel} onClick={() => novelImportRef.current?.click()}><FilePlus />Nhập truyện mới từ EPUB / TXT</button>
              <button onClick={() => void handleExport()}><DownloadSimple />Sao lưu dự án</button>
              <button onClick={() => backupImportRef.current?.click()}><UploadSimple />Khôi phục từ tệp ZIP</button>
              <button className="delete-project" onClick={() => setDeleteModalOpen(true)}><Trash />Xóa truyện</button>
            </div>
          </div>
        </dialog>

        {(notice || error) && <div role="status" className={error ? "message error" : "message success"}>{error || notice}<button aria-label="Đóng thông báo" onClick={() => { setError(""); setNotice(""); }}><X size={18} aria-hidden="true" /></button></div>}

        {!project ? <StartScreen projects={projects} recent={recent} onOpen={id => { setView("translate"); setProjectId(id); }}
          onRestore={() => backupImportRef.current?.click()} onCreate={() => void createProject()} onImport={() => novelImportRef.current?.click()} importing={importingNovel} /> : view === "translate" ? (
          <TranslateView
            chapters={chapters}
            chapter={chapter}
            chapterId={chapterId}
            assets={assets}
            busy={busy}
            streamStatus={streamStatus}
            onSelect={setChapterId}
            onCreate={() => void createChapter()}
            onImport={() => chapterImportRef.current?.click()}
            onUpdate={(fields) => void updateChapter(fields)}
            onRun={(kind) => void runTask(kind)}
            onRunAll={() => void translateToEnd()}
            onManual={openManualTranslation}
          />
        ) : view === "characters" ? (
          <CharacterView value={project.characters} assets={assets} busy={busy === "characters"} analyzed={project.characterIndex || 0} total={chapters.length} batchSize={project.characterBatchSize || 10} onBatchSize={(characterBatchSize) => void updateProject({ characterBatchSize })} onChange={(characters) => void updateProject({ characters })} onRun={() => void analyzeCharacters()} />
        ) : view === "context" ? (
          <TerminologyView project={project} busy={busy === "context"} total={chapters.length} onProject={updateProject} onRun={() => void analyzeGlossary()} />
        ) : view === "pronouns" ? (
          <PronounView value={project.pronouns || ""} onChange={(pronouns) => void updateProject({ pronouns })} />
        ) : (
          <SettingsView saving={saving} dirty={revision !== savedRevision} openrouterKey={openrouterKey} onOpenrouterKey={editSetting(setOpenrouterKey)} deepseekKey={deepseekKey} onDeepseekKey={editSetting(setDeepseekKey)} project={project} settings={settings} apiKey={apiKey} onProject={updateProject} onSettings={editSetting(setSettings)} onApiKey={editSetting(setApiKey)} onSave={() => void saveSettings()} />
        )}
      </section>
      {deleteModalOpen && project && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteModalOpen(false); }}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-project-title"><div className="confirm-icon"><Trash size={24} /></div><div><p className="eyebrow">XÓA TRUYỆN</p><h2 id="delete-project-title">Xóa “{project.name}”?</h2><p>Thao tác này sẽ xóa vĩnh viễn <strong>{chapters.length} chương</strong>, bản dịch, review, thuật ngữ, hồ sơ nhân vật, xưng hô và <strong>{assets.length} ảnh</strong> khỏi thiết bị này.</p></div><div className="confirm-warning">Không thể hoàn tác. Hãy sao lưu trước nếu bạn còn cần dữ liệu.</div><div className="confirm-actions"><button className="button outline" autoFocus onClick={() => setDeleteModalOpen(false)}>Hủy</button><button className="button destructive" onClick={() => void confirmDeleteProject()}><Trash size={17} />Xóa vĩnh viễn</button></div></section></div>}
      {chapterImport && <ChapterImportModal value={chapterImport} onChange={setChapterImport} onCancel={() => setChapterImport(null)} onConfirm={() => void confirmChapterImport()} />}
      {manualTranslation && <ManualTranslationModal value={manualTranslation} onChange={setManualTranslation} onCancel={() => setManualTranslation(null)} onConfirm={() => void applyManualTranslation()} />}
    </main>
    </WorkspaceContext.Provider>
  );
}

function ManualTranslationModal({ value, onChange, onCancel, onConfirm }: { value: ManualTranslationDraft; onChange: (value: ManualTranslationDraft) => void; onCancel: () => void; onConfirm: () => void }) {
  const [copied, setCopied] = useState(false);
  const copyPrompt = async () => {
    await navigator.clipboard.writeText(value.prompt);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><section className="manual-translation-modal" role="dialog" aria-modal="true" aria-labelledby="manual-translation-title"><div className="chapter-import-heading"><div><p className="eyebrow">DỊCH THỦ CÔNG</p><h2 id="manual-translation-title">Đưa prompt sang AI bên ngoài</h2><p>Sao chép prompt đầy đủ, sau đó dán nguyên kết quả có các marker TITLE và CONTENT.</p></div><button className="modal-close" aria-label="Đóng" onClick={onCancel}><X size={18} aria-hidden="true" /></button></div><div className="manual-translation-steps"><label><span>Bước 1 · Prompt đầy đủ</span><textarea readOnly spellCheck={false} value={value.prompt} /></label><button className="button outline manual-copy-prompt" onClick={() => void copyPrompt()}><ClipboardText size={17} />{copied ? "Đã sao chép" : "Sao chép prompt"}</button><label><span>Bước 2 · Dán toàn bộ kết quả AI</span><textarea autoFocus spellCheck={false} placeholder={"###TITLE###\nTiêu đề đã dịch\n\n###CONTENT###\nNội dung đã dịch\n\n###END###"} value={value.result} onChange={(event) => onChange({ ...value, result: event.target.value })} /></label></div><div className="modal-actions"><button className="button outline" onClick={onCancel}>Hủy</button><button className="button primary" disabled={!value.result.trim()} onClick={onConfirm}>Lưu bản dịch</button></div></section></div>;
}

function ThemePicker() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "midnight");
  function changeTheme(value: string) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim());
    try { localStorage.setItem("aiko-web-theme", value); } catch { /* Still apply for this tab. */ }
  }
  return <label className="theme-picker">
    <span>Giao diện</span>
    <select aria-label="Giao diện" value={theme} onChange={event => changeTheme(event.target.value)}>
      <option value="midnight">Aiko Midnight</option>
      <option value="graphite">Graphite</option>
      <option value="quiet-light">Quiet Light</option>
      <option value="github-dark">GitHub Dark</option>
    </select>
  </label>;
}

function StartScreen({ projects, recent, onOpen, onCreate, onImport, onRestore, importing }: {
  projects: Project[]; recent: string[]; onOpen: (id: string) => void;
  onCreate: () => void; onImport: () => void; onRestore: () => void; importing: boolean;
}) {
  const rank = new Map(recent.map((id, index) => [id, index]));
  const ordered = [...projects].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
  return <div className="start-screen">
    <header><div className="brand"><img src="/aiko-logo-256.png" alt="" /><strong>Aiko Translator</strong></div>
      <div className="start-tools"><ThemePicker /><a href="https://github.com/akira3175/Aiko-App-Translator/releases" target="_blank" rel="noreferrer"><DownloadSimple size={17} aria-label="Tải bản desktop" /><span>Bản desktop</span></a></div>
    </header>
    <div className="start-columns">
      <section className="start-actions">
        <h1>Bắt đầu</h1>
        <button disabled={importing} onClick={onImport}><FilePlus />{importing ? "Đang nhập…" : "Nhập truyện từ EPUB / TXT"}</button>
        <button disabled={importing} onClick={onCreate}><Plus />Tạo dự án trống</button>
        <button disabled={importing} onClick={onRestore}><UploadSimple />Khôi phục từ tệp ZIP</button>
      </section>
      <section className="recent-projects">
        <h2>Truyện gần đây</h2>
        {ordered.length ? ordered.map(item => <button key={item.id} disabled={importing} onClick={() => onOpen(item.id)}>
          <BookOpenText /><span>{item.name || "Truyện chưa đặt tên"}</span><CaretRight />
        </button>) : <p>Chưa có truyện trên trình duyệt này. Nhập tệp hoặc tạo dự án để bắt đầu dịch.</p>}
      </section>
    </div>
    <footer>Dự án được lưu trong trình duyệt này. Hãy sao lưu trước khi xóa dữ liệu trình duyệt.</footer>
  </div>;
}

function ChapterImportModal({ value, onChange, onCancel, onConfirm }: { value: PendingChapterImport; onChange: (value: PendingChapterImport) => void; onCancel: () => void; onConfirm: () => void }) {
  const { preview } = value;
  const updatePreview = (fields: Partial<ChapterImportPreview>) => onChange({ ...value, preview: { ...preview, ...fields } });
  const updateRange = (field: "sourceFrom" | "sourceTo" | "targetStart", displayValue: number) => {
    const nextValue = Math.max(0, Math.trunc(displayValue) - 1);
    if (field === "targetStart") return updatePreview({ targetStart: nextValue });
    const nextPreview = { ...preview, [field]: nextValue };
    nextPreview.chapters = preview.chapters.map((chapter) => ({
      ...chapter,
      selected: chapter.sourceIndex >= nextPreview.sourceFrom && chapter.sourceIndex <= nextPreview.sourceTo,
    }));
    onChange({ ...value, preview: nextPreview });
  };
  const selectedCount = preview.chapters.filter((chapter) => chapter.selected && chapter.sourceIndex >= preview.sourceFrom && chapter.sourceIndex <= preview.sourceTo).length;
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><section className="chapter-import-modal" role="dialog" aria-modal="true" aria-labelledby="chapter-import-title"><div className="chapter-import-heading"><div><p className="eyebrow">THÊM VÀO TRUYỆN ĐANG MỞ</p><h2 id="chapter-import-title">Thêm chương từ EPUB/TXT</h2><p>{value.fileName} · App dùng chương trùng làm điểm neo để đề xuất phần mới.</p></div><button className="modal-close" aria-label="Đóng" onClick={onCancel}><X size={18} aria-hidden="true" /></button></div><div className={preview.noNew ? "import-suggestion empty" : "import-suggestion"}>{preview.noNew ? <><strong>Chưa thấy chương mới rõ ràng</strong><span>Đã tìm thấy {preview.anchors} điểm neo. Bạn có thể sửa range và chọn chương thủ công.</span></> : <><strong>Đề xuất · độ tin cậy {preview.confidence === "high" ? "cao" : preview.confidence === "medium" ? "trung bình" : "thủ công"}</strong><span>{preview.anchors} chương trùng dùng làm điểm neo · nhập từ chương nguồn {preview.sourceFrom + 1} vào vị trí {preview.targetStart + 1}.</span></>}</div><div className="import-mapping-fields"><label><span>Chương nguồn từ</span><input type="number" min={1} max={preview.chapters.length} value={preview.sourceFrom + 1} onChange={(event) => updateRange("sourceFrom", Number(event.target.value))} /></label><label><span>Đến</span><input type="number" min={1} max={preview.chapters.length} value={preview.sourceTo + 1} onChange={(event) => updateRange("sourceTo", Number(event.target.value))} /></label><label><span>Lưu bắt đầu ở vị trí</span><input type="number" min={1} value={preview.targetStart + 1} onChange={(event) => updateRange("targetStart", Number(event.target.value))} /></label><label><span>Chương trùng</span><select value={value.conflict} onChange={(event) => onChange({ ...value, conflict: event.target.value as PendingChapterImport["conflict"] })}><option value="skip">Bỏ qua (an toàn)</option><option value="overwrite">Cập nhật raw</option></select></label></div><div className="chapter-import-table-wrap"><table className="chapter-import-table"><thead><tr><th>Thêm</th><th>Chương nguồn</th><th>Vị trí đích</th><th>Điểm neo</th></tr></thead><tbody>{preview.chapters.map((item) => <tr key={item.sourceIndex}><td><input type="checkbox" checked={item.selected} onChange={(event) => updatePreview({ chapters: preview.chapters.map((chapter) => chapter.sourceIndex === item.sourceIndex ? { ...chapter, selected: event.target.checked } : chapter) })} /></td><td><strong>{item.sourceIndex + 1}. {item.title}</strong></td><td>{preview.targetStart + item.sourceIndex - preview.sourceFrom + 1}</td><td>{item.matchIndex === null ? "—" : `Chương ${item.matchIndex + 1} · ${Math.round(item.matchScore * 100)}%`}</td></tr>)}</tbody></table></div><div className="modal-actions"><span>{selectedCount} chương được chọn</span><button className="button outline" onClick={onCancel}>Hủy</button><button className="button primary" disabled={!selectedCount} onClick={onConfirm}>Nhập các chương đã chọn</button></div></section></div>;
}

function TranslateView({ chapters, chapter, chapterId, assets, busy, streamStatus, onSelect, onCreate, onImport, onUpdate, onRun, onRunAll, onManual }: {
  chapters: Chapter[]; chapter?: Chapter; chapterId: string; assets: ProjectAsset[]; busy: AiTaskKind | "translate-all" | "characters" | "context" | null;
  streamStatus: { chapterId: string; stage: "translate" | "polish"; line: number | null } | null;
  onSelect: (id: string) => void; onCreate: () => void; onImport: () => void; onUpdate: (fields: Partial<Chapter>) => void; onRun: (kind: AiTaskKind) => void; onRunAll: () => void; onManual: () => void;
}) {
  const [sourcePreview, setSourcePreview] = useState(false);
  const [targetPreview, setTargetPreview] = useState(false);
  const [mobilePane, setMobilePane] = useState<"source" | "target" | "review">("target");
  const { prefs, update } = useContext(WorkspaceContext);
  const reviewOpen = prefs.review;
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".modal-backdrop, dialog[open]")) setFocused(false);
    }
    window.addEventListener("keydown",escape);
    return () => window.removeEventListener("keydown",escape);
  }, [focused]);
  const [layout, setLayout] = useState<"split" | "source" | "target">("split");
  const pairedScroll = usePairedScroll(prefs.sync && layout === "split", chapterId, sourcePreview, targetPreview);
  const [previewCopied, setPreviewCopied] = useState(false);
  const sourceEditorRef = useRef<MarkdownEditorHandle>(null);
  const targetEditorRef = useRef<MarkdownEditorHandle>(null);
  const chapterIndex = chapters.findIndex((item) => item.id === chapterId);
  const editorStreaming = streamStatus?.chapterId === chapterId;
  useEffect(() => {
    setMobilePane(chapter?.translation.trim() ? "target" : "source");
  }, [chapterId]);
  useEffect(() => {
    if (!editorStreaming) return;
    setTargetPreview(false);
    setMobilePane("target");
    setLayout(current => current === "source" ? "target" : current);
  }, [editorStreaming]);
  const editPreviewLine = (kind: "source" | "target", line: number) => {
    if (kind === "source") setSourcePreview(false);
    else setTargetPreview(false);
    setMobilePane(kind);
    requestAnimationFrame(() => requestAnimationFrame(() => (kind === "source" ? sourceEditorRef : targetEditorRef).current?.focusLine(line)));
  };
  const openEditorFind = (kind: "source" | "target") => {
    if (kind === "source") setSourcePreview(false);
    else setTargetPreview(false);
    setMobilePane(kind);
    requestAnimationFrame(() => requestAnimationFrame(() => (kind === "source" ? sourceEditorRef : targetEditorRef).current?.openFind()));
  };
  const formatTarget = (marker: "*" | "**") => {
    targetEditorRef.current?.wrapSelection(marker);
  };
  const copyTargetPreview = async () => {
    if (!chapter) return;
    const plain = markdownToPlainText(chapter.translation);
    const html = markdownToClipboardHtml(chapter.translation);
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([plain], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
    } else await navigator.clipboard.writeText(plain);
    setPreviewCopied(true);
    window.setTimeout(() => setPreviewCopied(false), 1500);
  };
  return <div className={focused && chapter ? "translate-layout focused" : "translate-layout"}>
    <div className="editor-workspace">
      {chapter ? <>
        <div className="workspace-toolbar">
          <button className="button outline chapter-nav" aria-label="Chương trước" title="Chương trước" disabled={!!busy || chapterIndex <= 0} onClick={() => onSelect(chapters[chapterIndex - 1]?.id)}><CaretLeft size={18} /></button>
          <label className="chapter-picker"><small>CHƯƠNG {chapterIndex + 1} / {chapters.length}</small><select disabled={!!busy} value={chapterId} onChange={(event) => onSelect(event.target.value)}>{chapters.map((item) => <option value={item.id} key={item.id}>{chapterDisplayTitle(item)}</option>)}</select><CaretDown size={15} weight="bold" /></label>
          <button className="button outline chapter-nav" aria-label="Chương tiếp" title="Chương tiếp" disabled={!!busy || chapterIndex < 0 || chapterIndex >= chapters.length - 1} onClick={() => onSelect(chapters[chapterIndex + 1]?.id)}><CaretRight size={18} /></button>
          <button className="icon-add" disabled={!!busy} aria-label="Thêm chương" title="Thêm chương trống" onClick={onCreate}><FilePlus size={18} /></button>
          <button className="icon-add" disabled={!!busy} aria-label="Thêm chương từ EPUB hoặc TXT" title="Thêm chương từ EPUB / TXT bằng điểm neo" onClick={onImport}><UploadSimple size={18} /></button>
          <div className="chapter-actions">
            <button className="button primary translate-action" disabled={!!busy || !chapter.source.trim()} onClick={() => onRun("translate")}><Sparkle size={17} weight="fill" />{busy === "translate" ? "Đang dịch..." : "Dịch"}</button>
            <button className="button outline run-all" disabled={!!busy || !chapter.source.trim()} onClick={onRunAll}>{busy === "translate-all" ? "Đang chạy..." : "Dịch đến hết"}</button>
            <button className="button outline manual-translate-button" disabled={!!busy || !chapter.source.trim()} onClick={onManual}>Dịch thủ công</button>
            <button className="button outline" disabled={!!busy || !chapter.translation.trim()} onClick={() => onRun("polish")}>{busy === "polish" ? "Đang hiệu đính..." : "Hiệu đính"}</button>
            <button className="button outline toolbar-review-button" disabled={!!busy || !chapter.translation.trim()} onClick={() => onRun("review")}>{busy === "review" ? "Đang review..." : "Review"}</button>
          </div>
        </div>
        <div className="chapter-title-row">
          <input className="chapter-title-input" disabled={!!busy} aria-label="Tiêu đề dịch" value={chapterDisplayTitle(chapter)} onChange={(event) => onUpdate({ translatedTitle: event.target.value })} />
          <button className="workspace-toggle sync-toggle" aria-pressed={prefs.sync} aria-label="Cuộn đồng bộ" title="Cuộn đồng bộ" disabled={layout !== "split"} onClick={() => update({sync:!prefs.sync})}><ArrowsDownUp /></button>
          <button className="workspace-toggle" aria-pressed={focused} title={focused ? "Thoát tập trung (Esc)" : "Tập trung"} aria-label={focused ? "Thoát tập trung" : "Tập trung"} onClick={() => setFocused(!focused)}>{focused ? <CornersIn /> : <CornersOut />}</button>
          <div className="desktop-layout-switch" role="group" aria-label="Chế độ hiển thị">
            {(["split", "source", "target"] as const).map(mode =>
              <button key={mode} aria-pressed={layout === mode} onClick={() => setLayout(mode)}>
                {{ split: "Song song", source: "Bản gốc", target: "Bản dịch" }[mode]}
              </button>)}
          </div>
          <button className="desktop-review-trigger" aria-controls="chapter-review" aria-expanded={reviewOpen} onClick={() => update({review:!reviewOpen})}>
            <ClipboardText size={16} />Review
          </button>
        </div>
        <div className="mobile-editor-switch segmented" role="group" aria-label="Nội dung đang hiển thị"><button className={mobilePane === "source" ? "active" : ""} onClick={() => setMobilePane("source")}>Bản gốc</button><button className={mobilePane === "target" ? "active" : ""} onClick={() => setMobilePane("target")}>Bản dịch</button><button className={mobilePane === "review" ? "active" : ""} onClick={() => setMobilePane("review")}>Review</button></div>
        <div {...pairedScroll} className={`editor-grid layout-${layout}${reviewOpen ? " with-review" : ""}`}>
          <section className={mobilePane === "source" ? "mobile-pane-active" : ""}><div className="pane-label"><strong className="editable-pane-title">Bản gốc<small>{busy ? "TÁC VỤ ĐANG CHẠY · CHỈ ĐỌC" : "SOẠN THẢO · TỰ ĐỘNG LƯU"}</small></strong><div><span>{chapter.source.length.toLocaleString("vi-VN")} ký tự</span><button disabled={!!busy} type="button" title="Tìm trong văn bản" onClick={() => openEditorFind("source")}><MagnifyingGlass size={14} />Tìm</button><button disabled={!!busy} className={sourcePreview ? "active" : ""} title={sourcePreview ? "Mở trình soạn thảo" : "Xem bản đọc"} type="button" onClick={() => setSourcePreview((value) => !value)}>{sourcePreview ? <Eye size={15} /> : <PencilSimple size={15} />}{sourcePreview ? "Bản đọc" : "Markdown"}</button></div></div>{sourcePreview ? <MarkdownPreview editorStyle label="Xem trước chương nguồn" value={chapter.source} assets={assets} onEditLine={(line) => editPreviewLine("source", line)} /> : <MarkdownEditor ref={sourceEditorRef} readOnly={!!busy} label="Nội dung chương nguồn có thể chỉnh sửa" value={chapter.source} onChange={(source) => onUpdate({ source })} />}{layout === "split" && <PaneGrip kind="split" />}</section>
          <section className={mobilePane === "target" ? "mobile-pane-active" : ""}><div className="pane-label"><strong className="editable-pane-title">Bản dịch<small>{editorStreaming ? streamStatus.stage === "translate" ? "AI ĐANG DỊCH · CHỈ ĐỌC" : "AI ĐANG HIỆU ĐÍNH · CHỈ ĐỌC" : "SOẠN THẢO · TỰ ĐỘNG LƯU"}</small></strong><div><span>{chapter.translation.length.toLocaleString("vi-VN")} ký tự</span><button disabled={!!busy} className="format-button" type="button" title="In đậm (Ctrl+B)" onClick={() => formatTarget("**")}><strong>B</strong></button><button disabled={!!busy} className="format-button italic" type="button" title="In nghiêng (Ctrl+I)" onClick={() => formatTarget("*")}>I</button><button disabled={!!busy} type="button" title="Tìm trong văn bản" onClick={() => openEditorFind("target")}><MagnifyingGlass size={14} />Tìm</button><button disabled={!!busy || !chapter.translation.trim()} type="button" title="Sao chép nội dung đã render" onClick={() => void copyTargetPreview()}><ClipboardText size={14} />{previewCopied ? "Đã chép" : "Sao chép"}</button><button disabled={!!busy} className={targetPreview ? "active" : ""} title={targetPreview ? "Mở trình soạn thảo" : "Xem bản đọc"} type="button" onClick={() => setTargetPreview((value) => !value)}>{targetPreview ? <Eye size={15} /> : <PencilSimple size={15} />}{targetPreview ? "Xem trước" : "Soạn thảo"}</button></div></div>{targetPreview ? <MarkdownPreview editorStyle label="Xem trước bản dịch" value={chapter.translation} assets={assets} onEditLine={(line) => editPreviewLine("target", line)} /> : <MarkdownEditor ref={targetEditorRef} streaming={editorStreaming} activeLine={streamStatus?.line} label="Nội dung bản dịch có thể chỉnh sửa" value={chapter.translation} onChange={(translation) => onUpdate({ translation })} />}</section>
          <section id="chapter-review" aria-label="Review chương" className={`review-pane ${mobilePane === "review" ? "mobile-pane-active" : ""}`}>
            <div className="pane-label">
              <strong>Review</strong>
              <div>
                <button disabled={!!busy || !chapter.translation.trim()} onClick={() => onRun("review")}>
                  {busy === "review" ? "Đang review…" : chapter.review?.trim() ? "Review lại" : "Chạy review"}
                </button>
                <button className="close-review" aria-label="Đóng review" onClick={() => update({review:false})}><X size={16} /></button>
              </div>
            </div>
            <PaneGrip kind="reviewWidth" />
            <div className="review-content" key={chapter.id}><ReviewDetail chapter={chapter} /></div>
          </section>
        </div>
      </> : <div className="empty-state compact"><FilePlus size={30} /><h2>Thêm chương đầu tiên</h2><button className="button primary" onClick={onCreate}><Plus size={18} />Thêm chương</button></div>}
    </div>
  </div>;
}

function ReviewDetail({ chapter }: { chapter: Chapter }) {
  const data = chapter.localReviewData || {};
  const issues = Array.isArray(data.issues) ? data.issues.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : [];
  const score = data.score ?? "—";
  const summary = String(data.summary || chapter.review || "");
  if (!summary && !issues.length) return <div className="empty-review"><strong>Chưa có review</strong><span>Bấm Chạy review để đối chiếu chương hiện tại.</span></div>;
  return <div className="review-detail"><div className="review-detail-head"><div className="review-metrics"><span className="metric">Điểm <strong>{String(score)}/10</strong></span><span className="metric"><strong>{issues.length}</strong> lỗi</span><span className="metric">Giới tính <strong>{data.gender_ok === false ? "Cần kiểm tra" : "Đạt"}</strong></span><span className="metric">Xưng hô <strong>{data.address_ok === false ? "Cần kiểm tra" : "Đạt"}</strong></span></div></div><p className="review-copy">{summary || "Không có tóm tắt."}</p><div className="issues">{issues.length ? issues.map((issue, index) => <section className="issue" key={index}><div className="issue-top"><span className="issue-type">Lỗi {index + 1} · {String(issue.type || "khác")}</span><span>{String(issue.severity || "")}</span></div><dl><div><dt>NGUYÊN VĂN</dt><dd>{String(issue.original_kr || "—")}</dd></div><div><dt>BẢN DỊCH</dt><dd>{String(issue.original_vi || "—")}</dd></div><div><dt>ĐỀ XUẤT</dt><dd className="suggestion">{String(issue.suggestion || "—")}</dd></div></dl></section>) : <div className="empty-review compact"><strong>Không phát hiện lỗi</strong><span>Chương này đã đạt yêu cầu.</span></div>}</div></div>;
}

function CharacterView({ value, assets, busy, analyzed, total, batchSize, onBatchSize, onChange, onRun }: { value: string; assets: ProjectAsset[]; busy: boolean; analyzed: number; total: number; batchSize: number; onBatchSize: (value: number) => void; onChange: (value: string) => void; onRun: () => void }) {
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState(value);
  const saveTimer = useRef<number | null>(null);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => () => { if (saveTimer.current !== null) window.clearTimeout(saveTimer.current); }, []);
  const saveDraft = (next: string) => {
    setDraft(next);
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { onChange(next); saveTimer.current = null; }, 300);
  };
  const flushDraft = () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (draft !== value) onChange(draft);
  };
  return <div className="memory-view"><div className="section-intro"><div><p className="eyebrow">BỘ NHỚ NHÂN VẬT</p><h2>Hồ sơ nhân vật</h2><p>{Math.min(analyzed, total)}/{total} chương đã phân tích. Batch hiện tại: {batchSize} chương.</p></div><div className="head-actions"><BatchSizeField value={batchSize} busy={busy} onChange={onBatchSize} /><button className="button outline" disabled={busy || !total} onClick={onRun}><Sparkle size={17} />{busy ? "Đang phân tích..." : analyzed >= total && total ? "Phân tích lại toàn bộ" : "Phân tích tiếp"}</button></div></div><div className="memory-toolbar"><div className="segmented"><button className={!preview ? "active" : ""} onClick={() => setPreview(false)}>Soạn thảo</button><button className={preview ? "active" : ""} onClick={() => { flushDraft(); setPreview(true); }}>Preview Markdown</button></div><span>Tự động lưu</span></div><div className="memory-editor-shell">{preview ? <MarkdownPreview label="Preview hồ sơ nhân vật" value={draft} assets={assets} /> : <textarea className="character-plain-editor" aria-label="Hồ sơ nhân vật" value={draft} onChange={(event) => saveDraft(event.target.value)} onBlur={flushDraft} spellCheck={false} />}</div></div>;
}

function BatchSizeField({ value, busy, onChange }: { value: number; busy: boolean; onChange: (value: number) => void }) {
  return <label className="batch-size-field"><span>Số chương mỗi batch</span><input type="number" min={1} max={100} step={1} value={value} disabled={busy} onChange={(event) => { const next = Number(event.target.value); if (Number.isInteger(next) && next >= 1 && next <= 100) onChange(next); }} /></label>;
}

function TerminologyView({ project, busy, total, onProject, onRun }: { project: Project; busy: boolean; total: number; onProject: (fields: Partial<Project>) => void; onRun: () => void }) {
  const [query, setQuery] = useState("");
  const glossary = project.glossary || [];
  const visible = glossary.filter((item) => `${item.source} ${item.target}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi")));
  const updateEntry = (id: string, fields: Partial<(typeof glossary)[number]>) => onProject({ glossary: glossary.map((item) => item.id === id ? { ...item, ...fields } : item) });
  return <div className="memory-view terminology-view"><div className="section-intro"><div><p className="eyebrow">BỘ NHỚ DỰ ÁN</p><h2>Thuật ngữ & phong cách</h2><p>{glossary.length} thuật ngữ · {Math.min(project.glossaryIndex || 0, total)}/{total} chương đã quét · Batch {project.glossaryBatchSize || 30} chương.</p></div><div className="head-actions"><label className="search-box"><MagnifyingGlass size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm nguyên văn hoặc bản dịch" /></label><BatchSizeField value={project.glossaryBatchSize || 30} busy={busy} onChange={(glossaryBatchSize) => onProject({ glossaryBatchSize })} /><button className="button outline" onClick={() => onProject({ glossary: [...glossary, { id: crypto.randomUUID(), source: "", target: "" }] })}><Plus size={17} />Thêm</button><button className="button primary" disabled={busy || !total} onClick={onRun}><Sparkle size={17} />{busy ? "Đang cập nhật..." : (project.glossaryIndex || 0) >= total && total ? "Quét lại toàn bộ" : "Tạo glossary"}</button></div></div><div className="terminology-grid"><section className="memory-card"><div className="memory-card-head"><div><small>GLOSSARY</small><strong>{visible.length} thuật ngữ</strong></div><span>Đã đồng bộ</span></div><div className="glossary-list">{visible.length ? visible.map((item) => <div className="glossary-row" key={item.id}><textarea rows={1} aria-label="Nguyên văn" value={item.source} onChange={(event) => updateEntry(item.id, { source: event.target.value })} placeholder="Nguyên văn" spellCheck={false} /><i>→</i><textarea rows={1} aria-label="Bản dịch" value={item.target} onChange={(event) => updateEntry(item.id, { target: event.target.value })} placeholder="Bản dịch" spellCheck={false} /><button aria-label="Xóa thuật ngữ" onClick={() => onProject({ glossary: glossary.filter((entry) => entry.id !== item.id) })}><Trash size={16} /></button></div>) : <div className="memory-empty">Chưa có thuật ngữ phù hợp.</div>}</div></section><section className="memory-card context-card"><div className="memory-card-head"><div><small>STYLE NOTE</small><strong>Quy tắc biên tập</strong></div><span>Tự động lưu</span></div><textarea value={project.styleNotes || ""} onChange={(event) => onProject({ styleNotes: event.target.value })} placeholder="Ví dụ: Giữ giọng kể tự nhiên; dùng dấu ngoặc kép cho hội thoại; không Việt hóa tên riêng..." spellCheck={false} /></section></div></div>;
}

type PronounEntry = { speaker?: string; listener?: string; speaker_self?: string; speaker_to_listener?: string; relationship_status?: string; emotional_tone?: string; chapter_number?: number; [key: string]: unknown };
type PronounPair = { characters?: string[]; timeline?: PronounEntry[]; locked?: boolean; [key: string]: unknown };
type PronounDraft = { speaker: string; listener: string; speakerSelf: string; speakerToListener: string; relationship: string; tone: string; locked: boolean };

function parsePronounMemory(value: string) {
  try {
    const data = parse(value);
    return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, PronounPair> : {};
  } catch { return {}; }
}

function latestPronounEntry(pair?: PronounPair) {
  const timeline = Array.isArray(pair?.timeline) ? pair.timeline : [];
  return timeline.reduce<{ entry: PronounEntry; index: number } | null>((latest, entry, index) => !latest || Number(entry.chapter_number || 0) >= Number(latest.entry.chapter_number || 0) ? { entry, index } : latest, null);
}

function PronounView({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const textarea = document.querySelector<HTMLTextAreaElement>(".raw-memory textarea");
    if (textarea) textarea.readOnly = true;
  });
  const data = parsePronounMemory(value);
  const pairs = Object.entries(data).flatMap(([key, pair]) => {
    const latest = latestPronounEntry(pair);
    return latest ? [{ key, pair, latest }] : [];
  });
  const [selected, setSelected] = useState(pairs[0]?.key || "");
  const current = pairs.find((item) => item.key === selected) || pairs[0];
  const [draft, setDraft] = useState<PronounDraft>({ speaker: "", listener: "", speakerSelf: "", speakerToListener: "", relationship: "", tone: "", locked: false });
  useEffect(() => {
    if (!current) return;
    const entry = current.latest.entry;
    setDraft({ speaker: String(entry.speaker || current.pair.characters?.[0] || ""), listener: String(entry.listener || current.pair.characters?.[1] || ""), speakerSelf: String(entry.speaker_self || ""), speakerToListener: String(entry.speaker_to_listener || ""), relationship: String(entry.relationship_status || ""), tone: String(entry.emotional_tone || ""), locked: Boolean(current.pair.locked) });
  }, [current?.key, value]);
  const visible = pairs.filter((item) => `${item.key} ${item.latest.entry.speaker || ""} ${item.latest.entry.listener || ""} ${item.latest.entry.speaker_self || ""} ${item.latest.entry.speaker_to_listener || ""}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi")));
  const save = () => {
    if (!current || !draft.speakerSelf.trim() || !draft.speakerToListener.trim()) return;
    const next = structuredClone(data);
    const pair = next[current.key];
    const timeline = Array.isArray(pair.timeline) ? pair.timeline : [];
    timeline[current.latest.index] = { ...timeline[current.latest.index], speaker_self: draft.speakerSelf.trim(), speaker_to_listener: draft.speakerToListener.trim(), relationship_status: draft.relationship.trim(), emotional_tone: draft.tone.trim(), source: "manual" };
    pair.timeline = timeline;
    pair.locked = draft.locked;
    onChange(stringify(next, { lineWidth: 0 }));
  };
  const remove = () => {
    if (!current || !window.confirm(`Xóa cặp xưng hô ${draft.speaker} → ${draft.listener}?`)) return;
    const next = structuredClone(data);
    delete next[current.key];
    onChange(stringify(next, { lineWidth: 0 }));
    setSelected("");
  };
  return <div className="memory-view"><div className="section-intro"><div><p className="eyebrow">BỘ NHỚ XƯNG HÔ</p><h2>Xưng hô nhân vật</h2><p>{pairs.length} cặp xưng hô · {pairs.filter((item) => item.pair.locked).length} đã khóa.</p></div><div className="head-actions"><label className="search-box"><MagnifyingGlass size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm nhân vật hoặc cách gọi" /></label></div></div><div className="pronoun-layout"><section className="pronoun-list-panel"><div className="pronoun-list-head"><strong>Danh sách xưng hô</strong><span>{visible.length}/{pairs.length}</span></div><div className="pronoun-list">{visible.length ? visible.map((item) => { const entry = item.latest.entry; const label = entry.speaker && entry.listener ? `${entry.speaker} → ${entry.listener}` : item.pair.characters?.join(" ↔ ") || item.key; return <button className={item.key === current?.key ? "pronoun-row active" : "pronoun-row"} key={item.key} onClick={() => setSelected(item.key)}><strong>{label}</strong><small>{entry.speaker_self || "?"} / {entry.speaker_to_listener || "?"} · Chương {entry.chapter_number || "—"}{item.pair.locked ? " · Đã khóa" : ""}</small></button>; }) : <div className="memory-empty">Chưa có cặp xưng hô phù hợp.</div>}</div></section><section className="pronoun-detail">{current ? <><div className="pronoun-detail-head pronoun-edit-head"><div><p className="eyebrow">QUY TẮC XƯNG HÔ</p><h3>{draft.speaker} → {draft.listener}</h3><p>Chỉnh bản ghi gần nhất và khóa nếu đã được bạn xác nhận.</p></div><button className="button outline pronoun-delete" onClick={remove}><Trash size={16} />Xóa cặp</button></div><div className="pronoun-form"><label><span>Người nói</span><input value={draft.speaker} readOnly /></label><label><span>Người nghe</span><input value={draft.listener} readOnly /></label><label><span>Tự xưng</span><input value={draft.speakerSelf} onChange={(event) => setDraft({ ...draft, speakerSelf: event.target.value })} placeholder="tôi, anh, em..." /></label><label><span>Gọi đối phương</span><input value={draft.speakerToListener} onChange={(event) => setDraft({ ...draft, speakerToListener: event.target.value })} placeholder="cậu, cô, ngài..." /></label><label className="pronoun-form-wide"><span>Trạng thái quan hệ</span><input value={draft.relationship} onChange={(event) => setDraft({ ...draft, relationship: event.target.value })} placeholder="Bạn bè, xa cách, thân thiết..." /></label><label className="pronoun-form-wide"><span>Giọng điệu</span><input value={draft.tone} onChange={(event) => setDraft({ ...draft, tone: event.target.value })} placeholder="Ấm áp, lạnh lùng, kính trọng..." /></label><label className="pronoun-lock-field"><input type="checkbox" checked={draft.locked} onChange={(event) => setDraft({ ...draft, locked: event.target.checked })} /><span><strong>Khóa quy tắc</strong><small>Pipeline dịch phải ưu tiên quy tắc bạn đã xác nhận.</small></span></label><div className="pronoun-form-actions"><button className="button primary" disabled={!draft.speakerSelf.trim() || !draft.speakerToListener.trim()} onClick={save}>Lưu quy tắc</button></div></div></> : <div className="pronoun-empty"><strong>Chưa có dữ liệu xưng hô</strong><span>Dữ liệu sẽ được tạo tự động trong pipeline dịch.</span></div>}</section></div><details className="raw-memory"><summary>Chỉnh dữ liệu YAML thô</summary><textarea value={value} onChange={(event) => onChange(event.target.value)} spellCheck={false} /></details></div>;
}

function ProviderKeys({ provider, keys, change }: { provider: Provider; keys: string; change: (keys: string) => void }) {
  const [visible, setVisible] = useState(false);
  const rows = keys.split(/\r?\n/);
  return <div className="key-list">
    <div className="key-title"><span>API key {providers[provider]}</span>
      <button type="button" aria-label={visible ? "Ẩn khóa" : "Hiện khóa"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeSlash size={18} /> : <Eye size={18} />}
      </button>
    </div>
    {rows.map((key, index) => {
      const replace = (text: string) => change(rows.map((v,i) => i === index ? text : v).join("\n"));
      return <div className="key-row" key={index}>
        <input aria-label={providers[provider] + " API key " + (index + 1)} className="api-key-editor" type={visible ? "text" : "password"}
          value={key} autoComplete="off" spellCheck={false} placeholder="Dán API key" onChange={event => replace(event.target.value)}
          onPaste={event => {
            const text = event.clipboardData.getData("text");
            if (text.includes("\n")) { event.preventDefault(); replace(parseApiKeys(text).join("\n")); }
          }} />
        {rows.length > 1 && <button aria-label={"Xóa khóa " + (index + 1)} onClick={() => change(rows.filter((_,i) => i !== index).join("\n"))}><Trash size={16}/></button>}
      </div>;
    })}
    <button className="add-key" disabled={!rows.at(-1)?.trim()} onClick={() => change(keys + "\n")}>+ Thêm khóa</button>
  </div>;
}

function ModelFields({ mode = "all", routerIds, value, update }: { mode?: "all" | "basic" | "advanced"; routerIds: string[]; value: AiTaskSettings; update: (fields: Partial<AiTaskSettings>) => void }) {
  const provider = value.provider ?? "gemini";
  const deep = provider === "deepseek";
  const thinking = value.thinkingLevel ?? "HIGH";
  const fixedTemperature = deep && thinking !== "OFF";
  return <div className="form-grid model-fields">
    {mode !== "advanced" && <><label><span>Nhà cung cấp</span><select value={provider} onChange={event => {
      const next = event.target.value as Provider;
      update({ provider: next, model: models[next][0], thinkingLevel: next === "openrouter" ? "AUTO" : next === "deepseek" ? "OFF" : "HIGH" });
    }}><option value="gemini">Gemini</option><option value="deepseek">DeepSeek</option><option value="openrouter">OpenRouter</option></select></label>
    {provider === "openrouter" ? <label><span>Model miễn phí</span>
      <select value={value.model} onChange={e => update({ model: e.target.value })}>
        <option value="openrouter/free">Tự động · openrouter/free</option>
        {value.model !== "openrouter/free" && !routerIds.includes(value.model) && <option value={value.model}>{value.model} (đã lưu)</option>}
        {routerIds.map(id => <option key={id} value={id}>{id}</option>)}
      </select>
    </label> : <label><span>Model</span><input list={"models-" + provider} value={value.model} spellCheck={false}
      placeholder="Chọn hoặc nhập model" onChange={e => update({ model: e.target.value })} /></label>}
    </>}
    {mode !== "basic" && <><label><span>Thinking</span><select value={thinking} onChange={e => update({ thinkingLevel: e.target.value as AiTaskSettings["thinkingLevel"] })}>
      <option value="AUTO">Theo model</option>{(deep || provider === "openrouter") && <option value="OFF">Tắt</option>}
      <option value="LOW">Thấp</option>{!deep && <option value="MEDIUM">Vừa</option>}<option value="HIGH">Cao</option>
    </select></label>
    <label><span>Nhiệt độ</span><input type="number" min={0} max={2} step={0.1} disabled={fixedTemperature}
      placeholder={fixedTemperature ? "Tắt Thinking để chỉnh" : "Theo model"} value={fixedTemperature ? "" : value.temperature ?? ""}
      onChange={e => update({ temperature: e.target.value ? Math.min(2, Math.max(0, Number(e.target.value))) : undefined })} /></label>
    <label><span>Token đầu ra tối đa</span><input type="number" min={1} placeholder="Theo model" value={value.maxOutputTokens ?? ""}
      onChange={e => update({ maxOutputTokens: e.target.value ? Math.max(1, Math.trunc(Number(e.target.value))) : null })} /></label></>}
  </div>;
}

const settingsPages = ["AI & Model", "Giao diện", "Không gian dịch", "Prompt", "Nâng cao"] as const;

function SettingsView({ dirty, saving, openrouterKey, onOpenrouterKey, deepseekKey, onDeepseekKey, project, settings, apiKey, onProject, onSettings, onApiKey, onSave }: { project: Project; settings: AppSettings; apiKey: string; dirty: boolean; saving: boolean; openrouterKey: string; onOpenrouterKey: (value: string) => void; deepseekKey: string; onDeepseekKey: (value: string) => void; onProject: (fields: Partial<Project>) => void; onSettings: (value: AppSettings) => void; onApiKey: (value: string) => void; onSave: () => void }) {
  const tasks = settings.tasks || DEFAULT_TASKS;
  const [routerIds, setRouterIds] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [status, setStatus] = useState("");
  const useRouter = settings.defaults?.provider === "openrouter" ||
    Object.values(tasks).some(task => !task.inherit && task.provider === "openrouter");
  useEffect(() => {
    if (!useRouter) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    let active = true;
    setStatus("Đang tải danh sách OpenRouter…");
    freeRouterModels(controller.signal).then(ids => {
      if (!active) return;
      setRouterIds(ids);
      setStatus(ids.length + " model văn bản miễn phí. Chọn một model cố định để giữ văn phong giữa các chương.");
    }).catch(() => {
      if (active) setStatus("Chưa tải được danh sách OpenRouter. Bạn vẫn có thể dùng model đã lưu hoặc openrouter/free.");
    }).finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [useRouter, refresh]);
  const [page, setPage] = useState<typeof settingsPages[number]>("AI & Model");
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !event.altKey) {
        event.preventDefault();
        if (!saving && !event.repeat) onSave();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [onSave, saving]);
  const defaultProvider = settings.defaults?.provider ?? "gemini";
  function keyEditor(provider: Provider) {
    const [keys, change] = provider === "openrouter" ? [openrouterKey, onOpenrouterKey] : provider === "gemini" ? [apiKey, onApiKey] : [deepseekKey, onDeepseekKey];
    return <ProviderKeys key={provider} provider={provider} keys={keys} change={change} />;
  }
  return <div className="settings-view">
    <header className="settings-heading">
      <h2>Thiết lập</h2>
      <small role="status" className={dirty ? "pending" : ""}>{saving ? "Đang lưu…" : dirty ? "Có thay đổi" : "Đã lưu"}</small>
      <button className="button primary save-settings" title="Lưu thiết lập (Ctrl+S)" disabled={saving} onClick={onSave}>Lưu</button>
    </header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Danh mục thiết lập">
        {settingsPages.map(name => <button key={name} aria-current={page === name ? "page" : undefined}
          onClick={event => { setPage(name); event.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"}); }}>{name}</button>)}
      </nav>
      <div className="settings-scroll" key={page}><div className="settings-sections">
      {page === "Giao diện" && <section className="appearance-settings"><ThemePicker /></section>}
      {page === "Không gian dịch" && <WorkspaceSettings items={navItems} />}
      {page === "AI & Model" && <section className="settings-api ai-config">
      <h3>AI mặc định</h3>
      {(["gemini", "deepseek"] as const).map(id => <datalist key={id} id={"models-" + id}>{models[id].map(model => <option key={model} value={model} />)}</datalist>)}
      <ModelFields mode="basic" routerIds={routerIds} value={settings.defaults!} update={fields => onSettings({ ...settings, defaults: { ...settings.defaults!, ...fields } })} />
      {useRouter && <div className="router-status"><small role="status">{status}</small>
        <button className="button outline" onClick={() => setRefresh(n => n + 1)}>Tải lại model</button></div>}
      {keyEditor(defaultProvider)}
      <div className="form-grid"><label className="check wide"><input type="checkbox" checked={settings.rememberApiKey} onChange={e => onSettings({ ...settings, rememberApiKey: e.target.checked })} />
        <span>Ghi nhớ tất cả khóa trên thiết bị này</span></label></div>
      <details className="task-group"><summary>Tùy chỉnh từng tác vụ</summary>
      {(Object.keys(labels) as ConfigTask[]).map(id => {
        const task = tasks[id];
        const active = resolveTask(settings, id);
        const update = (fields: Partial<AiTaskSettings>) => onSettings({ ...settings, tasks: { ...tasks, [id]: { ...task, ...fields } } });
        return <details key={id}>
          <summary>{labels[id]}<small>{task.inherit ? "Mặc định · " : ""}{providers[active.provider]} · {active.model || "Chưa chọn"}</small></summary>
          <label className="check"><input type="checkbox" checked={!!task.inherit} onChange={e => update({ inherit: e.target.checked })} />Dùng cấu hình mặc định</label>
          {!task.inherit && <ModelFields routerIds={routerIds} value={task} update={update} />}
          {!task.inherit && active.provider !== defaultProvider && keyEditor(active.provider)}
          <label><span>System prompt riêng</span><textarea rows={3} value={task.systemInstruction} onChange={e => update({ systemInstruction: e.target.value })} placeholder="Để trống để dùng prompt của tác vụ" /></label>
        </details>;
      })}
      </details>
    </section>}
    {page === "Prompt" && <>
    <section className="prompt-settings"><div className="prompt-settings-heading"><div><h3><Sparkle size={20} />Prompt dịch</h3></div><button className="button outline" onClick={() => onProject({ promptRole: DEFAULT_TRANSLATION_ROLE, promptTask: DEFAULT_TRANSLATION_TASK })}>Khôi phục mặc định</button></div><div className="form-grid prompt-editor-grid"><label><span>Vai trò</span><textarea rows={10} value={project.promptRole ?? DEFAULT_TRANSLATION_ROLE} onChange={(event) => onProject({ promptRole: event.target.value })} spellCheck={false} /></label><label><span>Nhiệm vụ</span><textarea rows={10} value={project.promptTask ?? DEFAULT_TRANSLATION_TASK} onChange={(event) => onProject({ promptTask: event.target.value })} spellCheck={false} /></label></div></section>
    <section className="prompt-settings"><div className="prompt-settings-heading"><div><h3><Sparkle size={20} />Prompt hiệu đính</h3></div><button className="button outline" onClick={() => onProject({ polishPromptRole: DEFAULT_POLISH_ROLE, polishPromptTask: DEFAULT_POLISH_TASK })}>Khôi phục mặc định</button></div><div className="form-grid prompt-editor-grid"><label><span>Vai trò</span><textarea rows={10} value={project.polishPromptRole ?? DEFAULT_POLISH_ROLE} onChange={(event) => onProject({ polishPromptRole: event.target.value })} spellCheck={false} /></label><label><span>Nhiệm vụ</span><textarea rows={10} value={project.polishPromptTask ?? DEFAULT_POLISH_TASK} onChange={(event) => onProject({ polishPromptTask: event.target.value })} spellCheck={false} /></label></div></section>
    </>}
    {page === "Nâng cao" && <>
      <section className="ai-config">
        <h3>Gemini API</h3>
        <div className="form-grid">
          <label className="check wide"><input type="checkbox" checked={settings.geminiStreaming === true}
            onChange={e => onSettings({ ...settings, geminiStreaming: e.target.checked })} />
            <span>Streaming thử nghiệm</span></label>
          <small className="wide">{settings.geminiStreaming
            ? "Hiện từng phần khi dịch và hiệu đính qua Interactions API."
            : "Nhận toàn bộ kết quả dịch và hiệu đính qua generateContent."}</small>
        </div>
      </section>
      <section className="ai-config"><h3>Thông số mặc định · {providers[defaultProvider]}</h3>
      <ModelFields mode="advanced" routerIds={routerIds} value={settings.defaults!} update={fields => onSettings({ ...settings, defaults: { ...settings.defaults!, ...fields } })} />
      </section>
    <section className="settings-language"><h3><Translate size={20} />Ngôn ngữ dự án</h3><div className="form-grid"><label><span>Ngôn ngữ nguồn</span><input value={project.sourceLanguage} onChange={(event) => onProject({ sourceLanguage: event.target.value })} /></label><label><span>Ngôn ngữ đích</span><input value={project.targetLanguage} onChange={(event) => onProject({ targetLanguage: event.target.value })} /></label></div></section>
    </>}
    </div></div></div>
  </div>;
}
