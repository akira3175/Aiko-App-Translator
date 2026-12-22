import { describe, expect, it } from "vitest";
import { extractCharacterBlock, glossaryImportIndex, mergeCharacterMarkdown, parseGlossaryResponse, relevantGlossary } from "./App";

describe("desktop glossary matching", () => {
  function matches(text: string, ...terms: string[]) {
    return relevantGlossary(text, terms.map(source => ({ id: source, source, target: source }))).map(item => item.source);
  }

  it("matches the desktop Korean and Latin fixture in glossary order", () => {
    expect(matches("김 gặp Alice", "김", "김철수", "Alice", "Bob")).toEqual(["김", "김철수", "Alice"]);
  });

  it("keeps partial Japanese and Chinese names and exact terms inside prose", () => {
    expect(matches("ユキ、王明。她走到了城门口", "ユキコ", "王明远", "城门", "陈伟")).toEqual(["ユキコ", "王明远", "城门"]);
  });

  it("shares Unicode words but ignores blanks and unrelated fragments", () => {
    expect(matches("ALICE gặp STRASSE", "Alice Smith", "Straße", "Ali Smith", "  ", "Bob")).toEqual(["Alice Smith", "Straße"]);
    expect(matches("", "Alice")).toEqual([]);
  });
});

describe("memory task responses", () => {
  it("starts with appended chapters and rewinds to the earliest replaced chapter", () => {
    const old = ["1", "2", "3"].map(id => ({ id, title: id, source: id }));
    const extended = [...old, { id: "4", title: "4", source: "new" }];
    expect(glossaryImportIndex(3, old, extended)).toBe(3);
    expect(glossaryImportIndex(15, old, extended)).toBe(3);
    extended[1] = { ...old[1], source: "replacement" };
    expect(glossaryImportIndex(3, old, extended)).toBe(1);
    expect(glossaryImportIndex(0, old, extended)).toBe(0);
  });

  it("requires an explicit no-terms result to advance without terms", () => {
    expect(parseGlossaryResponse("###START###\nNO_NEW_TERMS\n###END###")).toEqual([]);
    for (const body of ["", "bad output", "word = "]) {
      expect(() => parseGlossaryResponse(`###START###\n${body}\n###END###`)).toThrow();
    }
    expect(() => parseGlossaryResponse("###START###\nNO_NEW_TERMS")).toThrow();
  });
  it("only accepts a valid character Markdown block", () => {
    expect(extractCharacterBlock("Giải thích không hợp lệ")).toBe("");
    expect(extractCharacterBlock("###START###\n## Gray\n- **Giới tính**: Nữ\n###END###")).toContain("## Gray");
    expect(extractCharacterBlock("###CHAR_START###\n## Gray\n- **Giới tính**: Nữ\n###CHAR_END###")).toContain("## Gray");
  });

  it("merges character profiles and preserves omitted legacy fields", () => {
    const existing = "## Gray\n- **Giới tính**: Nữ\n- **Phe**: Học viện";
    const incoming = "## Gray\n- **Giới tính**: Nữ\n- **Tuổi**: 20";
    const merged = mergeCharacterMarkdown(existing, incoming);
    expect(merged).toContain("**Tuổi**: 20");
    expect(merged).toContain("**Phe**: Học viện");
  });

  it("requires glossary markers and parses source-target lines", () => {
    expect(parseGlossaryResponse("###START###\n김철수 = Kim Cheol-su\n###END###")).toEqual([{ source: "김철수", target: "Kim Cheol-su" }]);
    expect(() => parseGlossaryResponse("김철수 = Kim Cheol-su")).toThrow(/START\/END/);
  });
});
