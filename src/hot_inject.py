"""Live CDP Hot-Injector for Antigravity Enhance Suite (Windows & macOS)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import socket
import struct
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional

HEX64_RE = re.compile(r"^[0-9a-f]{64}$", re.IGNORECASE | re.ASCII)


def default_session_dir() -> Path:
    env_dir = os.environ.get("AGY_ENHANCE_DIR")
    if env_dir:
        return Path(env_dir)
    return Path.home() / ".gemini" / "agy-enhance"


def is_valid_loopback_hub_url(url: str, expected_origin: Optional[str] = None) -> bool:
    if not isinstance(url, str) or not url:
        return False
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        return False
    if parsed.hostname != "127.0.0.1":
        return False
    try:
        port = parsed.port
    except ValueError:
        return False
    if port is None or not (1 <= port <= 65535):
        return False
    if parsed.netloc != f"127.0.0.1:{port}":
        return False
    if expected_origin is not None:
        if f"{parsed.scheme}://{parsed.netloc}" != expected_origin:
            return False
    return True


def load_live_hub_session(runtime_dir: Path) -> Optional[dict]:
    session_file = runtime_dir / "live_hub_session.json"
    if not session_file.exists():
        return None
    try:
        data = json.loads(session_file.read_text(encoding="utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    origin = data.get("origin")
    nonce = data.get("nonce")
    if not isinstance(origin, str) or not is_valid_loopback_hub_url(origin):
        return None
    if not isinstance(nonce, str) or not HEX64_RE.fullmatch(nonce):
        return None
    return {"origin": origin, "nonce": nonce, "pid": data.get("pid")}


def compute_hot_inject_mac(nonce: str, origin: str, challenge: str) -> str:
    return hmac.new(
        nonce.encode("utf-8"),
        f"{origin}:{challenge}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def build_hot_inject_verify_expression(challenge: str, expected_origin: str) -> str:
    challenge_js = json.dumps(challenge)
    expected_origin_js = json.dumps(expected_origin)
    return (
        "(async () => {\n"
        "  const loc = globalThis.location;\n"
        f"  const expectedOrigin = {expected_origin_js};\n"
        "  if (!loc || loc.origin !== expectedOrigin) {\n"
        "    return { ok: false, reason: 'origin-mismatch' };\n"
        "  }\n"
        "  const bridge = globalThis.__AGY_BRIDGE__;\n"
        "  if (!bridge || typeof bridge.verifyHotInjectTarget !== 'function') {\n"
        "    return { ok: false, reason: 'missing-verify-bridge' };\n"
        "  }\n"
        "  try {\n"
        f"    const proof = await bridge.verifyHotInjectTarget({challenge_js});\n"
        "    return proof || { ok: false, reason: 'main-rejected' };\n"
        "  } catch {\n"
        "    return { ok: false, reason: 'verify-ipc-error' };\n"
        "  }\n"
        "})()"
    )


def build_hot_inject_apply_expression(loader_code: str, expected_origin: str) -> str:
    expected_origin_js = json.dumps(expected_origin)
    return (
        "(async () => {\n"
        "  const loc = globalThis.location;\n"
        f"  const expectedOrigin = {expected_origin_js};\n"
        "  if (!loc || loc.origin !== expectedOrigin) {\n"
        "    return { status: 'skipped', reason: 'origin-changed' };\n"
        "  }\n"
        "  if (globalThis.__AGY_V3__ && typeof globalThis.__AGY_V3__.dispose === 'function') {\n"
        "    globalThis.__AGY_V3__.dispose();\n"
        "    delete globalThis.__AGY_V3__;\n"
        "  }\n"
        + loader_code
        + "\n"
        "  return await globalThis.__AGY_V3__.readyPromise;\n"
        "})()"
    )


def recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise EOFError("WebSocket closed early")
        buf.extend(chunk)
    return bytes(buf)


def cdp_eval(port: int, ws_path: str, req_id: int, expression: str, timeout_s: float = 12.0):
    sock = socket.create_connection(("127.0.0.1", port), timeout_s)
    try:
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {ws_path} HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        sock.sendall(handshake.encode("ascii"))
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = sock.recv(4096)
            if not chunk:
                break
            resp += chunk

        payload = json.dumps({
            "id": req_id,
            "method": "Runtime.evaluate",
            "params": {"expression": expression, "returnByValue": True, "awaitPromise": True},
        }).encode("utf-8")
        mask = os.urandom(4)
        hdr = bytearray([0x81])
        plen = len(payload)
        if plen < 126:
            hdr.append(0x80 | plen)
        elif plen < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack(">H", plen))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack(">Q", plen))
        hdr.extend(mask)
        masked = bytearray(payload[i] ^ mask[i & 3] for i in range(plen))
        sock.sendall(hdr + masked)

        deadline = time.time() + timeout_s
        while time.time() < deadline:
            first2 = recv_exact(sock, 2)
            rlen = first2[1] & 0x7F
            if rlen == 126:
                rlen = struct.unpack(">H", recv_exact(sock, 2))[0]
            elif rlen == 127:
                rlen = struct.unpack(">Q", recv_exact(sock, 8))[0]
            buf = recv_exact(sock, rlen)
            msg = json.loads(buf.decode("utf-8", errors="replace"))
            if msg.get("id") == req_id:
                return msg
        return None
    finally:
        sock.close()


def default_devtools_port_file() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Antigravity" / "DevToolsActivePort"
    appdata = os.environ.get("APPDATA", str(Path.home() / "AppData" / "Roaming"))
    return Path(appdata) / "Antigravity" / "DevToolsActivePort"


def hot_inject_running_windows(
    loader_path: Path,
    devtools_port_file: Optional[Path] = None,
    session_dir: Optional[Path] = None,
) -> list[dict]:
    if devtools_port_file is None:
        devtools_port_file = default_devtools_port_file()
    if not devtools_port_file.exists():
        return []

    resolved_session_dir = Path(session_dir) if session_dir is not None else default_session_dir()
    session = load_live_hub_session(resolved_session_dir)
    if session is None:
        return []
    expected_origin = session["origin"]
    session_nonce = session["nonce"]

    lines = devtools_port_file.read_text(encoding="utf-8").strip().splitlines()
    if not lines:
        return []
    port = int(lines[0])
    try:
        targets = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=3).read().decode("utf-8"))
    except Exception:
        return []
    pages = [
        t
        for t in targets
        if t.get("type") in ("page", "other")
        and is_valid_loopback_hub_url(t.get("url", ""), expected_origin=expected_origin)
    ]

    loader_code = loader_path.read_text(encoding="utf-8")
    apply_expr = build_hot_inject_apply_expression(loader_code, expected_origin=expected_origin)

    results = []
    for idx, pg in enumerate(pages):
        ws_url = pg.get("webSocketDebuggerUrl", "")
        ws_path = "/" + ws_url.split("/", 3)[-1]
        challenge = os.urandom(16).hex()
        verify_expr = build_hot_inject_verify_expression(challenge, expected_origin=expected_origin)
        v_res = cdp_eval(port, ws_path, 3001 + idx * 2, verify_expr)
        v_val = v_res.get("result", {}).get("result", {}).get("value") if v_res else None
        expected_mac = compute_hot_inject_mac(session_nonce, expected_origin, challenge)
        raw_mac = v_val.get("mac") if isinstance(v_val, dict) else None
        mac_ok = (
            isinstance(v_val, dict)
            and v_val.get("ok") is True
            and v_val.get("origin") == expected_origin
            and isinstance(raw_mac, str)
            and bool(HEX64_RE.fullmatch(raw_mac))
            and hmac.compare_digest(raw_mac.lower().encode("ascii"), expected_mac.lower().encode("ascii"))
        )
        if not mac_ok:
            results.append(
                {
                    "title": pg.get("title", ""),
                    "url": pg.get("url", ""),
                    "receipt": {"status": "skipped", "reason": "main-process-hmac-failed"},
                }
            )
            continue

        res = cdp_eval(port, ws_path, 3002 + idx * 2, apply_expr)
        val = res.get("result", {}).get("result", {}).get("value") if res else None
        results.append({"title": pg.get("title", ""), "url": pg.get("url", ""), "receipt": val})
    return results
