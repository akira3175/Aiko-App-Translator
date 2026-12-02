"""Project image shelf and Markdown references."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import io
import json
import os
import re
import threading
from pathlib import Path
from urllib.parse import quote

from PIL import Image

LOCAL = re.compile(r"[\w.-]+\.(?:png|jpe?g|gif|webp|svg)", re.I)
REMOTE = re.compile(r"!\[[^\]\n]*\]\((https?://[^\s)]+)\)|\[img(?:=[^\]]+)?\](https?://[^\s\[]+)\[/img\]", re.I)
DEFAULT_CACHE_PATH = Path(__file__).resolve().parents[2] / "up" / "image_cache.json"
_CACHE_LOCK = threading.Lock()
_MIME_TYPES = {
    "webp": "image/webp",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "gif": "image/gif",
    "svg": "image/svg+xml",
}


def load_image_cache(cache_path: Path | None = None) -> dict[str, str]:
    path = Path(cache_path) if cache_path is not None else DEFAULT_CACHE_PATH
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError, TypeError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {
        str(k): str(v).strip()
        for k, v in data.items()
        if isinstance(k, str) and isinstance(v, str) and v.strip()
    }


def save_image_cache(cache: dict[str, str], cache_path: Path | None = None) -> None:
    path = Path(cache_path) if cache_path is not None else DEFAULT_CACHE_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def lookup_cached_r2_url(cache: dict[str, str], project_name: str, image_path: Path) -> str:
    exact_key = f"{project_name}|{os.path.abspath(image_path)}"
    if exact_key in cache:
        return cache[exact_key]
    prefix = f"{project_name}|"
    suffix = f"/image/{image_path.name}".casefold()
    for key, url in cache.items():
        if not key.startswith(prefix):
            continue
        cached_path = key[len(prefix):].replace("\\", "/").casefold()
        if cached_path.endswith(suffix):
            return url
    return ""


def image_folder(project):
    folder = project / "image"
    if not project.is_dir() or folder.resolve().parent != project.resolve():
        raise ValueError("Thư mục ảnh không hợp lệ")
    return folder


def _local_image_paths(project: Path) -> list[Path]:
    folder = image_folder(project)
    if not folder.is_dir():
        return []
    folder_resolved = folder.resolve()
    return [
        path
        for path in sorted(folder.glob("*"))
        if LOCAL.fullmatch(path.name) and path.is_file() and path.resolve().parent == folder_resolved
    ]


def list_images(project, *, cache_path: Path | None = None):
    cache = load_image_cache(cache_path)
    items = {}
    for path in _local_image_paths(project):
        url = f"/api/image/{quote(path.name)}?project={quote(project.name)}"
        items[url] = dict(
            name=path.name,
            url=url,
            markup=f"![{path.stem}](../image/{path.name})",
            remote_url=lookup_cached_r2_url(cache, project.name, path),
        )
    for subdir in ("raw", "translated"):
        for path in sorted((project / subdir).glob("*.md")):
            if path.resolve().parent != (project / subdir).resolve():
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
            for name in re.findall(r"!\[[^\]\n]*\]\((?:\.\./)?image/([\w.-]+)\)", text):
                item = items.get(f"/api/image/{quote(name)}?project={quote(project.name)}")
                if item is not None:
                    item.setdefault("chapters", set()).add(path.stem)
            for match in REMOTE.finditer(text):
                url = match.group(1) or match.group(2)
                item = items.setdefault(
                    url,
                    dict(name=path.name, url=url, markup=match.group(), remote_url=url),
                )
                item.setdefault("chapters", set()).add(path.stem)
    for item in items.values():
        item["chapters"] = sorted(item.get("chapters", ()))
    return list(items.values())


def project_r2_image_map(project: Path, *, cache_path: Path | None = None) -> dict[str, str]:
    if not project.is_dir() or not (project / "image").is_dir():
        return {}
    cache = load_image_cache(cache_path)
    mapping: dict[str, str] = {}
    for path in _local_image_paths(project):
        remote_url = lookup_cached_r2_url(cache, project.name, path)
        if remote_url:
            mapping[path.name] = remote_url
    return mapping


def upload_project_images(
    project: Path,
    *,
    configuration,
    boto3_module,
    cache_path: Path | None = None,
    max_workers: int = 4,
) -> dict:
    settings = {
        **configuration.setting_defaults,
        **configuration.saved_settings(),
    }
    account_id = str(settings.get("r2_account_id", "")).strip()
    access_key_id = str(settings.get("r2_access_key_id", "")).strip()
    secret_access_key = str(settings.get("r2_secret_access_key", "")).strip()
    bucket = str(settings.get("r2_bucket", "")).strip()
    public_url = str(settings.get("r2_public_url", "")).strip().rstrip("/")
    if not all((account_id, access_key_id, secret_access_key, bucket, public_url)):
        raise ValueError("Chưa cấu hình đầy đủ Cloudflare R2 trong Cài đặt → Xuất bản.")
    if boto3_module is None:
        raise ValueError("Thiếu boto3; hãy cài đặt requirements-portable.txt.")

    local_paths = _local_image_paths(project)
    with _CACHE_LOCK:
        cache = load_image_cache(cache_path)
        cached_paths = []
        pending_paths = []
        for path in local_paths:
            if lookup_cached_r2_url(cache, project.name, path):
                cached_paths.append(path)
            else:
                pending_paths.append(path)

    uploaded_count = 0
    if pending_paths:
        try:
            client = boto3_module.client(
                "s3",
                endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                region_name="auto",
            )
        except Exception as exc:
            raise ValueError(f"Không thể khởi tạo kết nối R2: {exc}") from exc

        def upload_one(local_path: Path) -> str:
            ext = local_path.suffix.lstrip(".").lower()
            mime = _MIME_TYPES.get(ext, "application/octet-stream")
            object_key = f"novel/{project.name}/{local_path.name}"
            client.put_object(
                Bucket=bucket,
                Key=object_key,
                Body=local_path.read_bytes(),
                ContentType=mime,
            )
            img_url = f"{public_url}/{quote(object_key, safe='/')}"
            cache_key = f"{project.name}|{os.path.abspath(local_path)}"
            with _CACHE_LOCK:
                latest_cache = load_image_cache(cache_path)
                latest_cache[cache_key] = img_url
                save_image_cache(latest_cache, cache_path)
            return img_url

        failures: list[str] = []
        workers = max(1, min(int(max_workers or 1), len(pending_paths)))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            future_map = {pool.submit(upload_one, path): path for path in pending_paths}
            for future in as_completed(future_map):
                path = future_map[future]
                try:
                    future.result()
                    uploaded_count += 1
                except Exception as exc:
                    failures.append(f"{path.name}: {exc}")

        if failures:
            raise ValueError(
                f"Đã upload {uploaded_count}/{len(pending_paths)} ảnh mới; "
                f"lỗi {len(failures)} ảnh: {failures[0]}"
            )

    return {
        "ok": True,
        "total": len(local_paths),
        "uploaded": uploaded_count,
        "cached": len(cached_paths),
        "items": list_images(project, cache_path=cache_path),
        "image_urls": project_r2_image_map(project, cache_path=cache_path),
    }


def add_image(project, name, data):
    folder = image_folder(project)
    try:
        with Image.open(io.BytesIO(data)) as image:
            ext = {"JPEG":"jpg", "PNG":"png", "GIF":"gif", "WEBP":"webp"}[image.format]
            image.verify()
    except (OSError, KeyError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Chọn ảnh JPG, PNG, GIF hoặc WebP hợp lệ") from exc
    stem = re.sub(r"[^\w-]+", "-", Path(name).stem)[:60].strip("-") or "anh"
    filename = f"{stem}-{hashlib.sha256(data).hexdigest()[:12]}.{ext}"
    folder.mkdir(exist_ok=True)
    try:
        with (folder / filename).open("xb") as out:
            out.write(data)
    except FileExistsError:
        pass
    return filename
