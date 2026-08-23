from __future__ import annotations

import asyncio  # Collected for the dynamically loaded Flow backend.
import base64  # Collected for the dynamically loaded Flow backend.
import dataclasses  # Collected for the dynamically loaded Flow backend.
import datetime  # Collected for the dynamically loaded Flow backend.
import hashlib
import json
import logging  # Collected for the dynamically loaded Flow backend.
import os
import runpy
import secrets  # Collected for the dynamically loaded Flow backend.
import shutil
import socket
import subprocess
import sys
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid  # Collected for the dynamically loaded Flow backend.
import zipfile
from pathlib import Path

# Imported explicitly so PyInstaller collects the HTTP stack used by the
# dynamically loaded Google Flow Python modules.
import httpx  # noqa: F401

# Imported explicitly so PyInstaller collects the pywebview/WebView2 stack used
# for the visible app window (the extension-host Chrome process is hidden now).
import webview  # noqa: F401


APP_NAME = "Blue Viral"
RUNTIME_VERSION = "0.1.0-portable-1"
APP_PORT = int(os.environ.get("BLUE_VIRAL_PORTABLE_APP_PORT", "3000"))
BRIDGE_PORT = int(os.environ.get("BLUE_VIRAL_PORTABLE_BRIDGE_PORT", "22222"))
APP_URL = f"http://127.0.0.1:{APP_PORT}"
BRIDGE_URL = f"http://127.0.0.1:{BRIDGE_PORT}/api/health"


def resource_root() -> Path:
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))


def app_root() -> Path:
    configured = Path(os.environ.get("BLUE_VIRAL_RUNTIME_ROOT", "")).resolve() if os.environ.get("BLUE_VIRAL_RUNTIME_ROOT") else None
    if configured is not None and (configured / "dist").is_dir():
        return configured
    direct = resource_root() / "app"
    if (direct / "dist").is_dir():
        return direct
    source_root = resource_root()
    if (source_root / "dist").is_dir():
        return source_root
    # A build without -CreateZipDistribution ships the runtime already unpacked in an
    # "app" folder next to the EXE (not inside PyInstaller's own onefile temp dir) so
    # there is never a first-launch extraction wait, even on a brand new build.
    exe_adjacent = Path(sys.executable).resolve().parent / "app"
    if (exe_adjacent / "dist").is_dir():
        return exe_adjacent

    archive_candidates = [
        source_root / "blue-viral-runtime.zip",
        Path(sys.executable).resolve().parent / "blue-viral-runtime.zip",
    ]
    archive = next((path for path in archive_candidates if path.is_file()), None)
    if archive is None:
        raise RuntimeError("The embedded Blue Viral runtime is missing")
    archive_hash = hashlib.sha256()
    with archive.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            archive_hash.update(chunk)
    archive_digest = archive_hash.hexdigest()
    expected_marker = f"{RUNTIME_VERSION}:{archive_digest}"
    # A fresh build can be started while an older portable build is still
    # running. Keep each immutable runtime in its own content-addressed folder
    # so Windows never has to delete files that Node/workerd currently lock.
    target = local_data_root() / "runtime" / f"{RUNTIME_VERSION}-{archive_digest[:16]}"
    marker = target / ".ready"
    if marker.is_file() and marker.read_text(encoding="utf-8", errors="replace").strip() == expected_marker:
        return target

    startup_notice = show_runtime_preparing_notice()

    runtime_parent = target.parent
    runtime_parent.mkdir(parents=True, exist_ok=True)
    completed_staging = next(
        (
            staged
            for staged in sorted(runtime_parent.glob(f"{target.name}.extracting-*"), key=lambda path: path.stat().st_mtime, reverse=True)
            if (staged / ".ready").is_file()
            and (staged / ".ready").read_text(encoding="utf-8", errors="replace").strip() == expected_marker
        ),
        None,
    )
    temporary = completed_staging or target.with_name(f"{target.name}.extracting-{os.getpid()}")
    if temporary.exists():
        if completed_staging is None:
            shutil.rmtree(temporary)
    else:
        temporary.mkdir(parents=True)
    if completed_staging is None:
        with zipfile.ZipFile(archive) as bundle:
            base = temporary.resolve()
            members = bundle.infolist()
            total_members = len(members)
            for index, member in enumerate(members, start=1):
                destination = (temporary / member.filename).resolve()
                if destination != base and base not in destination.parents:
                    raise RuntimeError("The embedded runtime contains an unsafe path")
                bundle.extract(member, temporary)
                if startup_notice is not None and (index % 25 == 0 or index == total_members):
                    startup_notice.update_progress(index, total_members)
        (temporary / ".ready").write_text(expected_marker, encoding="utf-8")
    last_error = None
    for _ in range(120):
        # Another launcher for the same build may have completed extraction
        # while this process was preparing its own staging directory.
        if marker.is_file() and marker.read_text(encoding="utf-8", errors="replace").strip() == expected_marker:
            if temporary.exists() and temporary != target:
                try:
                    shutil.rmtree(temporary)
                except OSError:
                    pass
            close_runtime_preparing_notice(startup_notice)
            return target
        try:
            temporary.replace(target)
            last_error = None
            break
        except (FileExistsError, PermissionError) as exc:
            last_error = exc
            time.sleep(0.5)
    if last_error is not None:
        close_runtime_preparing_notice(startup_notice)
        raise RuntimeError("Windows kept the updated runtime locked for more than 60 seconds") from last_error
    close_runtime_preparing_notice(startup_notice)
    return target


def local_data_root() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    root = base / APP_NAME
    root.mkdir(parents=True, exist_ok=True)
    return root


class RuntimeProgressWindow:
    """A small always-on-top window showing real extraction progress.

    Runs on the same thread as the extraction loop (Tk is not thread-safe
    to drive from a background thread); update_progress() pumps the Tk
    event loop itself, so no separate UI thread or window-handle polling
    is needed.
    """

    def __init__(self) -> None:
        self.root = None
        self._percent_var = None
        self._status_var = None
        self._progress = None
        try:
            import tkinter as tk
            from tkinter import ttk

            root = tk.Tk()
            root.title(f"{APP_NAME} - กำลังเตรียมโปรแกรม")
            root.configure(bg="#0a1e33")
            root.resizable(False, False)
            root.attributes("-topmost", True)
            width, height = 320, 246
            screen_w = root.winfo_screenwidth()
            screen_h = root.winfo_screenheight()
            root.geometry(f"{width}x{height}+{(screen_w - width) // 2}+{(screen_h - height) // 2}")

            style = ttk.Style(root)
            try:
                style.theme_use("clam")
            except Exception:
                pass
            style.configure(
                "BlueViral.Horizontal.TProgressbar",
                troughcolor="#16324d",
                background="#0867f7",
                bordercolor="#0a1e33",
                lightcolor="#0867f7",
                darkcolor="#0867f7",
                thickness=6,
            )

            tk.Label(root, text="▶ Blue Viral", font=("Segoe UI", 13, "bold"), fg="#f2f5fa", bg="#0a1e33").pack(pady=(20, 4))
            percent_var = tk.StringVar(value="0%")
            tk.Label(root, textvariable=percent_var, font=("Segoe UI", 26, "bold"), fg="#f2f5fa", bg="#0a1e33").pack(pady=(4, 2))
            tk.Label(root, text="กำลังเตรียม Blue Viral เฉพาะครั้งแรก", font=("Segoe UI", 9), fg="#aeb8c6", bg="#0a1e33").pack(pady=(0, 14))

            progress = ttk.Progressbar(
                root,
                style="BlueViral.Horizontal.TProgressbar",
                orient="horizontal",
                mode="determinate",
                length=260,
                maximum=100,
            )
            progress.pack(padx=30)

            status_var = tk.StringVar(value="กำลังแตกไฟล์ 0 / 0")
            tk.Label(root, textvariable=status_var, font=("Segoe UI", 9), fg="#aeb8c6", bg="#0a1e33").pack(pady=(6, 0))

            tk.Label(
                root,
                text="เสร็จแล้วหน้าต่างนี้จะปิดเอง แล้วโปรแกรมจะเปิดขึ้นเองได้เลย",
                font=("Segoe UI", 8),
                fg="#5b8ba8",
                bg="#0a1e33",
                wraplength=280,
                justify="center",
            ).pack(pady=(10, 0))

            root.update_idletasks()
            root.update()

            self.root = root
            self._percent_var = percent_var
            self._status_var = status_var
            self._progress = progress
        except Exception:
            self.root = None

    def update_progress(self, done: int, total: int) -> None:
        if self.root is None:
            return
        try:
            percent = int((done / total) * 100) if total else 0
            self._percent_var.set(f"{percent}%")
            self._progress["value"] = percent
            self._status_var.set(f"กำลังแตกไฟล์ {done:,} / {total:,}")
            self.root.update_idletasks()
            self.root.update()
        except Exception:
            self.root = None

    def close(self) -> None:
        if self.root is None:
            return
        try:
            self.root.destroy()
        except Exception:
            pass
        self.root = None


def show_runtime_preparing_notice() -> "RuntimeProgressWindow | None":
    if os.name != "nt" or "--smoke-test" in sys.argv[1:]:
        return None
    window = RuntimeProgressWindow()
    return window if window.root is not None else None


def close_runtime_preparing_notice(notice: "RuntimeProgressWindow | None") -> None:
    if notice is not None:
        notice.close()


def documents_media_root() -> Path:
    configured = os.environ.get("BLUE_VIRAL_DOCUMENTS_DIR", "").strip()
    documents = Path(configured) if configured else Path.home() / "Documents"
    return documents / APP_NAME / "Generated Media"


def file_sha256(path: Path) -> bytes:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.digest()


def migrate_legacy_media(state: Path) -> Path:
    source = state / "runtime-results"
    target = documents_media_root()
    target.mkdir(parents=True, exist_ok=True)
    if not source.is_dir() or source.resolve() == target.resolve():
        return target

    migration_stamp = time.strftime("%Y%m%d-%H%M%S")
    for source_file in sorted(path for path in source.rglob("*") if path.is_file()):
        relative = source_file.relative_to(source)
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            try:
                same_file = source_file.stat().st_size == destination.stat().st_size
                if same_file:
                    same_file = file_sha256(source_file) == file_sha256(destination)
                if same_file:
                    source_file.unlink()
                    continue
            except OSError:
                pass
            destination = destination.with_name(
                f"{destination.stem}-migrated-{migration_stamp}{destination.suffix}"
            )
            counter = 2
            while destination.exists():
                destination = destination.with_name(
                    f"{destination.stem}-{counter}{destination.suffix}"
                )
                counter += 1
        shutil.move(str(source_file), str(destination))

    for directory in sorted((path for path in source.rglob("*") if path.is_dir()), key=lambda path: len(path.parts), reverse=True):
        try:
            directory.rmdir()
        except OSError:
            pass
    try:
        source.rmdir()
    except OSError:
        pass
    return target


def configure_environment() -> dict[str, str]:
    root = app_root()
    state = local_data_root()
    media_dir = Path(os.environ.get("BLUE_VIRAL_MEDIA_DIR") or documents_media_root())
    media_dir.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env.update(
        {
            "HOST": "127.0.0.1",
            "PORT": str(APP_PORT),
            "BLUE_VIRAL_APP_URL": APP_URL,
            "BLUE_VIRAL_BRIDGE_PORT": str(BRIDGE_PORT),
            "BLUE_VIRAL_RUNTIME_ROOT": str(root),
            "BLUE_VIRAL_STATE_DIR": str(state),
            "BLUE_VIRAL_D1_STATE_DIR": str(state / "database"),
            "BLUE_VIRAL_MEDIA_DIR": str(media_dir),
            "BLUE_VIRAL_FLOW_REFERENCE_ROOT": str(root / "flow-media-runtime"),
            "BLUE_VIRAL_FLOW_REFERENCE_ROOTS": str(root / "flow-media-runtime" / "reference"),
            "BLUE_VIRAL_FLOW_ADAPTER_EXECUTABLE": sys.executable,
            "BLUE_VIRAL_FLOW_ADAPTER_ARGS_JSON": json.dumps(["--flow-adapter"]),
            "WRANGLER_WRITE_LOGS": "false",
            "WRANGLER_LOG_PATH": str(state / "logs" / "wrangler"),
            "MINIFLARE_REGISTRY_PATH": str(state / "database" / "registry"),
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
        }
    )
    return env


def run_flow_adapter() -> int:
    root = app_root()
    os.environ.update(configure_environment())
    # PyInstaller's windowed bootloader initializes standard streams as None.
    # The Bridge launches this mode with real pipes, so restore text wrappers
    # around those inherited handles before the adapter reads/writes `.buffer`.
    if sys.stdin is None:
        sys.stdin = open(0, "r", encoding="utf-8", errors="replace", closefd=False)
    if sys.stdout is None:
        sys.stdout = open(1, "w", encoding="utf-8", errors="replace", closefd=False)
    if sys.stderr is None:
        sys.stderr = open(2, "w", encoding="utf-8", errors="replace", closefd=False)
    runpy.run_path(str(root / "bridge" / "flow-direct-adapter.py"), run_name="__main__")
    return 0


def loading_page_html() -> str:
    """A tiny self-contained loading page, passed to pywebview as inline HTML so the
    window can open and finish its own cold start immediately, in parallel with the
    Node server/DB migration instead of waiting for them. Pages loaded this way get an
    opaque origin under WebView2 (fetch() to http:// origins is blocked outright), so
    unlike the old Chrome data: URL version this page does no polling of its own —
    startup_sequence() polls /api/health on its own background thread instead and
    calls window.load_url() once the app is ready.
    """
    return """<!doctype html><html><head><meta charset="utf-8">
<title>Blue Viral</title>
<style>
  html,body{height:100%;margin:0;background:#0a1e33;color:#5b8ba8;
    font-family:"Segoe UI",sans-serif;display:flex;align-items:center;
    justify-content:center;font-size:14px}
  .spin{width:22px;height:22px;margin-right:10px;border-radius:50%;
    border:2.5px solid rgba(91,139,168,.25);border-top-color:#5b8ba8;
    animation:sp .8s linear infinite}
  @keyframes sp{to{transform:rotate(360deg)}}
  .row{display:flex;align-items:center}
</style></head>
<body><div class="row"><div class="spin"></div><span>&#3585;&#3635;&#3621;&#3633;&#3591;&#3648;&#3611;&#3636;&#3604; Blue Viral&hellip;</span></div>
</body></html>"""


def find_chrome() -> Path | None:
    candidates = [
        Path(os.environ.get("PROGRAMFILES", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    return next((path for path in candidates if path.is_file()), None)


def port_is_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.4)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def find_free_port(preferred: int, span: int = 100) -> int:
    for port in range(preferred, preferred + span + 1):
        if not port_is_open(port):
            return port
    raise RuntimeError(f"No free port found near {preferred}")


def json_health(url: str, expected_service: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=1.5) as response:
            payload = json.loads(response.read(1024 * 1024).decode("utf-8"))
        healthy = payload.get("ok") is True or payload.get("status") == "ok"
        return healthy and payload.get("service") == expected_service
    except (OSError, ValueError, urllib.error.URLError):
        return False


def wait_until(predicate, children: list[subprocess.Popen], seconds: float, label: str) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        for child in children:
            if child.poll() is not None:
                raise RuntimeError(f"{label} stopped unexpectedly (exit {child.returncode})")
        if predicate():
            return
        time.sleep(0.25)
    raise RuntimeError(f"Timed out while waiting for {label}")


def terminate_tree(process: subprocess.Popen | None) -> None:
    if process is None or process.poll() is not None:
        return
    subprocess.run(
        ["taskkill", "/PID", str(process.pid), "/T", "/F"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


def copy_extension_to_stable_location(root: Path, state: Path) -> Path:
    source = root / "extension"
    target = state / "Blue Viral Main Extension"
    if source.is_dir():
        shutil.copytree(source, target, dirs_exist_ok=True)
    return target


def lifecycle(message: str) -> None:
    log = local_data_root() / "logs" / "portable-lifecycle.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as handle:
        handle.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")


def main() -> int:
    if "--flow-adapter" in sys.argv[1:]:
        return run_flow_adapter()

    root = app_root()
    lifecycle(f"launcher start smoke={'--smoke-test' in sys.argv[1:]} root={root}")
    state = local_data_root()
    os.environ["BLUE_VIRAL_MEDIA_DIR"] = str(migrate_legacy_media(state))

    # Prefer the default ports untouched; only hunt for a free one if something
    # else already holds it (and it isn't our own reusable instance answering health).
    global APP_PORT, APP_URL, BRIDGE_PORT, BRIDGE_URL
    if port_is_open(APP_PORT) and not json_health(f"{APP_URL}/api/health", "blue-viral"):
        APP_PORT = find_free_port(APP_PORT + 1)
        APP_URL = f"http://127.0.0.1:{APP_PORT}"
        lifecycle(f"app port busy; switched to {APP_PORT}")
    if port_is_open(BRIDGE_PORT) and not json_health(BRIDGE_URL, "blue-viral"):
        BRIDGE_PORT = find_free_port(BRIDGE_PORT + 1)
        BRIDGE_URL = f"http://127.0.0.1:{BRIDGE_PORT}/api/health"
        lifecycle(f"bridge port busy; switched to {BRIDGE_PORT}")

    env = configure_environment()
    node = root / "runtime" / "node.exe"
    vite = root / "node_modules" / "vite" / "bin" / "vite.js"
    wrangler = root / "node_modules" / "wrangler" / "bin" / "wrangler.js"
    bridge = root / "bridge" / "server.mjs"
    required = [node, vite, wrangler, bridge, root / "dist", root / "drizzle"]
    missing = [str(path) for path in required if not path.exists()]
    if missing:
        raise RuntimeError("Portable runtime is incomplete: " + ", ".join(missing))

    children: list[subprocess.Popen] = []
    app_process: subprocess.Popen | None = None
    bridge_process: subprocess.Popen | None = None
    chrome_process: subprocess.Popen | None = None
    window: "webview.Window | None" = None
    log_dir = state / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = open(log_dir / "portable-runtime.log", "a", encoding="utf-8", buffering=1)

    smoke_test = "--smoke-test" in sys.argv[1:]

    def startup_sequence() -> None:
        nonlocal app_process, bridge_process
        try:
            migration = subprocess.run(
                [
                    str(node),
                    str(wrangler),
                    "d1",
                    "migrations",
                    "apply",
                    "site-creator-d1",
                    "--local",
                    "--persist-to",
                    str(state / "database"),
                ],
                cwd=root,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                check=False,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            if migration.returncode != 0:
                raise RuntimeError("Database migration failed; see portable-runtime.log")

            if not json_health(f"{APP_URL}/api/health", "blue-viral"):
                app_process = subprocess.Popen(
                    [str(node), str(vite), "preview", "--host", "127.0.0.1", "--port", str(APP_PORT)],
                    cwd=root,
                    env=env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                )
                children.append(app_process)

            if not json_health(BRIDGE_URL, "blue-viral"):
                bridge_process = subprocess.Popen(
                    [str(node), str(bridge)],
                    cwd=root,
                    env=env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                )
                children.append(bridge_process)

            wait_until(lambda: json_health(f"{APP_URL}/api/health", "blue-viral"), children, 75, "Blue Viral app")
            wait_until(lambda: json_health(BRIDGE_URL, "blue-viral"), children, 30, "Blue Viral Bridge")
            lifecycle("startup sequence complete")
            if window is not None:
                window.load_url(APP_URL)
        except Exception as exc:
            lifecycle(f"startup sequence failed: {exc}")
            if window is not None:
                error_html = (
                    "<!doctype html><html><body style=\"background:#0a1e33;color:#ff8080;"
                    "font-family:'Segoe UI',sans-serif;padding:24px\">"
                    f"<b>Blue Viral could not start</b><p>{str(exc)}</p>"
                    "<p>Log: portable-runtime.log</p></body></html>"
                )
                try:
                    window.load_html(error_html)
                except Exception:
                    pass

    try:
        # Start the extension-host Chrome immediately, off-screen. It no longer shows
        # the app UI — that's a pywebview/WebView2 window now, a real native window
        # instead of a visible browser — but it still has to be a genuine, non-headless
        # Chrome with the extension loaded via --load-extension (headless breaks the
        # anti-bot-detection real-browser automation), so it's parked off the visible
        # desktop instead. Skipped for --smoke-test, which never opens one.
        if not smoke_test:
            chrome = find_chrome()
            if chrome is None:
                raise RuntimeError("Google Chrome is required for Blue Viral")
            extension_dir = copy_extension_to_stable_location(root, state)
            chrome_profile = state / "Chrome"
            chrome_profile.mkdir(parents=True, exist_ok=True)
            chrome_process = subprocess.Popen(
                [
                    str(chrome),
                    "about:blank",
                    "--window-position=-32000,-32000",
                    "--window-size=1024,768",
                    "--start-minimized",
                    f"--user-data-dir={chrome_profile}",
                    f"--load-extension={extension_dir}",
                    "--no-first-run",
                ],
                cwd=root,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
            )

        if smoke_test:
            startup_sequence()
            lifecycle("smoke health checks passed")
            return 0

        # The window opens immediately with a tiny self-polling loading page (inline
        # HTML, no server needed); startup_sequence() runs concurrently on a background
        # thread (migration + spawning app/bridge), so the window's own cold start
        # overlaps with that work instead of waiting for it. The loading page hands off
        # to the real app itself the moment /api/health reports ready.
        window = webview.create_window(
            APP_NAME,
            html=loading_page_html(),
            width=1365,
            height=860,
            x=20,
            y=20,
        )
        icon_path = root / "extension" / "icons" / "blue-viral.ico"
        webview.start(
            func=startup_sequence,
            gui="edgechromium",
            debug=False,
            icon=str(icon_path) if icon_path.is_file() else None,
        )
        return 0
    finally:
        lifecycle("cleanup chrome begin")
        terminate_tree(chrome_process)
        lifecycle("cleanup bridge begin")
        terminate_tree(bridge_process)
        lifecycle("cleanup app begin")
        terminate_tree(app_process)
        lifecycle("cleanup log begin")
        log_file.close()
        lifecycle("launcher finished")


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        error_log = local_data_root() / "logs" / "portable-startup-error.log"
        error_log.parent.mkdir(parents=True, exist_ok=True)
        error_log.write_text(traceback.format_exc(), encoding="utf-8")
        if "--flow-adapter" in sys.argv[1:]:
            payload = json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False) + "\n"
            try:
                os.write(1, payload.encode("utf-8"))
            except OSError:
                pass
            raise SystemExit(1)
        message = f"Blue Viral could not start:\n{exc}\n\nLog: {error_log}"
        try:
            import ctypes

            ctypes.windll.user32.MessageBoxW(0, message, APP_NAME, 0x10)
        except Exception:
            print(message, file=sys.stderr)
        raise SystemExit(1)
