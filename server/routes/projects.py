"""Project, chapter, image, import, and export HTTP routes."""

import json
import mimetypes
import shutil
import os
from services.library.catalog import catalog, hidden_projects, set_hidden
from services.importing.uploads import write_upload
from dataclasses import dataclass
from http import HTTPStatus
from urllib.parse import unquote
from services.library.image_shelf import add_image, list_images, project_r2_image_map
from services.library.raw_editor import save_raw_chapter
from services.cloudflare.reader import reader_action
from services.reviews import offline
from services.library.replacement import batch_replace
from services.library.search import search_chapters
from cores.chapters.history import history
from services.polish_review import ReviewConflict, change_review, load_review, save_translation


@dataclass(frozen=True)
class ProjectRoutes:
    root: object
    library: object
    projects: object
    chapters: object
    project_folders: object
    safe_project: object
    validate_project_name: object
    safe_file: object
    safe_image: object
    read_text: object
    chapter_images: object
    word_count: object
    export_book: object
    import_preview: object
    import_confirm: object
    import_cancel: object
    upload_shelf_images: object = None
    project_image_urls: object = None
    active_project_job: object = None

    def handle_get(self, handler, path, query):
        project = query.get("project", [""])[0]
        if path == "/api/image-shelf":
            try:
                project_path = self.safe_project(project)
                url_loader = self.project_image_urls or project_r2_image_map
                handler.json_response(
                    {
                        "items": list_images(project_path),
                        "image_urls": url_loader(project_path)
                        if project_path.is_dir()
                        else {},
                    }
                )
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/story-search":
            try:
                raw, translated = self.project_folders(project)
                handler.json_response(search_chapters(raw, translated, self.safe_file, self.read_text, query))
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/projects":
            handler.json_response({"items": self.projects(), "hidden": sorted(hidden_projects(self.library))})
            return True
        if path == "/api/library":
            try:
                handler.json_response({"items": catalog(self.library), "can_open_folder": os.name == 'nt' and handler.is_loopback()})
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/chapters":
            try:
                items = self.chapters(project)
                handler.json_response(
                    {
                        "items": items,
                        "total": len(items),
                        "translated": sum(item["translated"] for item in items),
                    }
                )
            except ValueError as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path.startswith("/api/translation-history/"):
            try:
                _, translated = self.project_folders(project)
                target = self.safe_file(translated, unquote(path.rsplit("/", 1)[-1]))
                handler.json_response(history(target, query.get("version", [""])[0]))
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path.startswith("/api/chapter/"):
            name = unquote(path.rsplit("/", 1)[-1])
            try:
                project_path = self.safe_project(project)
                url_loader = self.project_image_urls or project_r2_image_map
                raw, translated = self.project_folders(project)
                raw_path = self.safe_file(raw, name)
                translated_path = self.safe_file(translated, name)
                raw_text = self.read_text(raw_path) if raw_path.exists() else ""
                handler.json_response(
                    {
                        "name": name,
                        "raw": raw_text,
                        "translated": self.read_text(translated_path)
                        if translated_path.exists()
                        else "",
                        "images": self.chapter_images(project, raw_text),
                        "image_urls": url_loader(project_path)
                        if project_path.is_dir()
                        else {},
                        "polish_review": load_review(translated_path),
                    }
                )
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path.startswith("/api/image/"):
            try:
                target = self.safe_image(project, unquote(path.rsplit("/", 1)[-1]))
                if not target.is_file():
                    raise ValueError("Image not found")
                data = target.read_bytes()
                handler.send_response(HTTPStatus.OK)
                handler.send_header(
                    "Content-Type",
                    mimetypes.guess_type(target.name)[0]
                    or "application/octet-stream",
                )
                handler.send_header("Content-Length", str(len(data)))
                handler.send_header("Cache-Control", "private, max-age=3600")
                handler.end_headers()
                handler.wfile.write(data)
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.NOT_FOUND)
            return True
        return False

    def handle_post(self, handler, path, query):
        project = query.get("project", [""])[0]
        if path == "/api/reader":
            host = handler.headers.get("Host", "")
            origin = handler.headers.get("Origin", "")
            if (not handler.is_loopback() or host.split(":")[0] not in ("127.0.0.1", "localhost")
                    or (origin and origin != "http://" + host)
                    or not handler.headers.get("Content-Type", "").startswith("application/json")):
                handler.json_response({"error": "Chỉ quản lý Reader trên PC chạy Aiko."}, HTTPStatus.FORBIDDEN)
                return True
            try:
                handler.json_response(reader_action(self, project, handler.body()))
            except (OSError, ValueError, KeyError, ImportError, EOFError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/story-replace":
            try:
                payload = handler.body()
                if not isinstance(payload, dict):
                    raise ValueError("Dữ liệu không hợp lệ.")
                if payload.get("action") != "status" and self.active_project_job and self.active_project_job(project):
                    raise ValueError("Hãy chờ tác vụ đang chạy trên truyện hoàn tất.")
                _, translated = self.project_folders(project)
                handler.json_response(batch_replace(self.safe_project(project), translated, self.safe_file, payload))
            except (OSError, ValueError, EOFError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path in {"/api/quality/scan", "/api/quality/ignore"}:
            try:
                root = self.safe_project(project)
                payload = handler.body()
                if not root.is_dir() or not isinstance(payload, dict):
                    raise ValueError("Truyện hoặc yêu cầu không hợp lệ")
                if path.endswith("/scan"):
                    result = offline.scan(root, self.project_folders(project), payload.get("names"),
                                          self.safe_file, self.read_text)
                else:
                    result = offline.set_ignored(root, payload.get("id"), payload.get("ignored"))
                handler.json_response(result)
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/image-shelf/upload-r2":
            try:
                if self.upload_shelf_images is None:
                    raise ValueError("Chưa khởi tạo dịch vụ upload ảnh R2")
                handler.json_response(self.upload_shelf_images(self.safe_project(project)))
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/image-shelf":
            try:
                length = int(handler.headers.get("Content-Length", 0))
                if not 0 < length <= 20 * 1024 * 1024:
                    raise ValueError("Chọn ảnh có dung lượng tối đa 20 MB")
                data = handler.rfile.read(length)
                if len(data) != length:
                    raise ValueError("Tải ảnh chưa hoàn tất")
                name = add_image(self.safe_project(project), query.get("name", ["anh"])[0], data)
                handler.json_response({"name": name}, HTTPStatus.CREATED)
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path.startswith("/api/polish-review/"):
            try:
                _, translated = self.project_folders(project)
                target = self.safe_file(translated, unquote(path.rsplit("/", 1)[-1]))
                handler.json_response(change_review(target, handler.body()))
            except ReviewConflict as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.CONFLICT)
            except (ValueError, OSError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == '/api/library/visibility':
            try:
                handler.json_response(set_hidden(self.library, project, handler.body().get('hidden')))
            except (ValueError, OSError) as exc:
                handler.json_response({'error': str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == '/api/library/open-folder':
            if not handler.is_loopback():
                handler.json_response({'error': 'Mở thư mục cần dùng app trên máy tính đang lưu truyện.'}, HTTPStatus.FORBIDDEN)
                return True
            try:
                target = self.safe_project(project)
                if project not in self.projects() or not target.is_dir():
                    raise ValueError('Không tìm thấy thư mục truyện')
                if os.name != 'nt':
                    raise ValueError('Mở thư mục hiện hỗ trợ Windows')
                os.startfile(str(target))
                handler.json_response({'ok': True})
            except (ValueError, OSError) as exc:
                handler.json_response({'error': str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/export-book":
            try:
                body, content_type, filename = self.export_book(project, handler.body())
                handler.download_response(body, content_type, filename)
            except (ValueError, OSError, json.JSONDecodeError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/chapters/import-preview":
            try:
                source_format = query.get("format", ["epub"])[0].lower()
                segment_limit = int(query.get("segment_limit", ["5000"])[0])
                content = self._upload_body(handler)
                handler.json_response(
                    self.import_preview(
                        project, source_format, segment_limit, content,
                        **({'split_method': query['split_method'][0]} if 'split_method' in query else {}),
                    )
                )
            except Exception as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/chapters/import-confirm":
            try:
                handler.json_response(self.import_confirm(project, handler.body()))
            except Exception as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        if path == "/api/chapters/import-cancel":
            request = handler.body()
            handler.json_response(self.import_cancel(request.get("token", "")))
            return True
        if path == "/api/projects":
            self._create_project(handler, query)
            return True
        if path.startswith("/api/chapter/"):
            name = unquote(path.rsplit("/", 1)[-1])
            try:
                payload = handler.body()
                if not isinstance(payload, dict):
                    raise ValueError("Dữ liệu chương không hợp lệ")
                if "raw" in payload and "translated" not in payload:
                    if self.active_project_job:
                        running = self.active_project_job(project)
                        if running:
                            handler.json_response(
                                {
                                    "error": f"Đang có tác vụ ({running}) chạy trên truyện này. Hãy chờ tác vụ hoàn tất trước khi sửa bản gốc."
                                },
                                HTTPStatus.CONFLICT,
                            )
                            return True
                    project_path = self.safe_project(project)
                    if not project_path.is_dir():
                        raise ValueError("Không tìm thấy truyện")
                    raw_dir, translated_dir = self.project_folders(project)
                    raw_target = self.safe_file(raw_dir, name)
                    translated_target = self.safe_file(translated_dir, name)
                    if not raw_target.is_file() and not translated_target.is_file():
                        raise ValueError("Không tìm thấy chương")
                    formatted = save_raw_chapter(raw_target, payload.get("raw"))
                    has_translation = (
                        translated_target.is_file()
                        and translated_target.stat().st_size > 10
                    )
                    handler.json_response(
                        {
                            "ok": True,
                            "raw": formatted,
                            "words": self.word_count(raw_target),
                            "images": self.chapter_images(project, formatted),
                            "has_translation": has_translation,
                        }
                    )
                    return True
                _, translated = self.project_folders(project)
                target = self.safe_file(translated, name)
                target.parent.mkdir(parents=True, exist_ok=True)
                save_translation(target, str(payload.get("translated", "")), payload.get("autosave") is True, payload.get("expected"))
                handler.json_response({"ok": True, "words": self.word_count(target)})
            except (ValueError, OSError, json.JSONDecodeError) as exc:
                handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return True
        return False

    @staticmethod
    def _upload_body(handler):
        length = int(handler.headers.get("Content-Length", 0))
        if length <= 0:
            raise ValueError("File trống hoặc dung lượng không hợp lệ")

        def chunks():
            remaining = length
            while remaining:
                chunk = handler.rfile.read(min(remaining, 1024 * 1024))
                if not chunk:
                    raise ValueError("Tải file chưa hoàn tất; hãy thử nhập lại")
                remaining -= len(chunk)
                yield chunk

        return chunks()

    def _create_project(self, handler, query):
        project_path = None
        created_project = False
        try:
            name = self.validate_project_name(query.get("name", [""])[0])
            volume = int(query.get("volume", ["1"])[0])
            segment_limit = int(query.get("segment_limit", ["5000"])[0])
            source_format = query.get("format", ["epub"])[0].lower()
            project_path = self.safe_project(name)
            if project_path.exists():
                raise ValueError(f"Truyện “{name}” đã tồn tại")
            if volume < 0:
                raise ValueError("Volume không hợp lệ")
            if source_format not in {"epub", "txt"}:
                raise ValueError("Chỉ hỗ trợ file EPUB hoặc TXT")
            if not 500 <= segment_limit <= 50000:
                raise ValueError("Giới hạn segment phải từ 500 đến 50.000")
            content = self._upload_body(handler)
            project_path.mkdir(parents=True)
            created_project = True
            (project_path / "translated").mkdir()
            upload = project_path / f".import.{source_format}"
            write_upload(upload, content)
            from services.importing.chapters import _splitter
            splitter = _splitter(source_format, query.get('split_method', ['auto'])[0])
            result = splitter(
                str(upload),
                volume,
                str(self.root),
                project_dir=str(project_path),
                segment_limit=segment_limit,
                return_details=True,
            )
            upload.unlink(missing_ok=True)
            if result["segments"] <= 0:
                raise ValueError(
                    f"Không tách được chương nào từ {source_format.upper()}"
                )
            handler.json_response(
                {"ok": True, "project": name, **result}, HTTPStatus.CREATED
            )
        except Exception as exc:
            if created_project and project_path is not None and project_path.exists():
                resolved_project = project_path.resolve()
                if resolved_project.parent == self.library.resolve():
                    shutil.rmtree(resolved_project)
            handler.json_response({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
