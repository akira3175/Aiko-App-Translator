import json
import re
import subprocess
import unittest
from pathlib import Path


class FrontendRuntimeTests(unittest.TestCase):
    def test_ai_import_controls_settings_and_error_recovery(self):
        from services.settings_schema import SETTING_DEFAULTS, SETTING_LABELS, SETTING_META
        items = [{'key': key, 'value': value, 'default': value,
                  'label': SETTING_LABELS[key], 'type': 'text',
                  **SETTING_META.get(key, {'group': 'general'})}
                 for key, value in SETTING_DEFAULTS.items()]
        result = subprocess.run(
            ['node', 'tests/ai_import_ui_check.mjs'],
            cwd=Path(__file__).resolve().parents[1], input=json.dumps(items),
            capture_output=True, text=True, encoding='utf-8', timeout=15,
        )
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        self.assertIn('ai-import-ui-ok', result.stdout)

    def test_app_modules_initialize_without_runtime_error(self):
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run(
            ["node", "tests/frontend_runtime_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("runtime-import-ok", result.stdout)

    def test_character_editor_workflow(self):
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run(
            ["node", "tests/character_editor_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("character-editor-check-ok", result.stdout)

    def test_raw_editor_unlock_replace_cancel_and_save_workflow(self):
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run(
            ["node", "tests/raw_editor_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("raw-editor-check-ok", result.stdout)

    def test_project_loading_delay_retry_and_stale_completion(self):
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run(
            ["node", "tests/project_loading_check.mjs"], cwd=root,
            capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_web_review_hides_parallel_workers(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "pipeline.js").read_text(
            encoding="utf-8"
        )
        settings_script = (root / "web" / "features" / "settings.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("filter(([id])=>id!=='workers')", script)
        self.assertIn("config.workers=1", script)
        self.assertIn("xử lý tuần tự từng chương", script)
        self.assertIn("function render(nextItems)", settings_script)
        self.assertIn("let activeGroup='pipeline'", settings_script)
        self.assertIn("items=nextItems", settings_script)
        self.assertNotIn("items=items", settings_script)
        self.assertIn("const button=$('#savePythonSettings')", settings_script)
        self.assertIn("const button=$('#resetPythonSettings')", settings_script)
        self.assertNotIn("const button=$('#save')", settings_script)
        self.assertNotIn("const button=$('#reset')", settings_script)

    def test_editor_review_uses_the_configured_review_provider(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "project-memory.js").read_text(
            encoding="utf-8"
        )
        app = (root / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn("review_provider:getSetting('pipeline_review_provider')", script)
        self.assertIn("review_stage_model:getSetting('pipeline_review_model')", script)
        self.assertIn("review_stage_thinking:getSetting('pipeline_review_thinking')", script)
        self.assertIn("getSetting:key=>settingsFeature.getValue(key)", app)

    def test_hako_edit_uses_injected_project_and_pipeline_dependencies(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "hako-edit.js").read_text(
            encoding="utf-8"
        )
        app = (root / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn("executePipeline,getProject,getTargets", script)
        self.assertIn("hako-public-url:${getProject()||''}", script)
        self.assertNotIn("hako-public-url:${state.project||''}", script)
        self.assertIn(
            "createHakoEditFeature({api,escapeHtml,executePipeline:(...args)=>pipelineFeature.execute(...args)",
            app,
        )

    def test_console_only_follows_output_when_reader_is_near_bottom(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "pipeline.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("let consoleFollowOutput=true", script)
        self.assertIn("consoleFollowOutput=distanceFromBottom<=24", script)
        self.assertIn("const shouldFollow=consoleFollowOutput&&distanceFromBottom<=24", script)
        self.assertIn("if(shouldFollow)output.scrollTop=output.scrollHeight", script)
        self.assertIn("else output.scrollTop=previousTop", script)

    def test_pipeline_model_sources_reference_available_settings(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "settings.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("context:['context_model','gemini_api_thinking']", script)
        self.assertIn("characters:['translate_model','gemini_api_thinking']", script)
        self.assertNotIn("characters:['character_model'", script)
        self.assertIn("pronouns:['ai_studio_pronoun_model','ai_studio_thinking']", script)
        self.assertIn("review:['ai_studio_review_model','ai_studio_thinking']", script)
        self.assertIn("default:sourceModel?.default||''", script)

    def test_focus_mode_fills_viewport_and_restores_short_label(self):
        root = Path(__file__).resolve().parents[1]
        editor_script = (root / "web" / "features" / "editor.js").read_text(
            encoding="utf-8"
        )
        styles = (root / "web" / "ui-refinement.css").read_text(
            encoding="utf-8"
        )
        self.assertIn("?'Thoát tập trung':'Tập trung'", editor_script)
        self.assertIn("body.focus #workspaceView.active {\n  height: 100dvh;", styles)
        self.assertIn("body.focus #workspaceView.active .editor-grid {\n  height: auto;", styles)

    def test_gemini_api_streaming_opens_the_existing_job_event_stream(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "pipeline.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("config.gemini_api_streaming=saved('gemini_api_streaming')||'off'", script)
        self.assertIn("config.gemini_api_streaming==='on'", script)
        self.assertIn("if(streaming)openNovelEventStream(kind)", script)

    def test_job_events_refresh_review_and_open_ai_log_only(self):
        root = Path(__file__).resolve().parents[1]
        script = (root / "web" / "features" / "pipeline.js").read_text(
            encoding="utf-8"
        )
        app = (root / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn("if(event.type==='review_saved'){reviewsChanged=true;continue;}", script)
        self.assertIn("if(reviewsChanged)await loadReviews", script)
        self.assertIn("if(aiLogsChanged&&$('#aiLogDrawer').classList.contains('open'))", script)
        self.assertIn("{aiLogFeature,api,editorRuntime", app)

    def test_sakuga_vfx_interactions_and_editor_isolation(self):
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run(
            ["node", "tests/sakuga_vfx_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("sakuga-vfx-check-ok", result.stdout)

    def test_library_defaults_to_visible_with_hidden_escape_hatch(self):
        root = Path(__file__).resolve().parents[1]
        html = (root / "web" / "index.html").read_text(encoding="utf-8")
        self.assertIn('<select id="libraryFilter"><option value="visible" selected>Đang hiện</option>', html)
        result = subprocess.run(
            ["node", "tests/library_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("library-check-ok", result.stdout)

    def test_help_topics_and_page_help_cover_all_views(self):
        root = Path(__file__).resolve().parents[1]
        html = (root / "web" / "index.html").read_text(encoding="utf-8")
        page_help_js = (root / "web" / "features" / "page-help.js").read_text(encoding="utf-8")
        app_js = (root / "web" / "app.js").read_text(encoding="utf-8")

        topic_buttons = set(re.findall(r'data-help-topic-button="([^"]+)"', html))
        topic_articles = set(re.findall(r'<article[^>]*id="help-([^"]+)"[^>]*data-help-topic', html))
        self.assertEqual(topic_buttons, topic_articles)
        self.assertGreaterEqual(len(topic_buttons), 10)

        html_views = set(re.findall(r'<section class="view[^"]*" id="([A-Za-z0-9]+)View"', html))
        page_help_keys = set(re.findall(r'^\s{2}([A-Za-z0-9]+):\s*\[', page_help_js, flags=re.MULTILINE))
        self.assertTrue(html_views <= page_help_keys, html_views - page_help_keys)

        help_views = set(re.findall(r'data-help-view="([^"]+)"', html))
        self.assertTrue(help_views <= html_views, help_views - html_views)

        help_actions = set(re.findall(r'data-help-action="([^"]+)"', html))
        for action in help_actions:
            self.assertIn(f"'{action}'", app_js)


if __name__ == "__main__":
    unittest.main()
