"""Portable Electron Host (`app.asar`) Patcher & Integrity Verifier for Antigravity IDE."""
import copy
import hashlib
import json
import os
import shutil
import struct
import subprocess
from pathlib import Path

DEFAULT_RUNTIME_DIR = Path.home() / ".gemini" / "agy-enhance"

BLOCK_SIZE = 4 * 1024 * 1024


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_asar_integrity(data: bytes) -> dict:
    blocks = []
    if len(data) == 0:
        blocks.append(sha256_hex(b""))
    else:
        for i in range(0, len(data), BLOCK_SIZE):
            blocks.append(sha256_hex(data[i : i + BLOCK_SIZE]))
    return {
        "algorithm": "SHA256",
        "hash": sha256_hex(data),
        "blockSize": BLOCK_SIZE,
        "blocks": blocks,
    }


def patch_storage_js(code: str) -> str:
    old_ctor = "this.emitter = new events_1.EventEmitter();"
    new_ctor = (
        "this.emitter = new events_1.EventEmitter();\n"
        "        this._writeQueue = Promise.resolve();\n"
        "        if (!this.defaults && (this.maxBytes === undefined || this.maxBytes === Infinity)) {\n"
        "            this.defaults = new Map();\n"
        "        }\n"
        "        if (this.defaults instanceof Map && !this.defaults.has('contextUsageIndicatorEnabled')) {\n"
        "            this.defaults.set('contextUsageIndicatorEnabled', 'true');\n"
        "        }"
    )
    if "this.defaults.set('contextUsageIndicatorEnabled', 'true');" not in code:
        assert old_ctor in code, "storage.js constructor anchor not found"
        code = code.replace(old_ctor, new_ctor, 1)
    old_defaults_map = (
        "        this.defaults = new Map([\n"
        "            ['onboardingCompleted', 'false'],\n"
        "            ['lastVersion', '0.0.0'],\n"
        "        ]);"
    )
    new_defaults_map = (
        "        this.defaults = new Map([\n"
        "            ['onboardingCompleted', 'false'],\n"
        "            ['lastVersion', '0.0.0'],\n"
        "            ['contextUsageIndicatorEnabled', 'true'],\n"
        "        ]);"
    )
    if "this.defaults = new Map([" in code:
        if new_defaults_map not in code:
            assert old_defaults_map in code, "storage.js defaults Map anchor not found"
            code = code.replace(old_defaults_map, new_defaults_map, 1)
        assert new_defaults_map in code, "storage.js contextUsageIndicatorEnabled default missing"
    else:
        assert "this.defaults.set('contextUsageIndicatorEnabled', 'true');" in code, "storage.js legacy defaults injection missing"
    if "this.writeChain = Promise.resolve();" in code and "getItemsSync()" in code:
        return code

    old_update_v226 = """    async updateItems(changes) {
        try {
            const currentItems = await this.getRawItems();
            for (const [key, value] of Object.entries(changes)) {
                if (value === null) {
                    delete currentItems[key];
                }
                else {
                    currentItems[key] = value;
                }
            }
            // Ensure directory exists
            const dir = path.dirname(this.storagePath);
            if (!(0, fs_1.existsSync)(dir)) {
                await fs.mkdir(dir, { recursive: true });
            }
            await fs.writeFile(this.storagePath, JSON.stringify(currentItems, null, 2), 'utf-8');
            const windows = electron_1.BrowserWindow.getAllWindows();
            for (const win of windows) {
                win.webContents.send('storage:changed', changes);
            }
            this.emitter.emit('changed', changes);
        }
        catch (e) {
            console.error('Error updating storage items:', e);
            throw e;
        }
    }"""

    old_update_v227 = old_update_v226.replace(
        "const windows = electron_1.BrowserWindow.getAllWindows();",
        "const windows = (0, utils_1.getHubWindows)();",
    )

    old_update_v229 = old_update_v226.replace(
        """            const windows = electron_1.BrowserWindow.getAllWindows();
            for (const win of windows) {
                win.webContents.send('storage:changed', changes);
            }""",
        """            for (const win of (0, utils_1.getHubWindows)()) {
                const hubContents = (0, utils_1.getHubWebContents)(win);
                if (hubContents && !hubContents.isDestroyed?.()) {
                    hubContents.send('storage:changed', changes);
                }
            }""",
    )

    new_update = """    async updateItems(changes) {
        const op = this._writeQueue.then(() => this._doUpdateItems(changes));
        this._writeQueue = op.catch(() => {});
        return op;
    }
    async _doUpdateItems(changes) {
        try {
            let currentItems = {};
            if ((0, fs_1.existsSync)(this.storagePath)) {
                const raw = await fs.readFile(this.storagePath, 'utf-8');
                if (raw && raw.trim() !== '') {
                    try {
                        currentItems = JSON.parse(raw);
                    } catch {
                        currentItems = {};
                    }
                }
            }
            for (const [key, value] of Object.entries(changes)) {
                if (value === null) {
                    delete currentItems[key];
                }
                else {
                    currentItems[key] = value;
                }
            }
            const dir = path.dirname(this.storagePath);
            if (!(0, fs_1.existsSync)(dir)) {
                await fs.mkdir(dir, { recursive: true });
            }
            const tmpPath = this.storagePath + '.tmp.' + process.pid;
            await fs.writeFile(tmpPath, JSON.stringify(currentItems, null, 2), 'utf-8');
            await fs.rename(tmpPath, this.storagePath);
            const windows = typeof utils_1 !== 'undefined' && typeof utils_1.getHubWindows === 'function' ? (0, utils_1.getHubWindows)() : (typeof electron_1 !== 'undefined' ? electron_1.BrowserWindow.getAllWindows() : []);
            for (const win of windows) {
                if (win && !win.isDestroyed?.()) {
                    const wc = typeof utils_1 !== 'undefined' && typeof utils_1.getHubWebContents === 'function' ? (0, utils_1.getHubWebContents)(win) : win.webContents;
                    if (wc && !wc.isDestroyed?.()) {
                        wc.send('storage:changed', changes);
                    }
                }
            }
            this.emitter.emit('changed', changes);
        }
        catch (e) {
            console.error('Error updating storage items:', e);
            throw e;
        }
    }"""
    if old_update_v229 in code:
        return code.replace(old_update_v229, new_update, 1)
    if old_update_v227 in code:
        return code.replace(old_update_v227, new_update, 1)
    assert old_update_v226 in code, "storage.js updateItems anchor not found"
    return code.replace(old_update_v226, new_update, 1)


def patch_ipc_handlers_js(code: str) -> str:
    old_overlay_v226 = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (_event, options) => {
        const win = electron_1.BrowserWindow.getFocusedWindow() || electron_1.BrowserWindow.getAllWindows()[0];
        if (win && process.platform === 'win32') {
            win.setTitleBarOverlay({
                color: options.color,
                symbolColor: options.symbolColor,
                height: 30,
            });
        }
    });"""

    old_overlay_v227 = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (_event, options) => {
        const win = getTargetHubWindow();
        if (win && process.platform === 'win32') {
            win.setTitleBarOverlay({
                color: options.color,
                symbolColor: options.symbolColor,
                height: 30,
            });
        }
    });"""

    old_overlay_v235 = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (event, options) => {
        // The sender's own window: each window has its own overlay, and a theme
        // change reaches every window's renderer, focused or not.
        const win = windowForSender(event?.sender);
        // Windows and Linux windows both get a native caption-button overlay
        // (see createWindow in utils.ts), so keep them in sync; macOS has none.
        // A window whose page draws its own buttons (Insiders by default, or
        // --custom-window-controls) has no overlay to update (Electron would
        // throw), so do nothing for it. Asked per window, not per app: SSH
        // windows keep the native buttons (see createWindow), so update theirs.
        if (win && !(0, utils_1.isMacOS)() && !(0, utils_1.hasCustomWindowControls)(win)) {
            // Omit a missing height: Electron keeps the fields it isn't given, so
            // a colors-only update must not reset a taller titlebar's buttons.
            // The key is left out rather than set to `undefined`: Electron checks
            // whether each field is present, and today an `undefined` one is only
            // skipped because converting it to an int fails quietly.
            const height = (0, windowState_1.titleBarOverlayHeight)(options.height);
            win.setTitleBarOverlay({
                color: options.color,
                symbolColor: options.symbolColor,
                ...(height !== undefined ? { height } : {}),
            });
        }
    });"""

    old_overlay_v237 = old_overlay_v235.replace(
        "        // Windows and Linux windows both get a native caption-button overlay\n"
        "        // (see createWindow in utils.ts), so keep them in sync; macOS has none.\n"
        "        // A window whose page draws its own buttons (Insiders by default, or\n"
        "        // --custom-window-controls) has no overlay to update (Electron would\n"
        "        // throw), so do nothing for it. Asked per window, not per app: SSH\n"
        "        // windows keep the native buttons (see createWindow), so update theirs.",
        "        // Only SSH windows on Windows and Linux have a native caption-button\n"
        "        // overlay to keep in sync (see createWindow in utils.ts). macOS has\n"
        "        // none, and a window whose page draws its own buttons (every local\n"
        "        // Windows and Linux window) has none to update (Electron would throw).",
    )

    old_overlay_v234 = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (event, options) => {
        // The sender's own window: each window has its own overlay, and a theme
        // change reaches every window's renderer, focused or not.
        const win = windowForSender(event?.sender);
        // Windows and Linux windows both get a native caption-button overlay
        // (see createWindow in utils.ts), so keep them in sync; macOS has none.
        if (win && !(0, utils_1.isMacOS)()) {
            // Omit a missing height: Electron keeps the fields it isn't given, so
            // a colors-only update must not reset a taller titlebar's buttons.
            // The key is left out rather than set to `undefined`: Electron checks
            // whether each field is present, and today an `undefined` one is only
            // skipped because converting it to an int fails quietly.
            const height = (0, windowState_1.titleBarOverlayHeight)(options.height);
            win.setTitleBarOverlay({
                color: options.color,
                symbolColor: options.symbolColor,
                ...(height !== undefined ? { height } : {}),
            });
        }
    });"""

    old_overlay_v241 = """    // Kept registered as a no-op for older renderers: every Hub window now
    // either uses macOS traffic lights or draws its own window controls in the
    // page, so no window has a native caption-button overlay.
    electron_1.ipcMain.handle('window:set-title-bar-overlay', async () => { });"""

    old_overlay_v232 = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (event, options) => {
        const win = getTargetHubWindow(event?.sender);
        if (win && process.platform === 'win32') {
            win.setTitleBarOverlay({
                color: options.color,
                symbolColor: options.symbolColor,
                height: 30,
            });
        }
    });"""

    agy_ipc_header = """    const languageServer_agy_ipc = require('./languageServer');

    function isTrustedAgySender(_event) {
        if (!_event || !_event.sender || _event.sender.isDestroyed()) return null;
        if (_event.senderFrame !== _event.sender.mainFrame) return null;
        if (
            typeof remoteWindowSecurity_1 !== 'undefined' &&
            typeof remoteWindowSecurity_1.isRemoteContents === 'function' &&
            (0, remoteWindowSecurity_1.isRemoteContents)(_event.sender)
        ) {
            return null;
        }
        const win = (typeof utils_1 !== 'undefined' && typeof utils_1.resolveHubWindowFromWebContents === 'function')
            ? (0, utils_1.resolveHubWindowFromWebContents)(_event.sender)
            : electron_1.BrowserWindow.fromWebContents(_event.sender);
        if (!win || win.isDestroyed?.()) return null;
        const hubWc = (typeof utils_1 !== 'undefined' && typeof utils_1.getHubWebContents === 'function')
            ? (0, utils_1.getHubWebContents)(win)
            : win.webContents;
        if (!hubWc || hubWc !== _event.sender) return null;
        try {
            const parsed = new URL(_event.sender.getURL() || '');
            const liveLsPort = (0, languageServer_agy_ipc.getLsPort)();
            const liveLsBase = typeof languageServer_agy_ipc.getLsBaseUrl === 'function'
                ? (0, languageServer_agy_ipc.getLsBaseUrl)()
                : '';
            const expectedProto = liveLsBase ? new URL(liveLsBase).protocol : null;
            const protoOk = expectedProto
                ? (parsed.protocol === expectedProto)
                : (parsed.protocol === 'https:' || parsed.protocol === 'http:');
            if (
                !protoOk ||
                parsed.hostname !== '127.0.0.1' ||
                parsed.username !== '' ||
                parsed.password !== '' ||
                !/^\\d+$/.test(parsed.port) ||
                liveLsPort <= 0 ||
                Number(parsed.port) !== liveLsPort
            ) {
                return null;
            }
            return win;
        } catch {
            return null;
        }
    }

"""

    overlay_handler_legacy = """    electron_1.ipcMain.handle('window:set-title-bar-overlay', async (_event, options) => {
        const win = isTrustedAgySender(_event) || (
            typeof remoteWindowSecurity_1 !== 'undefined' &&
            typeof remoteWindowSecurity_1.isRemoteContents === 'function' &&
            (0, remoteWindowSecurity_1.isRemoteContents)(_event?.sender) &&
            !_event?.senderFrame?.parent &&
            (!_event?.senderFrame || !_event?.sender?.mainFrame || _event.senderFrame === _event.sender.mainFrame)
                ? (typeof windowForSender === 'function'
                    ? windowForSender(_event.sender)
                    : (typeof getTargetHubWindow === 'function' ? getTargetHubWindow(_event.sender) : null))
                : null
        );
        const hasCustomControls = (typeof utils_1 !== 'undefined' && typeof utils_1.hasCustomWindowControls === 'function')
            ? Boolean(win && (0, utils_1.hasCustomWindowControls)(win))
            : false;
        const supportsOverlay = !hasCustomControls && ((typeof utils_1 !== 'undefined' && typeof utils_1.isMacOS === 'function')
            ? !(0, utils_1.isMacOS)()
            : process.platform === 'win32');
        if (
            win &&
            supportsOverlay &&
            typeof win.setTitleBarOverlay === 'function' &&
            options &&
            typeof options.color === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(options.color) &&
            typeof options.symbolColor === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(options.symbolColor)
        ) {
            if (typeof windowState_1 !== 'undefined' && typeof windowState_1.titleBarOverlayHeight === 'function') {
                const height = (0, windowState_1.titleBarOverlayHeight)(options.height);
                win.setTitleBarOverlay({
                    color: options.color,
                    symbolColor: options.symbolColor,
                    ...(height !== undefined ? { height } : {}),
                });
            }
            else {
                win.setTitleBarOverlay({
                    color: options.color,
                    symbolColor: options.symbolColor,
                    height: 30,
                });
            }
        }
    });

"""

    agy_ipc_services = """    // Antigravity v3.6.0-macos-merged Single-Writer Preference Service (Disk-First Commit + Optimistic Concurrency)
    const path = require('path');
    const os_agy = require('os');
    const fsSync = require('fs');
    const crypto_agy_ipc = require('crypto');
    const agyRuntimeDir = process.env.AGY_ENHANCE_DIR || path.join(os_agy.homedir(), '.gemini', 'agy-enhance');
    const agyPrefsPath = path.join(agyRuntimeDir, 'preferences.v3.json');
    const agyBackupsDir = path.join(agyRuntimeDir, 'backups');
    const agyLiveSessionPath = path.join(agyRuntimeDir, 'live_hub_session.json');
    const agyHotInjectNonce = crypto_agy_ipc.randomBytes(32).toString('hex');

    function resolveAgyLiveOrigin(portOverride) {
        const livePort = (typeof portOverride === 'number' && portOverride > 0)
            ? portOverride
            : (0, languageServer_agy_ipc.getLsPort)();
        if (!livePort || livePort <= 0) return '';
        const liveBase = typeof languageServer_agy_ipc.getLsBaseUrl === 'function'
            ? (0, languageServer_agy_ipc.getLsBaseUrl)()
            : '';
        if (liveBase) {
            try {
                const parsedBase = new URL(liveBase);
                if ((parsedBase.protocol === 'http:' || parsedBase.protocol === 'https:') && parsedBase.hostname === '127.0.0.1') {
                    return `${parsedBase.protocol}//127.0.0.1:${livePort}`;
                }
            } catch {}
        }
        let winOrigin = 'https://127.0.0.1';
        try {
            const cMod = require('./constants');
            if (cMod && typeof cMod.WINDOW_ORIGIN === 'string' && /^https?:\\/\\/127\\.0\\.0\\.1$/.test(cMod.WINDOW_ORIGIN)) {
                winOrigin = cMod.WINDOW_ORIGIN;
            }
        } catch {}
        return `${winOrigin}:${livePort}`;
    }

    function writeAgyLiveHubSession(portOverride) {
        try {
            const origin = resolveAgyLiveOrigin(portOverride);
            if (!origin) return;
            const parsedOrigin = new URL(origin);
            fsSync.mkdirSync(agyRuntimeDir, { recursive: true });
            const tmpPath = `${agyLiveSessionPath}.tmp.${process.pid}`;
            const payload = JSON.stringify({
                pid: process.pid,
                origin,
                port: Number(parsedOrigin.port),
                nonce: agyHotInjectNonce,
                lsGeneration: global.__agyLsGeneration || 1,
            }, null, 2);
            fsSync.writeFileSync(tmpPath, payload, { encoding: 'utf-8', mode: 0o600 });
            fsSync.renameSync(tmpPath, agyLiveSessionPath);
        } catch {}
    }

    global.__agyWriteLiveHubSession = writeAgyLiveHubSession;
    writeAgyLiveHubSession();
    try {
        electron_1.app?.once?.('will-quit', () => {
            try {
                if (fsSync.existsSync(agyLiveSessionPath)) {
                    const cur = JSON.parse(fsSync.readFileSync(agyLiveSessionPath, 'utf-8'));
                    if (cur && cur.pid === process.pid) {
                        fsSync.unlinkSync(agyLiveSessionPath);
                    }
                }
            } catch {}
        });
    } catch {}
    const DEFAULT_AGY_PREFS = {
        schemaVersion: 3,
        revision: 1,
        global: {
            enabled: true,
            theme: 'native',
            lang: 'zh-std',
            widescreen: false,
        },
        windowDefaults: {},
    };
    let agyPrefsState = JSON.parse(JSON.stringify(DEFAULT_AGY_PREFS));
    try {
        if (fsSync.existsSync(agyPrefsPath)) {
            const loaded = JSON.parse(fsSync.readFileSync(agyPrefsPath, 'utf-8'));
            if (loaded && typeof loaded.revision === 'number' && loaded.global) {
                agyPrefsState = {
                    schemaVersion: 3,
                    revision: loaded.revision,
                    global: {
                        enabled: typeof loaded.global.enabled === 'boolean' ? loaded.global.enabled : true,
                        theme: 'native',
                        lang: loaded.global.lang === 'en' ? 'en' : 'zh-std',
                        widescreen: typeof loaded.global.widescreen === 'boolean' ? loaded.global.widescreen : false,
                    },
                    windowDefaults: (loaded.windowDefaults && typeof loaded.windowDefaults === 'object') ? loaded.windowDefaults : {},
                };
            }
        }
    } catch (err) {
        console.error('[AGY-Prefs] Failed to read preferences.v3.json, keeping safe in-memory state:', err);
    }
    let agyPrefsWriteQueue = Promise.resolve();

    function validateGlobalPatch(patch) {
        const clean = {};
        if ('enabled' in patch && typeof patch.enabled === 'boolean') clean.enabled = patch.enabled;
        if ('theme' in patch && patch.theme === 'native') clean.theme = 'native';
        if ('lang' in patch && ['en', 'zh-std'].includes(patch.lang)) clean.lang = patch.lang;
        if ('widescreen' in patch && typeof patch.widescreen === 'boolean') clean.widescreen = patch.widescreen;
        return clean;
    }

    function validateWindowPatch(patch) {
        if (!patch || typeof patch !== 'object') return {};
        const clean = {};
        if ('enabled' in patch && typeof patch.enabled === 'boolean') clean.enabled = patch.enabled;
        if ('widescreen' in patch && typeof patch.widescreen === 'boolean') clean.widescreen = patch.widescreen;
        if ('hudCollapsed' in patch && typeof patch.hudCollapsed === 'boolean') clean.hudCollapsed = patch.hudCollapsed;
        if ('bossMode' in patch && typeof patch.bossMode === 'boolean') clean.bossMode = patch.bossMode;
        if ('theme' in patch && patch.theme === 'native') clean.theme = 'native';
        if ('lang' in patch && ['en', 'zh-std'].includes(patch.lang)) clean.lang = patch.lang;
        return clean;
    }

    electron_1.ipcMain.handle('agy:get-preferences', async (_event) => {
        if (!isTrustedAgySender(_event)) return null;
        return {
            schemaVersion: agyPrefsState.schemaVersion,
            revision: agyPrefsState.revision,
            lsGeneration: global.__agyLsGeneration || 1,
            global: agyPrefsState.global,
            windowDefaults: agyPrefsState.windowDefaults,
        };
    });

    electron_1.ipcMain.handle('agy:verify-hot-inject-target', async (_event, challenge) => {
        if (!isTrustedAgySender(_event)) return null;
        if (typeof challenge !== 'string' || !/^[0-9a-f]{16,128}$/i.test(challenge)) return null;
        const origin = resolveAgyLiveOrigin();
        if (!origin) return null;
        const mac = crypto_agy_ipc
            .createHmac('sha256', agyHotInjectNonce)
            .update(`${origin}:${challenge}`)
            .digest('hex');
        return { ok: true, origin, mac };
    });

    electron_1.ipcMain.handle('agy:update-preferences', async (_event, payload) => {
        if (!isTrustedAgySender(_event)) return null;
        const op = agyPrefsWriteQueue.then(async () => {
            if (!payload || typeof payload !== 'object') {
                return { revision: agyPrefsState.revision };
            }
            if (payload.globalPatch && typeof payload.globalPatch === 'object') {
                if (
                    typeof payload.expectedRevision !== 'number' ||
                    !Number.isInteger(payload.expectedRevision) ||
                    payload.expectedRevision < 1 ||
                    payload.expectedRevision !== agyPrefsState.revision
                ) {
                    return {
                        conflict: true,
                        revision: agyPrefsState.revision,
                        global: agyPrefsState.global,
                        windowDefaults: agyPrefsState.windowDefaults,
                    };
                }
            }

            // Construct candidate snapshot in memory WITHOUT mutating authoritative agyPrefsState yet!
            const nextState = JSON.parse(JSON.stringify(agyPrefsState));
            let globalChanged = false;
            let winChanged = false;

            if (payload.globalPatch && typeof payload.globalPatch === 'object') {
                const validated = validateGlobalPatch(payload.globalPatch);
                for (const [k, v] of Object.entries(validated)) {
                    if (nextState.global[k] !== v) {
                        nextState.global[k] = v;
                        globalChanged = true;
                    }
                }
            }
            if (payload.windowDefaultsPatch && typeof payload.windowDefaultsPatch === 'object') {
                const validatedWin = validateWindowPatch(payload.windowDefaultsPatch);
                for (const [k, v] of Object.entries(validatedWin)) {
                    if (JSON.stringify(nextState.windowDefaults[k]) !== JSON.stringify(v)) {
                        nextState.windowDefaults[k] = v;
                        winChanged = true;
                    }
                }
            }

            if (!globalChanged && !winChanged) {
                return { revision: agyPrefsState.revision };
            }
            if (globalChanged) {
                nextState.revision += 1;
            }

            // Persist to disk FIRST; only commit memory & broadcast if disk write succeeds!
            await fs.mkdir(agyRuntimeDir, { recursive: true });
            const tmp = agyPrefsPath + '.tmp.' + process.pid;
            await fs.writeFile(tmp, JSON.stringify(nextState, null, 2), 'utf-8');
            await fs.rename(tmp, agyPrefsPath);

            agyPrefsState = nextState;
            if (globalChanged) {
                const msg = {
                    revision: agyPrefsState.revision,
                    lsGeneration: global.__agyLsGeneration || 1,
                    global: agyPrefsState.global,
                };
                const allWins = (typeof utils_1 !== 'undefined' && typeof utils_1.getLocalHubWindows === 'function')
                    ? (0, utils_1.getLocalHubWindows)()
                    : ((typeof utils_1 !== 'undefined' && typeof utils_1.getHubWindows === 'function')
                        ? (0, utils_1.getHubWindows)()
                        : electron_1.BrowserWindow.getAllWindows());
                for (const w of allWins) {
                    if (w && !w.isDestroyed?.()) {
                        const wc = (typeof utils_1 !== 'undefined' && typeof utils_1.getHubWebContents === 'function')
                            ? (0, utils_1.getHubWebContents)(w)
                            : w.webContents;
                        if (wc && !wc.isDestroyed?.()) {
                            wc.send('agy:preferences-changed', msg);
                        }
                    }
                }
            }
            return { revision: agyPrefsState.revision };
        });
        agyPrefsWriteQueue = op.catch(() => {});
        return op;
    });

    electron_1.ipcMain.handle('agy:backup-legacy-flags', async (_event, backupPayload) => {
        if (!isTrustedAgySender(_event) || !backupPayload || typeof backupPayload !== 'object') return false;
        try {
            await fs.mkdir(agyBackupsDir, { recursive: true });
            const safeOrigin = String(backupPayload.origin || 'default').replace(/[^a-zA-Z0-9_.-]/g, '_');
            const outFile = path.join(agyBackupsDir, `legacy_flags_${safeOrigin}.json`);
            if (!fsSync.existsSync(outFile)) {
                await fs.writeFile(outFile, JSON.stringify(backupPayload, null, 2), 'utf-8');
            }
            return true;
        } catch {
            return false;
        }
    });"""

    new_overlay = agy_ipc_header + overlay_handler_legacy + agy_ipc_services
    new_overlay_v241 = agy_ipc_header + old_overlay_v241 + "\n\n" + agy_ipc_services

    if old_overlay_v241 in code:
        assert code.count(old_overlay_v241) == 1, "ipcHandlers.js v2.41.1 window:set-title-bar-overlay anchor not unique"
        return code.replace(old_overlay_v241, new_overlay_v241, 1)
    if old_overlay_v237 in code:
        return code.replace(old_overlay_v237, new_overlay, 1)
    if old_overlay_v235 in code:
        return code.replace(old_overlay_v235, new_overlay, 1)
    if old_overlay_v234 in code:
        return code.replace(old_overlay_v234, new_overlay, 1)
    if old_overlay_v232 in code:
        return code.replace(old_overlay_v232, new_overlay, 1)
    if old_overlay_v227 in code:
        return code.replace(old_overlay_v227, new_overlay, 1)
    assert old_overlay_v226 in code, "ipcHandlers.js window:set-title-bar-overlay anchor not found"
    return code.replace(old_overlay_v226, new_overlay, 1)


def patch_preload_js(code: str) -> str:
    bridge_code = """
// --- Antigravity Enhance Suite: Synchronous Pre-Main-World Flag & Indicator Bootstrap ---
if (typeof isRemoteWindow === 'undefined' || !isRemoteWindow) {
(function bootstrapAgyEnhanceFlagsSync() {
    const seedFlags = () => {
        try {
            const g = globalThis;
            if (!g.window || !g.localStorage || !g.location) return;
            if ((g.location.protocol !== 'https:' && g.location.protocol !== 'http:') || g.location.hostname !== '127.0.0.1') return;

            const REQUIRED_FLAGS = {
                'enable-trajectory-debug-tools': true,
                'enableRawErrorDetails': true,
                'enableCompactionNotification': true,
                'enable-developer-mode': true,
                'enable-conversation-selection-quoting': true,
                'enable-conversation-forking': true,
                'enable-fork-at-historical-step': true,
                'enable-fork-in-new-worktree': true,
                'enable-conversation-navigator': true,
                'enable-input-draft-persistence': true,
                'enable-input-autocomplete': true,
                'enable-sidebar-unread-dot': true,
                'enable-conversation-groups': true,
                'enable-move-conversation-to-project': true,
                'enable-split-view': true,
                'enable-thought-editing': true,
                'enable-thought-steering-from-selection': true,
                'markdown-table-v2': true,
                'configure-artifact-width': true,
                'enable-pdf-viewer': true,
                'enable-notebook-rendering': true,
                'enable-file-explorer-tab': true,
                'enable-code-search-palette': true,
                'enable-git-vcs-ui': true,
                'enable-permissions-selector': true,
                'enable-auto-permission-preset': true,
                'enable-resume-conversations-from-restart': true,
                'enable-conversation-search-v2': true,
                'context-window-selector': true,
                'enable-context-usage-indicator': true,
            };

            let existing = {};
            const rawFlags = g.localStorage.getItem('jetski.developer.customFlagOverrides');
            if (rawFlags) {
                try {
                    const parsed = JSON.parse(rawFlags);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        existing = parsed;
                    }
                } catch {}
            }
            const merged = Object.assign({}, existing, REQUIRED_FLAGS);
            g.localStorage.setItem('jetski.developer.customFlagOverrides', JSON.stringify(merged));
            if (g.localStorage.getItem('contextUsageIndicatorEnabled') === null) {
                g.localStorage.setItem('contextUsageIndicatorEnabled', 'true');
            }
            if (!g.localStorage.getItem('jetski.developer.featureEnvironmentOverride')) {
                g.localStorage.setItem(
                    'jetski.developer.featureEnvironmentOverride',
                    JSON.stringify({ enabled: true, userCohort: 'google' })
                );
            }
            g.localStorage.setItem('jetski.projectV5Migration.regroupCardDismissed.v1', 'true');
            if (typeof storageAPI !== 'undefined' && storageAPI && typeof storageAPI.getItems === 'function') {
                Promise.resolve(storageAPI.getItems()).then((items) => {
                    if (!items || items.contextUsageIndicatorEnabled === undefined) {
                        storageAPI.updateItems({ contextUsageIndicatorEnabled: 'true' });
                    }
                }).catch(() => {});
            }
        } catch {}
    };
    seedFlags();
    try {
        globalThis.window?.addEventListener?.('DOMContentLoaded', seedFlags, { capture: true, once: true });
    } catch {}
})();

const agyBridgeAPI = {
    getPreferences: () => electron_1.ipcRenderer.invoke('agy:get-preferences'),
    updatePreferences: (patch) => electron_1.ipcRenderer.invoke('agy:update-preferences', patch),
    backupLegacyFlags: (data) => electron_1.ipcRenderer.invoke('agy:backup-legacy-flags', data),
    onPreferencesChanged: (callback) => {
        const handler = (_event, payload) => {
            callback(payload);
        };
        electron_1.ipcRenderer.on('agy:preferences-changed', handler);
        return () => {
            electron_1.ipcRenderer.removeListener('agy:preferences-changed', handler);
        };
    },
    setTitleBarOverlay: (options) => electron_1.ipcRenderer.invoke('window:set-title-bar-overlay', options),
    verifyHotInjectTarget: (challenge) => electron_1.ipcRenderer.invoke('agy:verify-hot-inject-target', challenge),
};
electron_1.contextBridge.exposeInMainWorld('__AGY_BRIDGE__', agyBridgeAPI);
try {
    electron_1.contextBridge.exposeInIsolatedWorld(1004, '__AGY_BRIDGE__', agyBridgeAPI);
} catch (e) {}
}
"""
    assert "__agy_bootstrap_v1__" not in code, "preload.js should be clean original baseline"
    return code + "\n" + bridge_code


def patch_utils_js(code: str, loader_sha256: str, loader_byte_len: int) -> str:
    code = code.replace("devTools: !electron_1.app.isPackaged,", "devTools: true,")
    code = code.replace("devTools: (0, debugConsole_1.isDebugConsoleEnabled)(),", "devTools: true,")
    code = code.replace("const maxLength = 25;", "const maxLength = 120;")

    old_create_v229 = "function createWindow(url, storageManager, options) {"
    old_create_v226 = "function createWindow(url, storageManager) {"
    create_sig = old_create_v229 if old_create_v229 in code else old_create_v226
    assert create_sig in code, "utils.js createWindow anchor not found"

    new_create = f"""let _defaultStorageManager = null;
const crypto_agy = require("crypto");
const os_agy = require("os");
const path_agy = typeof path_1 !== "undefined" && path_1.default ? path_1.default : require("path");
const AGY_LOADER_PATH = process.env.AGY_LOADER_PATH || path_agy.join(os_agy.homedir(), ".gemini", "agy-enhance", "agy-enhance-loader.js");
const EXPECTED_LOADER_SHA256 = "{loader_sha256}";
const EXPECTED_LOADER_BYTES = {loader_byte_len};
const EXPECTED_LOADER_VERSION = "3.6.0-macos-merged";
const languageServer_agy = require("./languageServer");
let constants_agy = null;
try {{ constants_agy = require("./constants"); }} catch {{}}

function verifyLoaderIntegrity(rawBytes, actualSha) {{
    if (rawBytes.length === EXPECTED_LOADER_BYTES && actualSha === EXPECTED_LOADER_SHA256) {{
        return true;
    }}
    try {{
        const receiptPath = path_agy.join(path_agy.dirname(AGY_LOADER_PATH), "last_install_receipt.json");
        if (fs.existsSync(receiptPath)) {{
            const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf-8"));
            const asarRec = (receipt && receipt.asar_receipt) || {{}};
            const recBytes = typeof receipt?.loader_bytes === "number" ? receipt.loader_bytes : asarRec.loader_bytes;
            const recSha = receipt?.loader_sha256 || asarRec.loader_sha256;
            const appVer = typeof electron_1?.app?.getVersion === "function" ? electron_1.app.getVersion() : null;
            const verOk = !appVer || !receipt?.version || receipt.version === appVer;
            if (
                receipt &&
                verOk &&
                receipt.desktop_enhance_version === EXPECTED_LOADER_VERSION &&
                recBytes === rawBytes.length &&
                recSha === actualSha
            ) {{
                return true;
            }}
        }}
    }} catch {{}}
    return false;
}}

function attachControlledEnhancement(win) {{
    const wc = (typeof getHubWebContents === 'function' ? getHubWebContents(win) : null) || win.webContents;
    if (!wc) return;
    let generation = 0;
    let disposed = false;

    function onNavigation(_event, _url, isInPlace, isMainFrame) {{
        if (isMainFrame && !isInPlace) generation++;
    }}

    async function onDomReady() {{
        const expectedGeneration = generation;
        try {{
            if (disposed || wc.isDestroyed()) return;
            const currentUrl = wc.getURL() || '';
            const livePort = (0, languageServer_agy.getLsPort)();
            const liveBase = typeof languageServer_agy.getLsBaseUrl === 'function'
                ? (0, languageServer_agy.getLsBaseUrl)()
                : '';
            const winOrigin = (constants_agy && typeof constants_agy.WINDOW_ORIGIN === 'string' && constants_agy.WINDOW_ORIGIN)
                ? constants_agy.WINDOW_ORIGIN
                : 'https://127.0.0.1';
            const expectedOrigin = livePort > 0
                ? (liveBase ? new URL(liveBase).origin : `${{winOrigin}}:${{livePort}}`)
                : '';
            if (!expectedOrigin || new URL(currentUrl).origin !== expectedOrigin) return;
            if (!fs.existsSync(AGY_LOADER_PATH)) return;
            const rawBytes = await fs.promises.readFile(AGY_LOADER_PATH);
            const actualSha = crypto_agy.createHash('sha256').update(rawBytes).digest('hex');
            if (!verifyLoaderIntegrity(rawBytes, actualSha)) {{
                throw new Error(`Loader integrity mismatch: len=${{rawBytes.length}} (expected ${{EXPECTED_LOADER_BYTES}}), sha=${{actualSha}} (expected ${{EXPECTED_LOADER_SHA256}})`);
            }}
            if (disposed || wc.isDestroyed() || expectedGeneration !== generation) return;
            const loaderSource = rawBytes.toString('utf-8');
            const wrapped = `(() => {{
                ${{loaderSource}}
                return globalThis.__AGY_V3__?.readyPromise ?? Promise.resolve({{ status: 'failed' }});
            }})()`;
            const receipt = await wc.executeJavaScript(wrapped, false);
            if (disposed || wc.isDestroyed() || expectedGeneration !== generation) return;
            if (!receipt || receipt.status !== 'ready' || receipt.version !== EXPECTED_LOADER_VERSION) {{
                throw new Error('Loader initialization receipt invalid: ' + JSON.stringify(receipt));
            }}
        }} catch (err) {{
            console.error('[AGY-v3.6.0-macos-merged] Enhancement load skipped or failed:', err);
        }}
    }}

    function disposeBinding() {{
        disposed = true;
        generation++;
        wc.removeListener('did-start-navigation', onNavigation);
        wc.removeListener('dom-ready', onDomReady);
        wc.removeListener('destroyed', disposeBinding);
    }}

    wc.on('did-start-navigation', onNavigation);
    wc.on('dom-ready', onDomReady);
    wc.once('destroyed', disposeBinding);
}}

{create_sig}
    const _agyIsRemoteWin = Boolean(
        (typeof options === 'object' && options !== null) && (
            options.partition ||
            options.builtInBrowser === false ||
            (Array.isArray(options.additionalArguments) &&
                options.additionalArguments.some((a) => typeof a === 'string' && a.startsWith('--agy-backend=')))
        )
    );
    if (!_agyIsRemoteWin) {{
        if (storageManager) {{
            _defaultStorageManager = storageManager;
        }} else if (_defaultStorageManager) {{
            storageManager = _defaultStorageManager;
        }}
        try {{
            const livePort = (0, languageServer_agy.getLsPort)();
            if (livePort > 0 && typeof url === 'string' && (url.startsWith('https://127.0.0.1:') || url.startsWith('http://127.0.0.1:'))) {{
                const parsedUrl = new URL(url);
                parsedUrl.port = String(livePort);
                url = parsedUrl.toString();
            }}
        }} catch {{}}
    }}"""

    code = code.replace(create_sig, new_create, 1)

    old_load_v234 = """    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });"""
    new_load_v234 = """    if (!_agyIsRemoteWin) attachControlledEnhancement(win);
    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });"""
    if old_load_v234 in code:
        return code.replace(old_load_v234, new_load_v234, 1)

    old_load_v229 = """    const hubContents = getHubWebContents(win);
    if (!hubContents) {
        throw new Error('Failed to resolve Hub webContents for window');
    }
    void hubContents.loadURL(url);"""
    new_load_v229 = """    const hubContents = getHubWebContents(win);
    if (!hubContents) {
        throw new Error('Failed to resolve Hub webContents for window');
    }
    if (!_agyIsRemoteWin) attachControlledEnhancement(win);
    void hubContents.loadURL(url);"""
    if old_load_v229 in code:
        return code.replace(old_load_v229, new_load_v229, 1)

    old_load = "    void win.loadURL(url);"
    new_load = "    if (!_agyIsRemoteWin) attachControlledEnhancement(win);\n    void win.loadURL(url);"
    assert old_load in code, "utils.js win.loadURL anchor not found"
    return code.replace(old_load, new_load, 1)


def patch_menu_js(code: str) -> str:
    code = code.replace("hideDevTools(menu);", "/*hideDevTools*/")
    code = code.replace("(0, debugConsole_1.configureDebugConsoleMenu)(menu);", "/*configureDebugConsoleMenu*/")
    return code


def patch_debug_console_js(code: str) -> str:
    return code.replace("return !electron_1.app.isPackaged;", "return true;")


def patch_language_server_js(code: str) -> str:
    """Fix Round 4 Section III.1:
    - Local `child` & `attemptId` tracking; clear `_lsProcess` only if `_lsProcess === child`.
    - Startup timeout terminates `child` (SIGTERM -> 3s wait -> SIGKILL -> 1s wait) before rejecting.
    - Separate process `exit` from bounded 1500ms `stderr` pipe drain.
    - Fallback to port 0 ONLY on confirmed port-bind failure when `childConfirmedExited === true`.
    """
    old_state = "let _lsStdinIsLiveness = false;"
    new_state = """let _lsStdinIsLiveness = false;
let _spawnAttemptSeq = 0;

function terminateChildBounded(child, graceMs = 3000) {
    return new Promise((resolve) => {
        if (!child || child.exitCode !== null || child.signalCode !== null) {
            resolve(true);
            return;
        }
        let settled = false;
        const finish = (exited) => {
            if (!settled) {
                settled = true;
                resolve(exited);
            }
        };
        child.once('exit', () => finish(true));
        try {
            child.kill('SIGTERM');
        } catch {}
        setTimeout(() => {
            if (settled) return;
            try {
                child.kill('SIGKILL');
            } catch {
                try {
                    if (child.pid !== undefined) process.kill(child.pid, 'SIGKILL');
                } catch {}
            }
            setTimeout(() => {
                finish(child.exitCode !== null || child.signalCode !== null);
            }, 1000);
        }, graceMs);
    });
}"""
    assert old_state in code, "languageServer.js _lsStdinIsLiveness anchor not found"
    code = code.replace(old_state, new_state, 1)

    old_clear = """function clearLsProcess() {
    _lsProcess = null;
}"""
    new_clear = """function clearLsProcess(expectedChild) {
    if (!expectedChild || _lsProcess === expectedChild) {
        _lsProcess = null;
    }
}"""
    assert old_clear in code, "languageServer.js clearLsProcess anchor not found"
    code = code.replace(old_clear, new_clear, 1)

    old_stream = "const logStream = fs.createWriteStream((0, paths_1.getLsLogPath)(), { flags: 'w' });"
    new_stream = (
        "try { fs.copyFileSync((0, paths_1.getLsLogPath)(), (0, paths_1.getLsLogPath)() + '.prev'); } catch {}\n"
        "        const logStream = fs.createWriteStream((0, paths_1.getLsLogPath)(), { flags: 'w' });"
    )
    assert old_stream in code, "languageServer.js logStream anchor not found"
    code = code.replace(old_stream, new_stream, 1)

    old_spawn_block = """        _lsProcess = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {
            stdio: ['pipe', 'pipe', 'pipe'],
            env,
        });
        _lsStdinIsLiveness = !!wsl;
        if (!headless && !wsl) {
            // Close stdin immediately — the LS may block waiting for metadata on stdin.
            // In WSL mode stdin must stay open: it is the LS's liveness signal.
            _lsProcess.stdin.end();
        }
        const combined = new stream_1.PassThrough();
        _lsProcess.stdout.pipe(combined, { end: false });
        _lsProcess.stderr.pipe(combined, { end: false });
        // Buffer stderr for crash log extraction (ring buffer)
        const stderrChunks = [];
        let stderrLength = 0;
        _lsProcess.stderr.on('data', (data) => {
            const str = data.toString();
            stderrChunks.push(str);
            stderrLength += str.length;
            while (stderrChunks.length > 0 && stderrLength > MAX_STDERR_BUFFER) {
                stderrLength -= stderrChunks.shift().length;
            }
        });
        let resolved = false;
        let logStreamEnded = false;
        const timer = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                reject(new Error(`Timeout: language server did not report its port within ${LS_STARTUP_TIMEOUT_MS / 1000}s`));
            }
        }, LS_STARTUP_TIMEOUT_MS);
        const rl = readline.createInterface({ input: combined, crlfDelay: Infinity });
        rl.on('close', () => {
            if (!logStreamEnded) {
                logStreamEnded = true;
                logStream.end();
            }
        });
        rl.on('line', (line) => {
            if (!logStreamEnded) {
                logStream.write(line + '\\n');
            }
            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    _lsPort = actualPort;
                    resolve({
                        port: actualPort,
                        process: _lsProcess,
                        exitPromise,
                    });
                }
            }
            const authMatch = AUTH_URL_PATTERN.exec(line);
            if (authMatch) {
                console.log('\\n' + '='.repeat(60));
                console.log('  Please visit the following URL to authorize.');
                console.log('  After authorizing, paste the authorization code below.');
                console.log(`  ${authMatch[0]}`);
                console.log('='.repeat(60) + '\\n');
            }
            const openUrl = extractOpenUrl(line);
            if (openUrl) {
                console.log(`Opening URL requested by the language server: ${openUrl}`);
                void electron_1.shell.openExternal(openUrl);
            }
        });
        // Exit promise — resolves whenever the process exits (whether during
        // startup or after). Includes crash stack trace extraction.
        const exitPromise = new Promise((exitResolve) => {
            _lsProcess.on('exit', (code, signal) => {
                if (!logStreamEnded) {
                    logStreamEnded = true;
                    logStream.end();
                }
                const fullStderr = stderrChunks.join('');
                const crashStackTrace = extractCrashStackTrace(fullStderr);
                // If we haven't resolved the startup promise yet, reject it.
                if (!resolved) {
                    resolved = true;
                    clearTimeout(timer);
                    reject(new Error(`Language server exited unexpectedly (code=${code}, signal=${signal})`));
                }
                exitResolve({ code, signal, crashStackTrace });
            });
        });"""

    new_spawn_block = """        const attemptId = ++_spawnAttemptSeq;
        const child = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {
            stdio: ['pipe', 'pipe', 'pipe'],
            env,
        });
        _lsProcess = child;
        _lsStdinIsLiveness = !!wsl;
        if (!headless && !wsl) {
            child.stdin.end();
        }
        const combined = new stream_1.PassThrough();
        child.stdout.pipe(combined, { end: false });
        child.stderr.pipe(combined, { end: false });
        const stderrChunks = [];
        let stderrLength = 0;
        let stderrClosed = false;
        const stderrClosePromise = new Promise((res) => {
            child.stderr.once('close', () => {
                stderrClosed = true;
                res();
            });
        });
        child.stderr.on('data', (data) => {
            const str = data.toString();
            stderrChunks.push(str);
            stderrLength += str.length;
            while (stderrChunks.length > 0 && stderrLength > MAX_STDERR_BUFFER) {
                stderrLength -= stderrChunks.shift().length;
            }
        });
        let resolved = false;
        let logStreamEnded = false;
        let timer = null;
        const endLogStreamSafe = () => {
            if (!logStreamEnded) {
                logStreamEnded = true;
                logStream.end();
            }
        };
        child.once('error', (spawnErr) => {
            const exited = child.exitCode !== null || child.signalCode !== null || child.pid === undefined;
            if (exited) {
                clearLsProcess(child);
            }
            endLogStreamSafe();
            if (!resolved) {
                resolved = true;
                if (timer !== null) clearTimeout(timer);
                spawnErr.isSpawnError = child.pid === undefined;
                spawnErr.childConfirmedExited = exited;
                reject(spawnErr);
            }
        });
        timer = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                void terminateChildBounded(child, 3000).then((exited) => {
                    if (exited) {
                        clearLsProcess(child);
                    }
                    endLogStreamSafe();
                    const err = new Error(`Timeout: language server (attempt ${attemptId}) did not report its port within ${LS_STARTUP_TIMEOUT_MS / 1000}s`);
                    err.isStartupTimeout = true;
                    err.childConfirmedExited = exited;
                    err.fatalUnkillableChild = !exited;
                    reject(err);
                });
            }
        }, LS_STARTUP_TIMEOUT_MS);
        const rl = readline.createInterface({ input: combined, crlfDelay: Infinity });
        rl.on('close', endLogStreamSafe);
        rl.on('line', (line) => {
            if (!logStreamEnded) {
                logStream.write(line + '\\n');
            }
            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    _lsPort = actualPort;
                    global.__agyLsGeneration = (global.__agyLsGeneration || 0) + 1;
                    try { global.__agyWriteLiveHubSession?.(actualPort); } catch {}
                    resolve({
                        port: actualPort,
                        process: child,
                        exitPromise,
                    });
                }
            }
            const authMatch = AUTH_URL_PATTERN.exec(line);
            if (authMatch) {
                console.log('\\n' + '='.repeat(60));
                console.log('  Please visit the following URL to authorize.');
                console.log('  After authorizing, paste the authorization code below.');
                console.log(`  ${authMatch[0]}`);
                console.log('='.repeat(60) + '\\n');
            }
            const openUrl = extractOpenUrl(line);
            if (openUrl) {
                console.log(`Opening URL requested by the language server: ${openUrl}`);
                void electron_1.shell.openExternal(openUrl);
            }
        });
        const exitPromise = new Promise((exitResolve) => {
            child.once('exit', (code, signal) => {
                clearLsProcess(child);
                // Bounded 1500ms stderr drain so inherited stdio pipes never hang exitPromise
                void Promise.race([
                    stderrClosePromise,
                    new Promise((r) => setTimeout(r, stderrClosed ? 0 : 1500)),
                ]).then(() => {
                    try { rl.close(); } catch {}
                    try { combined.destroy(); } catch {}
                    try { child.stderr.removeAllListeners(); } catch {}
                    try { child.stdout.removeAllListeners(); } catch {}
                    endLogStreamSafe();
                    const fullStderr = stderrChunks.join('');
                    const crashStackTrace = extractCrashStackTrace(fullStderr);
                    if (!resolved) {
                        resolved = true;
                        clearTimeout(timer);
                        const err = new Error(`Language server exited unexpectedly (code=${code}, signal=${signal})`);
                        err.childConfirmedExited = true;
                        err.stderrText = fullStderr;
                        err.isPortConflict = /EADDRINUSE|address already in use|Only one usage of each socket address/i.test(fullStderr);
                        reject(err);
                    }
                    exitResolve({ code, signal, crashStackTrace });
                });
            });
        });"""

    old_spawn_block_v234 = """        _lsProcess = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {
            stdio: ['pipe', 'pipe', 'pipe'],
            env,
        });
        _lsStdinIsLiveness = !!wsl;
        _lsProcess.stdin?.on?.('error', () => {
            // Ignore EPIPE if the child exits before consuming stdin.
        });
        if (hasHostBridgeToken && hostBridgeToken) {
            if (wsl) {
                // `--exit_on_stdin_close` is true: `readHostTokensFromStdin` returns
                // immediately after line 1, and stdin must stay open for liveness.
                _lsProcess.stdin?.write?.(`${hostBridgeToken}\\n`);
            }
            else if (headless) {
                // `--exit_on_stdin_close` is false, and stdin stays open for headless
                // OAuth input: send line 1 + empty line 2 so LS startup does not block.
                _lsProcess.stdin?.write?.(`${hostBridgeToken}\\n\\n`);
            }
            else {
                // Desktop local mode: write hostBridgeToken + empty line 2 and close stdin.
                _lsProcess.stdin?.end?.(`${hostBridgeToken}\\n\\n`);
            }
        }
        else if (!headless && !wsl) {
            // Close stdin immediately — the LS may block waiting for metadata on stdin.
            // In WSL mode stdin must stay open: it is the LS's liveness signal.
            _lsProcess.stdin?.end?.();
        }
        const combined = new stream_1.PassThrough();
        _lsProcess.stdout.pipe(combined, { end: false });
        _lsProcess.stderr.pipe(combined, { end: false });
        // Buffer stderr for crash log extraction (ring buffer)
        const stderrChunks = [];
        let stderrLength = 0;
        _lsProcess.stderr.on('data', (data) => {
            const str = data.toString();
            stderrChunks.push(str);
            stderrLength += str.length;
            while (stderrChunks.length > 0 && stderrLength > MAX_STDERR_BUFFER) {
                stderrLength -= stderrChunks.shift().length;
            }
        });
        let resolved = false;
        let logStreamEnded = false;
        const timer = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                reject(new Error(`Timeout: language server did not report its port within ${LS_STARTUP_TIMEOUT_MS / 1000}s`));
            }
        }, LS_STARTUP_TIMEOUT_MS);
        const rl = readline.createInterface({ input: combined, crlfDelay: Infinity });
        rl.on('close', () => {
            if (!logStreamEnded) {
                logStreamEnded = true;
                logStream.end();
            }
        });
        rl.on('line', (line) => {
            if (!logStreamEnded) {
                logStream.write(line + '\\n');
            }
            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: actualPort, csrfToken: csrf });
                    resolve({
                        port: actualPort,
                        process: _lsProcess,
                        exitPromise,
                    });
                }
            }
            const authMatch = AUTH_URL_PATTERN.exec(line);
            if (authMatch) {
                console.log('\\n' + '='.repeat(60));
                console.log('  Please visit the following URL to authorize.');
                console.log('  After authorizing, paste the authorization code below.');
                console.log(`  ${authMatch[0]}`);
                console.log('='.repeat(60) + '\\n');
            }
            const openUrl = extractOpenUrl(line);
            if (openUrl) {
                console.log(`Opening URL requested by the language server: ${openUrl}`);
                void electron_1.shell.openExternal(openUrl);
            }
        });
        // Exit promise — resolves whenever the process exits (whether during
        // startup or after). Includes crash stack trace extraction.
        const proc = _lsProcess;
        const exitPromise = new Promise((exitResolve) => {
            proc.on('exit', (code, signal) => {
                if (_lsProcess === proc) {
                    clearLsProcess();
                }
                if (!logStreamEnded) {
                    logStreamEnded = true;
                    logStream.end();
                }
                const fullStderr = stderrChunks.join('');
                const crashStackTrace = extractCrashStackTrace(fullStderr);
                // If we haven't resolved the startup promise yet, reject it.
                if (!resolved) {
                    resolved = true;
                    clearTimeout(timer);
                    reject(new Error(`Language server exited unexpectedly (code=${code}, signal=${signal})`));
                }
                exitResolve({ code, signal, crashStackTrace });
            });
        });"""

    new_spawn_block_v234 = """        const attemptId = ++_spawnAttemptSeq;
        const child = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {
            stdio: ['pipe', 'pipe', 'pipe'],
            env,
        });
        _lsProcess = child;
        _lsStdinIsLiveness = !!wsl;
        child.stdin?.on?.('error', () => {
            // Ignore EPIPE if the child exits before consuming stdin.
        });
        if (hasHostBridgeToken && hostBridgeToken) {
            if (wsl) {
                child.stdin?.write?.(`${hostBridgeToken}\\n`);
            }
            else if (headless) {
                child.stdin?.write?.(`${hostBridgeToken}\\n\\n`);
            }
            else {
                child.stdin?.end?.(`${hostBridgeToken}\\n\\n`);
            }
        }
        else if (!headless && !wsl) {
            child.stdin?.end?.();
        }
        const combined = new stream_1.PassThrough();
        child.stdout.pipe(combined, { end: false });
        child.stderr.pipe(combined, { end: false });
        const stderrChunks = [];
        let stderrLength = 0;
        let stderrClosed = false;
        const stderrClosePromise = new Promise((res) => {
            child.stderr.once('close', () => {
                stderrClosed = true;
                res();
            });
        });
        child.stderr.on('data', (data) => {
            const str = data.toString();
            stderrChunks.push(str);
            stderrLength += str.length;
            while (stderrChunks.length > 0 && stderrLength > MAX_STDERR_BUFFER) {
                stderrLength -= stderrChunks.shift().length;
            }
        });
        let resolved = false;
        let logStreamEnded = false;
        let timer = null;
        const endLogStreamSafe = () => {
            if (!logStreamEnded) {
                logStreamEnded = true;
                logStream.end();
            }
        };
        child.once('error', (spawnErr) => {
            const exited = child.exitCode !== null || child.signalCode !== null || child.pid === undefined;
            if (exited) {
                clearLsProcess(child);
            }
            endLogStreamSafe();
            if (!resolved) {
                resolved = true;
                if (timer !== null) clearTimeout(timer);
                spawnErr.isSpawnError = child.pid === undefined;
                spawnErr.childConfirmedExited = exited;
                reject(spawnErr);
            }
        });
        timer = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                void terminateChildBounded(child, 3000).then((exited) => {
                    if (exited) {
                        clearLsProcess(child);
                    }
                    endLogStreamSafe();
                    const err = new Error(`Timeout: language server (attempt ${attemptId}) did not report its port within ${LS_STARTUP_TIMEOUT_MS / 1000}s`);
                    err.isStartupTimeout = true;
                    err.childConfirmedExited = exited;
                    err.fatalUnkillableChild = !exited;
                    reject(err);
                });
            }
        }, LS_STARTUP_TIMEOUT_MS);
        const rl = readline.createInterface({ input: combined, crlfDelay: Infinity });
        rl.on('close', endLogStreamSafe);
        rl.on('line', (line) => {
            if (!logStreamEnded) {
                logStream.write(line + '\\n');
            }
            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: actualPort, csrfToken: csrf });
                    global.__agyLsGeneration = (global.__agyLsGeneration || 0) + 1;
                    try { global.__agyWriteLiveHubSession?.(actualPort); } catch {}
                    resolve({
                        port: actualPort,
                        process: child,
                        exitPromise,
                    });
                }
            }
            const authMatch = AUTH_URL_PATTERN.exec(line);
            if (authMatch) {
                console.log('\\n' + '='.repeat(60));
                console.log('  Please visit the following URL to authorize.');
                console.log('  After authorizing, paste the authorization code below.');
                console.log(`  ${authMatch[0]}`);
                console.log('='.repeat(60) + '\\n');
            }
            const openUrl = extractOpenUrl(line);
            if (openUrl) {
                console.log(`Opening URL requested by the language server: ${openUrl}`);
                void electron_1.shell.openExternal(openUrl);
            }
        });
        const exitPromise = new Promise((exitResolve) => {
            child.once('exit', (code, signal) => {
                clearLsProcess(child);
                // Bounded 1500ms stderr drain so inherited stdio pipes never hang exitPromise
                void Promise.race([
                    stderrClosePromise,
                    new Promise((r) => setTimeout(r, stderrClosed ? 0 : 1500)),
                ]).then(() => {
                    try { rl.close(); } catch {}
                    try { combined.destroy(); } catch {}
                    try { child.stderr.removeAllListeners(); } catch {}
                    try { child.stdout.removeAllListeners(); } catch {}
                    endLogStreamSafe();
                    const fullStderr = stderrChunks.join('');
                    const crashStackTrace = extractCrashStackTrace(fullStderr);
                    if (!resolved) {
                        resolved = true;
                        clearTimeout(timer);
                        const err = new Error(`Language server exited unexpectedly (code=${code}, signal=${signal})`);
                        err.childConfirmedExited = true;
                        err.stderrText = fullStderr;
                        err.isPortConflict = /EADDRINUSE|address already in use|Only one usage of each socket address/i.test(fullStderr);
                        reject(err);
                    }
                    exitResolve({ code, signal, crashStackTrace });
                });
            });
        });"""

    old_spawn_block_v240 = old_spawn_block_v234.replace(
        """        let resolved = false;
        let logStreamEnded = false;""",
        """        let resolved = false;
        let httpPort;
        let httpsPort;
        let logStreamEnded = false;""",
        1,
    ).replace(
        """            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: actualPort, csrfToken: csrf });
                    resolve({
                        port: actualPort,
                        process: _lsProcess,
                        exitPromise,
                    });
                }
            }""",
        """            if (!resolved) {
                const httpsMatch = HTTPS_PORT_PATTERN.exec(line);
                if (httpsMatch) {
                    httpsPort = parseInt(httpsMatch[1], 10);
                }
                const httpMatch = HTTP_PORT_PATTERN.exec(line);
                if (httpMatch) {
                    httpPort = parseInt(httpMatch[1], 10);
                }
                if (httpPort !== undefined && httpsPort !== undefined) {
                    resolved = true;
                    clearTimeout(timer);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: httpPort, csrfToken: csrf });
                    resolve({
                        port: httpPort,
                        httpsPort,
                        process: _lsProcess,
                        exitPromise,
                    });
                }
            }""",
        1,
    )

    new_spawn_block_v240 = new_spawn_block_v234.replace(
        """        let resolved = false;
        let logStreamEnded = false;""",
        """        let resolved = false;
        let httpPort;
        let httpsPort;
        let logStreamEnded = false;""",
        1,
    ).replace(
        """            if (!resolved) {
                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: actualPort, csrfToken: csrf });
                    global.__agyLsGeneration = (global.__agyLsGeneration || 0) + 1;
                    try { global.__agyWriteLiveHubSession?.(actualPort); } catch {}
                    resolve({
                        port: actualPort,
                        process: child,
                        exitPromise,
                    });
                }
            }""",
        """            if (!resolved) {
                const httpsMatch = HTTPS_PORT_PATTERN.exec(line);
                if (httpsMatch) {
                    httpsPort = parseInt(httpsMatch[1], 10);
                }
                const httpMatch = HTTP_PORT_PATTERN.exec(line);
                if (httpMatch) {
                    httpPort = parseInt(httpMatch[1], 10);
                }
                if (httpPort !== undefined && httpsPort !== undefined) {
                    resolved = true;
                    clearTimeout(timer);
                    (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: httpPort, csrfToken: csrf });
                    global.__agyLsGeneration = (global.__agyLsGeneration || 0) + 1;
                    try { global.__agyWriteLiveHubSession?.(httpPort); } catch {}
                    resolve({
                        port: httpPort,
                        httpsPort,
                        process: child,
                        exitPromise,
                    });
                }
            }""",
        1,
    )

    old_spawn_block_v241 = old_spawn_block_v234.replace(
        """                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);""",
        """                const httpMatch = HTTP_PORT_PATTERN.exec(line);
                if (httpMatch) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(httpMatch[1], 10);""",
        1,
    )

    new_spawn_block_v241 = new_spawn_block_v234.replace(
        """                const m = PORT_PATTERN.exec(line);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(m[1], 10);""",
        """                const httpMatch = HTTP_PORT_PATTERN.exec(line);
                if (httpMatch) {
                    resolved = true;
                    clearTimeout(timer);
                    const actualPort = parseInt(httpMatch[1], 10);""",
        1,
    )

    if old_spawn_block_v241 in code:
        assert code.count(old_spawn_block_v241) == 1, "languageServer.js v2.41.1 spawn block anchor not unique"
        code = code.replace(old_spawn_block_v241, new_spawn_block_v241, 1)
    elif old_spawn_block_v240 in code:
        code = code.replace(old_spawn_block_v240, new_spawn_block_v240, 1)
    elif old_spawn_block_v234 in code:
        code = code.replace(old_spawn_block_v234, new_spawn_block_v234, 1)
    else:
        assert old_spawn_block in code, "languageServer.js spawn block anchor not found"
        code = code.replace(old_spawn_block, new_spawn_block, 1)

    old_mon1 = "monitorLsCrashInternal(handle, port, csrf, options);"
    new_mon1 = "monitorLsCrashInternal(handle, handle.port, csrf, options);"
    assert old_mon1 in code, "languageServer.js monitorLsCrashInternal(handle) anchor not found"
    code = code.replace(old_mon1, new_mon1, 1)

    old_crash = """    void handle.exitPromise.then(async (exitInfo) => {
        clearLsProcess();"""
    new_crash = """    void handle.exitPromise.then(async (exitInfo) => {
        clearLsProcess(handle.process);"""
    assert old_crash in code, "languageServer.js clearLsProcess in monitorLsCrashInternal anchor not found"
    code = code.replace(old_crash, new_crash, 1)

    old_restart_v234 = """            const newHandle = await startLanguageServer(port, csrf, options);
            (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: newHandle.port, csrfToken: csrf });
            if (options.onPortChanged) {
                options.onPortChanged(newHandle.port);
            }
            // Recurse
            monitorLsCrashInternal(newHandle, port, csrf, options);"""

    new_restart_v234 = """            let newHandle;
            try {
                newHandle = await startLanguageServer(port, csrf, options);
            } catch (firstErr) {
                const canFallbackPort0 = (
                    !_intentionalTermination &&
                    port !== 0 &&
                    !firstErr.isSpawnError &&
                    !firstErr.fatalUnkillableChild &&
                    firstErr.childConfirmedExited === true &&
                    firstErr.isPortConflict === true &&
                    _lsProcess === null
                );
                if (!canFallbackPort0) {
                    throw firstErr;
                }
                console.warn('[LS Supervisor] Port ' + port + ' bind conflict confirmed and previous child exited; falling back to port 0');
                newHandle = await startLanguageServer(0, csrf, options);
            }
            (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: newHandle.port, csrfToken: csrf });
            if (options.onPortChanged) {
                options.onPortChanged(newHandle.port);
            }
            monitorLsCrashInternal(newHandle, newHandle.port, csrf, options);"""

    old_restart = """            const newHandle = await startLanguageServer(port, csrf, options);
            _lsPort = newHandle.port;
            if (options.onPortChanged) {
                options.onPortChanged(_lsPort);
            }
            // Recurse
            monitorLsCrashInternal(newHandle, port, csrf, options);"""

    new_restart = """            let newHandle;
            try {
                newHandle = await startLanguageServer(port, csrf, options);
            } catch (firstErr) {
                const canFallbackPort0 = (
                    !_intentionalTermination &&
                    port !== 0 &&
                    !firstErr.isSpawnError &&
                    !firstErr.fatalUnkillableChild &&
                    firstErr.childConfirmedExited === true &&
                    firstErr.isPortConflict === true &&
                    _lsProcess === null
                );
                if (!canFallbackPort0) {
                    throw firstErr;
                }
                console.warn('[LS Supervisor] Port ' + port + ' bind conflict confirmed and previous child exited; falling back to port 0');
                newHandle = await startLanguageServer(0, csrf, options);
            }
            _lsPort = newHandle.port;
            if (options.onPortChanged) {
                options.onPortChanged(_lsPort);
            }
            monitorLsCrashInternal(newHandle, newHandle.port, csrf, options);"""

    old_restart_v240 = """            const newHandle = await startLanguageServer(port, csrf, options);
            (0, authBootstrap_1.setActiveLanguageServerAuth)({ port: newHandle.port, csrfToken: csrf });
            if (options.onPortChanged) {
                if (newHandle.httpsPort !== undefined) {
                    options.onPortChanged(newHandle.port, newHandle.httpsPort);
                }
                else {
                    options.onPortChanged(newHandle.port);
                }
            }
            // Recurse
            monitorLsCrashInternal(newHandle, port, csrf, options);"""

    new_restart_v240 = new_restart_v234.replace(
        """            if (options.onPortChanged) {
                options.onPortChanged(newHandle.port);
            }""",
        """            if (options.onPortChanged) {
                if (newHandle.httpsPort !== undefined) {
                    options.onPortChanged(newHandle.port, newHandle.httpsPort);
                }
                else {
                    options.onPortChanged(newHandle.port);
                }
            }""",
        1,
    )

    if old_restart_v240 in code:
        return code.replace(old_restart_v240, new_restart_v240, 1)
    if old_restart_v234 in code:
        return code.replace(old_restart_v234, new_restart_v234, 1)
    assert old_restart in code, "languageServer.js restart block anchor not found"
    return code.replace(old_restart, new_restart, 1)


def patch_main_js(code: str) -> str:
    """Fix Round 4 Section III.8: Only reload windows matching WINDOW_ORIGIN; skip non-LS windows."""
    old_port_cb_v226 = """            onPortChanged: (newPort) => {
                const newUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}/`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newUrl}`);
                // Apply cert trust
                (0, languageServer_1.setupLocalCertTrust)();
                if (!HEADLESS) {
                    const windows = electron_1.BrowserWindow.getAllWindows();
                    for (const win of windows) {
                        void win.loadURL(newUrl);
                    }
                }
            },"""

    old_port_cb_v227 = old_port_cb_v226.replace(
        "const windows = electron_1.BrowserWindow.getAllWindows();",
        "const windows = (0, utils_1.getHubWindows)();",
    )

    old_port_cb_v234 = """            onPortChanged: (newPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/`);
                // Apply cert trust
                (0, languageServer_1.setupLocalCertTrust)();
                // Main-process ActuatorService streams follow the LS to its new port.
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);
                if (!HEADLESS) {
                    // Hub windows only: the desktop HUD and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    new_port_cb_v234 = """            onPortChanged: (newPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                const lsGen = global.__agyLsGeneration || 1;
                global.__agyLastPort = newPort;
                try { global.__agyWriteLiveHubSession?.(newPort); } catch {}
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/ (gen=${lsGen})`);
                // Apply cert trust
                (0, languageServer_1.setupLocalCertTrust)();
                // Main-process ActuatorService streams follow the LS to its new port.
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);
                if (!HEADLESS) {
                    // Hub windows only: the desktop HUD and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    for (const w of windows) {
                        if (w && !w.isDestroyed?.()) {
                            const wc = (0, utils_1.getHubWebContents)(w) || w.webContents;
                            if (wc && !wc.isDestroyed?.()) {
                                wc.send('agy:preferences-changed', { lsGeneration: lsGen });
                            }
                        }
                    }
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    old_port_cb_v233 = """            onPortChanged: (newPort) => {
                lsExited = false;
                mendelFlagSync?.onPortChanged(newPort);
                const newUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}/`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newUrl}`);
                // Apply cert trust
                (0, languageServer_1.setupLocalCertTrust)();
                // Main-process ActuatorService streams follow the LS to its new port.
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);
                if (!HEADLESS) {
                    // Hub windows only: the desktop HUD keeps its own page.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    for (const win of windows) {
                        void win.loadURL(newUrl);
                    }
                }
            },"""

    old_port_cb_v232 = old_port_cb_v226.replace(
        "const windows = electron_1.BrowserWindow.getAllWindows();",
        "const windows = (0, utils_1.getLocalHubWindows)();",
    )

    old_port_cb_v229 = """            onPortChanged: (newPort) => {
                const newUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}/`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newUrl}`);
                // Apply cert trust
                (0, languageServer_1.setupLocalCertTrust)();
                if (!HEADLESS) {
                    const windows = (0, utils_1.getHubWindows)();
                    for (const win of windows) {
                        const hubContents = (0, utils_1.getHubWebContents)(win);
                        if (hubContents && !hubContents.isDestroyed?.()) {
                            void hubContents.loadURL(newUrl);
                        }
                    }
                }
            },"""

    new_port_cb = """            onPortChanged: (newPort) => {
                (0, languageServer_1.setupLocalCertTrust)();
                const lsGen = global.__agyLsGeneration || 1;
                const getLocalWins = () => (typeof utils_1 !== 'undefined' && typeof utils_1.getLocalHubWindows === 'function')
                    ? (0, utils_1.getLocalHubWindows)()
                    : ((typeof utils_1 !== 'undefined' && typeof utils_1.getHubWindows === 'function')
                        ? (0, utils_1.getHubWindows)()
                        : electron_1.BrowserWindow.getAllWindows());
                if (!HEADLESS) {
                    const allWins = getLocalWins();
                    for (const w of allWins) {
                        if (w && !w.isDestroyed?.()) {
                            const wc = typeof utils_1 !== 'undefined' && typeof utils_1.getHubWebContents === 'function' ? (0, utils_1.getHubWebContents)(w) : w.webContents;
                            if (wc && !wc.isDestroyed?.()) {
                                wc.send('agy:preferences-changed', { lsGeneration: lsGen });
                            }
                        }
                    }
                }
                if (global.__agyLastPort === newPort) {
                    console.log(`[Auto-Restart] Reused same port ${newPort} (gen=${lsGen}), skipping window reload`);
                    return;
                }
                global.__agyLastPort = newPort;
                try { global.__agyWriteLiveHubSession?.(newPort); } catch {}
                console.log(`[Auto-Restart] Port changed to ${newPort}! Updating registered AGY windows...`);
                if (!HEADLESS) {
                    const windows = getLocalWins();
                    for (const win of windows) {
                        if (!win || win.isDestroyed?.()) continue;
                        try {
                            const wc = typeof utils_1 !== 'undefined' && typeof utils_1.getHubWebContents === 'function' ? (0, utils_1.getHubWebContents)(win) : win.webContents;
                            if (!wc || wc.isDestroyed?.()) continue;
                            const cur = wc.getURL() || '';
                            const parsed = new URL(cur);
                            if (
                                (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
                                parsed.hostname === '127.0.0.1' &&
                                parsed.username === '' &&
                                parsed.password === ''
                            ) {
                                parsed.port = String(newPort);
                                void wc.loadURL(parsed.toString());
                            }
                        } catch {}
                    }
                }
            },"""

    new_port_cb_v233 = new_port_cb.replace(
        """            onPortChanged: (newPort) => {
                (0, languageServer_1.setupLocalCertTrust)();""",
        """            onPortChanged: (newPort) => {
                lsExited = false;
                mendelFlagSync?.onPortChanged(newPort);
                (0, languageServer_1.setupLocalCertTrust)();
                // Main-process ActuatorService streams follow the LS to its new port.
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);""",
        1,
    )

    old_port_cb_v235 = old_port_cb_v234.replace(
        "// Hub windows only: the desktop HUD and SSH windows keep their own pages.",
        "// Hub windows only: aux windows and SSH windows keep their own pages.",
    )
    new_port_cb_v235 = new_port_cb_v234.replace(
        "// Hub windows only: the desktop HUD and SSH windows keep their own pages.",
        "// Hub windows only: aux windows and SSH windows keep their own pages.",
    )

    old_port_cb_v240 = """            onPortChanged: (newPort, newHttpsPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/`);
                // Main-process ActuatorService streams still dial TLS HTTP/2 until
                // migrated to h2c in a separate change.
                if (newHttpsPort !== undefined) {
                    (0, mainClient_1.mainActuatorClientPortChanged)(newHttpsPort);
                }
                else {
                    console.error('[Main] Language server restart did not report an HTTPS port; main ActuatorClient not updated');
                }
                if (!HEADLESS) {
                    // Hub windows only: aux windows and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    new_port_cb_v240 = """            onPortChanged: (newPort, newHttpsPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                const lsGen = global.__agyLsGeneration || 1;
                global.__agyLastPort = newPort;
                try { global.__agyWriteLiveHubSession?.(newPort); } catch {}
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/ (gen=${lsGen})`);
                // Main-process ActuatorService streams still dial TLS HTTP/2 until
                // migrated to h2c in a separate change.
                if (newHttpsPort !== undefined) {
                    (0, mainClient_1.mainActuatorClientPortChanged)(newHttpsPort);
                }
                else {
                    console.error('[Main] Language server restart did not report an HTTPS port; main ActuatorClient not updated');
                }
                if (!HEADLESS) {
                    // Hub windows only: aux windows and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    for (const w of windows) {
                        if (w && !w.isDestroyed?.()) {
                            const wc = (0, utils_1.getHubWebContents)(w) || w.webContents;
                            if (wc && !wc.isDestroyed?.()) {
                                wc.send('agy:preferences-changed', { lsGeneration: lsGen });
                            }
                        }
                    }
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    old_port_cb_v241 = """            onPortChanged: (newPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/`);
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);
                if (!HEADLESS) {
                    // Hub windows only: aux windows and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    new_port_cb_v241 = """            onPortChanged: (newPort) => {
                lsExited = false;
                void (0, browserViewerHandler_1.resetBrowserViewerSessions)();
                (0, captureWindow_1.disposeCaptureWindow)();
                mendelFlagSync?.onPortChanged(newPort);
                const newBaseUrl = `${constants_1.WINDOW_ORIGIN}:${newPort}`;
                const lsGen = global.__agyLsGeneration || 1;
                global.__agyLastPort = newPort;
                try { global.__agyWriteLiveHubSession?.(newPort); } catch {}
                console.log(`[Auto-Restart] Port changed! Reloading all windows with URL: ${newBaseUrl}/ (gen=${lsGen})`);
                (0, mainClient_1.mainActuatorClientPortChanged)(newPort);
                if (!HEADLESS) {
                    // Hub windows only: aux windows and SSH windows keep their own pages.
                    const windows = (0, utils_1.getLocalHubWindows)();
                    for (const w of windows) {
                        if (w && !w.isDestroyed?.()) {
                            const wc = (0, utils_1.getHubWebContents)(w) || w.webContents;
                            if (wc && !wc.isDestroyed?.()) {
                                wc.send('agy:preferences-changed', { lsGeneration: lsGen });
                            }
                        }
                    }
                    if (windows.length === 0 && pendingDeepLink !== null) {
                        (0, utils_1.createWindow)(`${newBaseUrl}/`, storageManager);
                        electron_1.app.focus({ steal: true });
                    }
                    else {
                        for (const win of windows) {
                            const currentUrl = (0, utils_1.getHubWebContents)(win)?.getURL?.();
                            const targetUrl = (0, authBootstrap_1.buildLsRestartWindowUrl)(currentUrl, newBaseUrl);
                            if (targetUrl) {
                                void (0, utils_1.loadHubWindowUrl)(win, targetUrl);
                            }
                        }
                    }
                }
            },"""

    old_port_cb_v242 = old_port_cb_v241.replace(
        "                mendelFlagSync?.onPortChanged(newPort);\n",
        "                mendelFlagSync?.onPortChanged(newPort);\n"
        "                (0, computer_1.resetComputerBrowserDeniedState)();\n",
        1,
    )
    new_port_cb_v242 = new_port_cb_v241.replace(
        "                mendelFlagSync?.onPortChanged(newPort);\n",
        "                mendelFlagSync?.onPortChanged(newPort);\n"
        "                (0, computer_1.resetComputerBrowserDeniedState)();\n",
        1,
    )

    if old_port_cb_v242 in code:
        assert code.count(old_port_cb_v242) == 1, "main.js v2.42.0 onPortChanged anchor not unique"
        return code.replace(old_port_cb_v242, new_port_cb_v242, 1)
    if old_port_cb_v241 in code:
        assert code.count(old_port_cb_v241) == 1, "main.js v2.41.1 onPortChanged anchor not unique"
        return code.replace(old_port_cb_v241, new_port_cb_v241, 1)
    if old_port_cb_v240 in code:
        return code.replace(old_port_cb_v240, new_port_cb_v240, 1)
    if old_port_cb_v235 in code:
        return code.replace(old_port_cb_v235, new_port_cb_v235, 1)
    if old_port_cb_v234 in code:
        return code.replace(old_port_cb_v234, new_port_cb_v234, 1)
    if old_port_cb_v233 in code:
        return code.replace(old_port_cb_v233, new_port_cb_v233, 1)
    if old_port_cb_v232 in code:
        return code.replace(old_port_cb_v232, new_port_cb, 1)
    if old_port_cb_v229 in code:
        return code.replace(old_port_cb_v229, new_port_cb, 1)
    if old_port_cb_v227 in code:
        return code.replace(old_port_cb_v227, new_port_cb, 1)
    assert old_port_cb_v226 in code, "main.js onPortChanged anchor not found"
    return code.replace(old_port_cb_v226, new_port_cb, 1)


def build_candidate_asar(orig_asar_path: Path, loader_path: Path, candidate_asar_path: Path, staging_js_dir: Path) -> dict:
    raw_orig = orig_asar_path.read_bytes()
    orig_sha = sha256_hex(raw_orig)

    _, hdr_sz, _, json_sz = struct.unpack_from("<IIII", raw_orig, 0)
    orig_header = json.loads(raw_orig[16 : 16 + json_sz].decode("utf-8"))
    orig_data_start = 8 + hdr_sz

    pkg_info = orig_header["files"]["package.json"]
    pkg_bytes = raw_orig[orig_data_start + int(pkg_info["offset"]) : orig_data_start + int(pkg_info["offset"]) + int(pkg_info["size"])]
    pkg_json = json.loads(pkg_bytes.decode("utf-8"))
    app_version = pkg_json.get("version", "unknown")

    search_path = os.environ.get("PATH", "") + os.pathsep + "/opt/homebrew/bin:/usr/local/bin"
    node_bin = shutil.which("node", path=search_path) or "node"
    chk_loader = subprocess.run([node_bin, "--check", str(loader_path)], capture_output=True, text=True)
    if chk_loader.returncode != 0:
        raise RuntimeError(f"Syntax error in {loader_path.name}:\n{chk_loader.stderr}")

    loader_raw = loader_path.read_bytes()
    loader_sha = sha256_hex(loader_raw)
    loader_len = len(loader_raw)

    patchers = {
        "storage.js": patch_storage_js,
        "ipcHandlers.js": patch_ipc_handlers_js,
        "preload.js": patch_preload_js,
        "utils.js": lambda code: patch_utils_js(code, loader_sha, loader_len),
        "menu.js": patch_menu_js,
        "debugConsole.js": patch_debug_console_js,
        "languageServer.js": patch_language_server_js,
        "main.js": patch_main_js,
    }

    staging_js_dir.mkdir(parents=True, exist_ok=True)
    patched_dist_bytes: dict[str, bytes] = {}
    dist_entries = orig_header["files"]["dist"]["files"]
    for fname, patch_fn in patchers.items():
        if fname not in dist_entries:
            continue
        finfo = dist_entries[fname]
        off, sz = int(finfo["offset"]), int(finfo["size"])
        orig_code = raw_orig[orig_data_start + off : orig_data_start + off + sz].decode("utf-8").replace("\r\n", "\n")
        new_code = patch_fn(orig_code)
        staged_file = staging_js_dir / fname
        staged_file.write_bytes(new_code.encode("utf-8"))

        chk = subprocess.run([node_bin, "--check", str(staged_file)], capture_output=True, text=True)
        if chk.returncode != 0:
            raise RuntimeError(f"Syntax error in patched dist/{fname}:\n{chk.stderr}")

        new_bytes = staged_file.read_bytes()
        patched_dist_bytes[fname] = new_bytes

    new_header = copy.deepcopy(orig_header)
    new_payload_chunks: list[bytes] = []
    current_offset = 0
    packed_count = 0
    unpacked_count = 0

    def walk_and_repack(node: dict, rel_parts: list[str]):
        nonlocal current_offset, packed_count, unpacked_count
        if "files" in node:
            for child_name, child_node in node["files"].items():
                walk_and_repack(child_node, rel_parts + [child_name])
            return

        if node.get("unpacked"):
            unpacked_count += 1
            return

        packed_count += 1
        if len(rel_parts) == 2 and rel_parts[0] == "dist" and rel_parts[1] in patched_dist_bytes:
            file_bytes = patched_dist_bytes[rel_parts[1]]
        else:
            old_off = int(node["offset"])
            old_sz = int(node["size"])
            file_bytes = raw_orig[orig_data_start + old_off : orig_data_start + old_off + old_sz]

        node["offset"] = str(current_offset)
        node["size"] = len(file_bytes)
        node["integrity"] = compute_asar_integrity(file_bytes)
        new_payload_chunks.append(file_bytes)
        current_offset += len(file_bytes)

    walk_and_repack(new_header, [])

    header_json_bytes = json.dumps(new_header, separators=(",", ":")).encode("utf-8")
    header_sha256 = sha256_hex(header_json_bytes)
    json_len = len(header_json_bytes)
    align_pad = (4 - (json_len % 4)) % 4
    inner_size = 4 + json_len + align_pad
    outer_size = 4 + inner_size

    asar_prefix = struct.pack("<IIII", 4, outer_size, inner_size, json_len) + header_json_bytes + (b"\x00" * align_pad)
    full_candidate = asar_prefix + b"".join(new_payload_chunks)

    candidate_asar_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_asar = candidate_asar_path.parent / f"app.asar.tmp.{os.getpid()}"
    tmp_asar.write_bytes(full_candidate)
    verify_asar_archive(tmp_asar)
    os.replace(tmp_asar, candidate_asar_path)
    cand_sha = sha256_hex(full_candidate)
    return {
        "app_version": app_version,
        "orig_sha256": orig_sha,
        "candidate_sha256": cand_sha,
        "header_sha256": header_sha256,
        "loader_sha256": loader_sha,
        "loader_bytes": loader_len,
        "utils_js_sha256": sha256_hex(patched_dist_bytes["utils.js"]) if "utils.js" in patched_dist_bytes else "",
        "patched_modules": list(patched_dist_bytes.keys()),
        "packed_files": packed_count,
        "unpacked_files": unpacked_count,
    }


def verify_asar_archive(asar_path: Path):
    raw = asar_path.read_bytes()
    p0, hdr_sz, inner_sz, json_sz = struct.unpack_from("<IIII", raw, 0)
    assert p0 == 4 and hdr_sz == inner_sz + 4
    hdr = json.loads(raw[16 : 16 + json_sz].decode("utf-8"))
    data_start = 8 + hdr_sz

    def verify_node(node: dict, path_str: str):
        if "files" in node:
            for k, v in node["files"].items():
                verify_node(v, f"{path_str}/{k}" if path_str else k)
            return
        if node.get("unpacked"):
            return
        off = int(node["offset"])
        sz = int(node["size"])
        chunk = raw[data_start + off : data_start + off + sz]
        assert len(chunk) == sz, f"Truncated chunk at {path_str}"
        expected_hash = node["integrity"]["hash"]
        actual_hash = sha256_hex(chunk)
        assert actual_hash == expected_hash, f"Hash mismatch at {path_str}"

    verify_node(hdr, "")
