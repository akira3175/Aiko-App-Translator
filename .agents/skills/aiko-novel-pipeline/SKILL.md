---
name: aiko-novel-pipeline
description: >-
  Direct Antigravity controller for Aiko App Translator novel projects in `truyen/`.
  Activate whenever the user asks to inspect novel progress, build or update glossary/context,
  analyze character profiles (`characters.json`), translate chapters, polish/edit translations,
  make surgical direct edits to translated chapters (`translated/*.md`) or `glossary.txt`,
  extract or update pronouns (`pronouns.json`), or review translated chapters (`review.json`)
  directly from Antigravity. Reuses 100% of the project's optimized Python `cores/` logic.
---

# Aiko Novel Pipeline — Direct Antigravity Controller

This skill lets you run all AI stages of **Aiko App Translator** directly inside Antigravity (zero external browser/CLI wrapper overhead, full visibility, parallel subagents) while **reusing 100% of the user's optimized Python code in `cores/` and `services/`**, and safely performing **surgical direct edits** on existing translations and glossary entries.

## Golden Rules (MUST FOLLOW)

1. **Use [aiko_bridge.py](./scripts/aiko_bridge.py) (`*-prepare` / `*-commit`) for full-stage generation and structured JSON stores**:
   - Use `translate-*` for untranslated chapters, `polish-*` for full-chapter rewrites, and `glossary-*` / `characters-*` / `pronouns-*` / `review-*` for batch extraction or quality reviews.
   - **NEVER edit `characters.md` directly** (it is a one-way read-only export regenerated from `characters.json`).
   - Do not hand-edit structured JSON stores (`characters.json`, `pronouns.json`, `review.json`, `context.json`) directly so schemas, chapter milestones (`vX_cY_sZ`), and user-locked fields stay intact.
2. **Use direct `edit_file` guarded by `edit-backup` + `edit-verify` for surgical edits on `translated/*.md` and `glossary.txt`**:
   - Prefer surgical `edit_file` over full-chapter `polish-*` whenever fixing specific `review.json` issues, smoothing isolated passages, refactoring character names/pronouns across chapters, or adding/updating a few `Raw = Dịch` lines in `glossary.txt`.
   - Mandatory 3-step workflow:
     1. Run `edit-backup` before modifying any file (blocks accidental overwrites when Web UI `.polish-review` is pending unless `--force` is passed).
     2. Read the matching `raw/<chapter>.md` passage (and `characters.md` / `pronouns.json` for gender and address) before applying `edit_file`; keep `# <Tiêu đề>` on line 1 and all `![...](...)` / `[img]...[/img]` tags intact.
     3. Run `edit-verify` immediately afterward (checks title/body structure, image tags vs backup/raw, leftover `__20AGE_*__` / `[[IMAGE_*]]` placeholders, `has_foreign`, and `glossary.txt` formatting; logs to `Nhật ký AI`). Add `--pending` if the user wants to review red/green inline diffs in the Web UI before saving.
3. **Always read 100% of every `*-prepare` prompt bundle before generating**:
   - Run `*-prepare` to generate the exact R19-masked, image-marker-tagged, glossary-filtered, character-snapshot-filtered prompt bundle into `<ArtifactDir>/scratch/<bundle>/`.
   - Read **100%** of `prompt.md` and every file listed in `"reference_files"` (`characters.md`, `pronouns_snapshot.json`). **If `read_file` truncates a long `prompt.md`, immediately read the remaining line ranges with `StartLine`/`EndLine` until EOF — never generate from a truncated prompt!**
   - Write your raw AI output (`###TITLE###...###END###`, `###START###...###END###`, or JSON) to `<bundle>/result.txt` and run `*-commit`.

---

## Bridge CLI Quick Reference

Script path: `.agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py`

### 1. Inspect Projects & Progress
```powershell
# List all projects in truyen/
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" status

# Detailed status for one project
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" status --project "<Tên truyện>"
```

### 2. Glossary / Context (`context.json` & `glossary.txt`)
Keep `--count` around **10–12 chapters** per batch (~30–40K chars) for fast, zero-truncation reads. For 50+ chapters, read [parallel_workflows.md](./references/parallel_workflows.md) to fan out parallel subagents!
```powershell
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" glossary-prepare --project "<Tên truyện>" --count 10 --out "<scratch>/glossary_b1"
# -> Read prompt.md completely, write ###START### ... ###END### to <scratch>/glossary_b1/result.txt
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" glossary-commit --project "<Tên truyện>" --bundle "<scratch>/glossary_b1" --in "<scratch>/glossary_b1/result.txt"
```

### 3. Character Profiles (`characters.json` & `characters.md`)
Run batches sequentially (`--count 8` or `10`) so canonical character IDs carry forward cleanly:
```powershell
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" characters-prepare --project "<Tên truyện>" --count 10 --out "<scratch>/chars_b1"
# -> Read prompt.md completely, write structured JSON updates to <scratch>/chars_b1/result.json
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" characters-commit --project "<Tên truyện>" --bundle "<scratch>/chars_b1" --in "<scratch>/chars_b1/result.json"
```

### 4. Translate Chapter (`translated/<chapter>.md`)
```powershell
# Omit --chapter to auto-pick the next untranslated chapter
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" translate-prepare --project "<Tên truyện>" --out "<scratch>/trans_1"
# -> Read prompt.md AND all reference_files (characters.md, pronouns_snapshot.json).
# -> Check meta.json: if `untranslated_r19` is non-empty, keep `__20AGE_XXXX__` intact in result.txt and write `<scratch>/trans_1/r19_map.json`.
# -> Write ###TITLE### ... ###CONTENT### ... ###END### to <scratch>/trans_1/result.txt
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" translate-commit --project "<Tên truyện>" --bundle "<scratch>/trans_1" --in "<scratch>/trans_1/result.txt"
```
- **Foreign character check**: If `translate-commit` exits with leftover foreign lines (`L12: ...`), fix those exact lines in `result.txt` and re-run `translate-commit`!

### 5. Polish + Pronoun Extraction (`polish` + `pronouns.json`)
```powershell
# Add --with-pronouns to extract ###PRONOUNS### in the same pass!
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" polish-prepare --project "<Tên truyện>" --chapter "v1_c1_s1.md" --with-pronouns --out "<scratch>/polish_1"
# -> Read prompt.md + characters.md, write ###TITLE### ... ###CONTENT### ... ###PRONOUNS### ... ###END### to result.txt
# -> Add --pending if the user wants to review paragraph diffs in the Web UI before overwriting!
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" polish-commit --project "<Tên truyện>" --bundle "<scratch>/polish_1" --in "<scratch>/polish_1/result.txt"
```

### 6. Standalone Pronouns or Quality Review
```powershell
# Standalone pronoun extraction
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" pronouns-prepare --project "<Tên truyện>" --chapter "v1_c1_s1.md" --out "<scratch>/pron_1"
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" pronouns-commit --project "<Tên truyện>" --bundle "<scratch>/pron_1" --in "<scratch>/pron_1/result.json"

# Quality review (updates review.json & manual_check.json)
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" review-prepare --project "<Tên truyện>" --chapter "v1_c1_s1.md" --out "<scratch>/rev_1"
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" review-commit --project "<Tên truyện>" --bundle "<scratch>/rev_1" --in "<scratch>/rev_1/result.json"
```

### 7. Surgical Direct Edits (`translated/*.md` & `glossary.txt`)
Use this fast path instead of full-chapter `polish-*` when fixing targeted `review.json` issues, tweaking specific lines, updating pronouns/terms across chapters, or adding/updating a few `Raw = Dịch` entries in `glossary.txt`:
```powershell
# 1. Create safety snapshots in translated/.edit-backup/ (and/or glossary.txt.bak)
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" edit-backup --project "<Tên truyện>" --chapter "v1_c1_s1.md" "v1_c2_s1.md" --glossary
# Or backup all existing translated chapters at once before a cross-chapter search-and-edit:
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" edit-backup --project "<Tên truyện>" --all --glossary

# 2. Inspect raw/<chapter>.md + characters.md / pronouns.json, then apply surgical `edit_file` edits
#    directly to `truyen/<Tên truyện>/translated/<chapter>.md` and/or `glossary.txt`.

# 3. Verify structure, image tags, placeholder safety, foreign chars, and glossary format:
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" edit-verify --project "<Tên truyện>"
# Or push the verified diff into Web UI (.polish-review) for red/green visual review before saving:
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" edit-verify --project "<Tên truyện>" --pending

# 4. Rollback any chapter(s) or glossary.txt from the edit-backup snapshots if needed:
python ".agents/skills/aiko-novel-pipeline/scripts/aiko_bridge.py" edit-rollback --project "<Tên truyện>" --all --glossary
```

---

## Scaling Up to Hundreds of Chapters

Whenever the user asks to process a large batch (e.g. >20 chapters of Glossary, Review, multi-chapter Translation, or cross-chapter Surgical Edits), read **[parallel_workflows.md](./references/parallel_workflows.md)** first for exact parallel subagent fan-out, harmonization, and R19 handling procedures.
