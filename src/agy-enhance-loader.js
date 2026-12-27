/**
 * Antigravity Controlled Host Enhancement, In-Conversation Project/Folder Switcher & Mission HUD Runtime (v3.6.0-macos-merged)
 * - True async readyPromise & same-version idempotent reuse.
 * - Retired self-built DOM localization engine in favor of official built-in i18n (zero host text mutation).
 * - Native non-overlapping in-conversation Work Project & Work Folder Switcher mounted beside the titlebar breadcrumb.
 * - Full Mode C consumer suspension (disconnects observer, timers, and removes all #agy-* DOM hosts).
 * - MutationObserver strictly filters out all [id^="agy-"] self-mutations (zero self-trigger loop).
 * - True multi-page generatorMetadata pagination (reachedTail only on batch.length === 0) + global concurrency cap.
 * - Native CortexStepStatus enum mapping (DONE=3, INVALID=4, CANCELED=6, ERROR=7, INTERRUPTED=12) via stepsUpdate.steps.
 */
(function () {
  const VERSION = '3.6.0-macos-merged';

  if (
    globalThis.__AGY_V3__ &&
    globalThis.__AGY_V3__.version === VERSION &&
    typeof globalThis.__AGY_V3__.isDisposed === 'function' &&
    !globalThis.__AGY_V3__.isDisposed() &&
    globalThis.__AGY_V3__.readyPromise
  ) {
    return globalThis.__AGY_V3__.readyPromise;
  }

  if (globalThis.__AGY_V3__ && typeof globalThis.__AGY_V3__.dispose === 'function') {
    try {
      globalThis.__AGY_V3__.dispose();
    } catch (e) {}
  }

  let disposed = false;
  let consumersActive = false;
  const instanceId = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  let currentLsGeneration = 1;

  // ---------------------------------------------------------------------------
  // 1. Bridge & Preferences State
  // ---------------------------------------------------------------------------
  const bridge = globalThis.__AGY_BRIDGE__ || null;

  const DEFAULT_GLOBAL_PREFS = {
    enabled: true,
    theme: 'native',
    lang: 'zh-std',
    widescreen: false
  };

  let localRevision = 0;
  let globalPrefs = Object.assign({}, DEFAULT_GLOBAL_PREFS);

  const OFFICIAL_HIDDEN_FLAGS = {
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
    'enable-move-conversation-to-project': true,
    'context-window-selector': true,
    'enable-context-usage-indicator': true
  };

  async function runOneTimeLegacyFlagsReset() {
    try {
      if (window.__APP_CONFIG__) {
        window.__APP_CONFIG__.devMode = true;
      }
      const rawFlags = window.localStorage.getItem('jetski.developer.customFlagOverrides');
      let existing = {};
      if (rawFlags) {
        try { existing = JSON.parse(rawFlags) || {}; } catch (e) { existing = {}; }
      }
      const merged = Object.assign({}, existing, OFFICIAL_HIDDEN_FLAGS, {
        'context-window-selector': true,
        'enable-context-usage-indicator': true
      });
      const mergedStr = JSON.stringify(merged);
      if (rawFlags !== mergedStr) {
        window.localStorage.setItem('jetski.developer.customFlagOverrides', mergedStr);
        try {
          window.dispatchEvent(new StorageEvent('storage', {
            key: 'jetski.developer.customFlagOverrides',
            newValue: mergedStr,
            oldValue: rawFlags,
            storageArea: window.localStorage
          }));
        } catch (e) {}
      }

      if (!window.localStorage.getItem('agy_enhance_ctx_indicator_default_v2290')) {
        window.localStorage.setItem('agy_enhance_ctx_indicator_default_v2290', '1');
        if (window.localStorage.getItem('contextUsageIndicatorEnabled') === null) {
          window.localStorage.setItem('contextUsageIndicatorEnabled', 'true');
        }
        try {
          const stApi = window.nativeStorage || (window.electronAPI && window.electronAPI.storage);
          if (stApi && typeof stApi.getItems === 'function' && typeof stApi.updateItems === 'function') {
            Promise.resolve(stApi.getItems()).then((items) => {
              if (!items || items.contextUsageIndicatorEnabled === undefined) {
                stApi.updateItems({ contextUsageIndicatorEnabled: 'true' });
              }
            }).catch(() => {});
          }
        } catch (e) {}
      }

      const rawEnv = window.localStorage.getItem('jetski.developer.featureEnvironmentOverride');
      let needEnv = true;
      if (rawEnv) {
        try {
          const parsedEnv = JSON.parse(rawEnv);
          if (parsedEnv && parsedEnv.enabled === true && parsedEnv.userCohort === 'google') {
            needEnv = false;
          }
        } catch (e) {}
      }
      if (needEnv) {
        const envStr = JSON.stringify({ enabled: true, userCohort: 'google' });
        window.localStorage.setItem('jetski.developer.featureEnvironmentOverride', envStr);
        try {
          window.dispatchEvent(new StorageEvent('storage', {
            key: 'jetski.developer.featureEnvironmentOverride',
            newValue: envStr,
            oldValue: rawEnv,
            storageArea: window.localStorage
          }));
        } catch (e) {}
      }
      if (window.localStorage.getItem('jetski.projectV5Migration.regroupCardDismissed.v1') !== 'true') {
        window.localStorage.setItem('jetski.projectV5Migration.regroupCardDismissed.v1', 'true');
      }
    } catch (e) {}
  }

  let fmFlagsHotPatched = false;
  let cachedReduxStore = null;
  let cachedRouter = null;
  let cachedProjectMgmtService = null;

  function sanitizeWorkspaceAndGoogleCorpClutter() {
    try {
      if (window.localStorage.getItem('jetski.projectV5Migration.regroupCardDismissed.v1') !== 'true') {
        window.localStorage.setItem('jetski.projectV5Migration.regroupCardDismissed.v1', 'true');
      }
      const rootEl = document.getElementById('root') || document.body?.firstElementChild;
      if (!rootEl) return;
      const rk = Object.keys(rootEl).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
      if (!rk) return;

      let fm = null;
      let reduxStore = null;
      let router = null;
      let projSvc = null;
      const q = [rootEl[rk]];
      const seen = new Set();
      while (q.length > 0 && (!fm || !reduxStore || !router || !projSvc)) {
        const cur = q.shift();
        if (!cur || seen.has(cur)) continue;
        seen.add(cur);
        const val = cur.memoizedProps?.value;
        if (val && typeof val === 'object') {
          if (!fm && typeof val.get === 'function' && val.config && val.runtimeEnvironment) {
            fm = val;
          }
          if (!reduxStore) {
            if (val.store && typeof val.store.getState === 'function' && typeof val.store.dispatch === 'function') {
              reduxStore = val.store;
            } else if (typeof val.getState === 'function' && typeof val.dispatch === 'function') {
              reduxStore = val;
            }
          }
          if (!router && typeof val.navigate === 'function' && typeof val.buildLocation === 'function') {
            router = val;
          }
          if (!projSvc && val.core && val.core.projectManagementService) {
            projSvc = val.core.projectManagementService;
          }
        }
        if (cur.child) q.push(cur.child);
        if (cur.sibling) q.push(cur.sibling);
      }
      if (reduxStore) cachedReduxStore = reduxStore;
      if (router) cachedRouter = router;
      if (projSvc) cachedProjectMgmtService = projSvc;

      if (fm) {
        try {
          const cf = fm.runtimeEnvironment && fm.runtimeEnvironment.customFlags;
          let addedAnyFlag = false;
          if (Array.isArray(cf)) {
            for (const [fk, fv] of Object.entries(OFFICIAL_HIDDEN_FLAGS)) {
              if (fv && !cf.includes(fk)) {
                cf.push(fk);
                addedAnyFlag = true;
              }
            }
          }
          if (addedAnyFlag && fm.getCache && typeof fm.getCache.delete === 'function') {
            fm.getCache.delete('contextUsageIndicator');
            fm.getCache.delete('contextUsageIndicatorEnabled');
            fm.getCache.delete('contextWindowSelector');
          }
          if (!fmFlagsHotPatched) {
            fmFlagsHotPatched = true;
            const stApi = window.nativeStorage || (window.electronAPI && window.electronAPI.storage);
            if (stApi && typeof stApi.getItems === 'function' && typeof stApi.updateItems === 'function') {
              Promise.resolve(stApi.getItems()).then((items) => {
                if (!items || items.contextUsageIndicatorEnabled === undefined) {
                  stApi.updateItems({ contextUsageIndicatorEnabled: 'true' });
                }
              }).catch(() => {});
            }
          }
        } catch (e) {}
        const pc = fm.get('projectsCustomizations');
        if (pc && typeof pc === 'object') {
          pc.magicWorkspaceEnabled = false;
          pc.showHeadCustomizationsInMainScreen = false;
          pc.enableGoogleSettingsTab = false;
          pc.openNewConversation = ({ goToNewConversation: a, sectionId: c }) => {
            if (typeof a === 'function') a(c);
          };
          if (typeof pc.sidebarDropdownEntrypoints === 'function' && !pc.sidebarDropdownEntrypoints.__agyCleaned) {
            const origEntrypoints = pc.sidebarDropdownEntrypoints;
            const cleanedFn = function (handlers) {
              const items = origEntrypoints(handlers) || [];
              return items.filter(
                (it) =>
                  it &&
                  !it.createsVcsWorkspace &&
                  !['New Workspace', 'CitC Workspace', 'Cog Workspace', 'ABFS Workspace (Alpha)', '新建工作区', '新建云工作区'].includes(
                    it.label
                  )
              );
            };
            cleanedFn.__agyCleaned = true;
            pc.sidebarDropdownEntrypoints = cleanedFn;
          }
        }
        const vcs = fm.get('vcsWorkspaceCreation');
        if (vcs && typeof vcs === 'object') {
          vcs.entrypoints = false;
          vcs.worktrees = false;
        }
        const mig = fm.get('projectV5Migration');
        if (mig && typeof mig === 'object') {
          mig.enabled = false;
          mig.regroupCard = null;
        }
        const pmf = fm.get('projectManagementFeature');
        if (pmf) {
          const prov = pmf.projectsStateProvider || pmf._projectsStateProvider;
          const listProv = pmf.projectListStateProvider || pmf._projectListStateProvider;
          const allProjs = prov?.getState?.() || [];
          const tempIds = new Set();
          const keptProjs = allProjs.filter((entry) => {
            const nm = String(entry?.project?.name || '');
            const isTemp = /(?:(?:AppData[\\/]Local[\\/]Temp|(?:^|[\\/])var[\\/]folders[\\/][^\\/]+[\\/][^\\/]+[\\/]T|(?:^|[\\/])tmp)[\\/])(?:agy_|ocr_)/i.test(nm);
            if (isTemp && entry?.project?.id) tempIds.add(entry.project.id);
            return !isTemp;
          });
          if (tempIds.size > 0) {
            for (const tid of tempIds) {
              try {
                if (typeof pmf.deleteProject === 'function') {
                  pmf.deleteProject(tid).catch?.(() => {});
                }
              } catch (e) {}
            }
            try {
              prov?.setState?.(keptProjs);
              const curList = listProv?.getState?.();
              if (curList && Array.isArray(curList.projectIds)) {
                listProv?.setState?.({
                  ...curList,
                  projectIds: curList.projectIds.filter((id) => !tempIds.has(id))
                });
              }
            } catch (e) {}
          }
        }
      }

      if (reduxStore) {
        const st = reduxStore.getState();
        if (st?.newConvoResourceSelector?.isMagicWorkspaceSelected === true) {
          reduxStore.dispatch({
            type: 'newConvoResourceSelector/setIsMagicWorkspaceSelected',
            payload: false
          });
        }
      }
    } catch (e) {}
  }

  function loadLocalFallbackPrefs() {
    try {
      const gRaw = window.localStorage.getItem('agy.v3.globalPrefs');
      if (gRaw) Object.assign(globalPrefs, JSON.parse(gRaw));
    } catch (e) {}
  }

  let prefUpdateChain = Promise.resolve();

  function patchGlobalPrefs(patch) {
    Object.assign(globalPrefs, patch);
    try {
      window.localStorage.setItem('agy.v3.globalPrefs', JSON.stringify(globalPrefs));
    } catch (e) {}
    if (bridge && typeof bridge.updatePreferences === 'function') {
      prefUpdateChain = prefUpdateChain
        .then(() => bridge.updatePreferences({ globalPatch: patch, expectedRevision: localRevision }))
        .then((res) => {
          if (!res) return;
          if (res.conflict && typeof res.revision === 'number') {
            if (res.revision > localRevision) {
              localRevision = res.revision;
              if (res.global) {
                Object.assign(globalPrefs, res.global);
                applyAllStates();
              }
            }
          } else if (typeof res.revision === 'number' && res.revision > localRevision) {
            localRevision = res.revision;
          }
        })
        .catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Workspace Dropdown Clutter Filter & Backend Tag Sanitizer
  //    (Self-built DOM localization engine retired in favor of official i18n)
  // ---------------------------------------------------------------------------
  function stripBackendTags(str) {
    if (!str || typeof str !== 'string') return '';
    return str
      .replace(/^\s*(?:【[^】]{1,28}】|\[[^\]]{1,28}\]|〔[^〕]{1,28}〕)\s*/g, '')
      .replace(/(?:【(?:定性判断|实时推演|本步意图|全局图景|阶段成果|核心判断|架构侦察|阶段施工|打样渲染|打样展示|基线封存|核心施工|任务清单|下一步动作)[^】]*】)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const TEMP_DIAG_FOLDER_RE =
    /(?:(?:AppData[\\/]Local[\\/]Temp|(?:^|[\\/])var[\\/]folders[\\/][^\\/]+[\\/][^\\/]+[\\/]T|(?:^|[\\/])tmp)[\\/])(?:agy_|ocr_)/i;

  function hideWorkspaceDropdownClutter(root) {
    if (!root || disposed || !globalPrefs.enabled) return;
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE && root.id && root.id.startsWith('agy-')) return;
    if (!root.querySelectorAll) return;

    const menuItems = root.querySelectorAll(
      '[data-testid="project-selector-new-workspace"], [role="option"], [role="menuitem"], [cmdk-item], [id^="base-ui-"] button'
    );
    for (const item of menuItems) {
      if (item.getAttribute && item.getAttribute('data-testid') === 'project-selector-trigger') continue;
      if (item.id && item.id.startsWith('agy-')) continue;
      const isNewWorkspaceOption = item.getAttribute && item.getAttribute('data-testid') === 'project-selector-new-workspace';
      const txt = (item.textContent || '').trim();
      const titleEl = item.querySelector ? item.querySelector('[title]') : null;
      const titleAttr = (item.getAttribute && item.getAttribute('title')) || (titleEl && titleEl.getAttribute('title')) || '';
      if (
        isNewWorkspaceOption ||
        txt === 'New Workspace' ||
        txt === 'CitC Workspace' ||
        txt === 'Cog Workspace' ||
        txt === 'ABFS Workspace (Alpha)' ||
        /Work in a (?:CitC|Cog) workspace/i.test(titleAttr) ||
        /Create a new Fig workspace/i.test(titleAttr) ||
        TEMP_DIAG_FOLDER_RE.test(txt) ||
        TEMP_DIAG_FOLDER_RE.test(titleAttr)
      ) {
        item.style.setProperty('display', 'none', 'important');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Exact Native Titlebar Color Algorithm (Zub/Yub from /main.js:4834607)
  // ---------------------------------------------------------------------------
  function rgbCssToHex(cssColor) {
    const nums = String(cssColor || '').match(/[\d.]+/g)?.map(Number);
    if (!nums || nums.length < 3) return '';
    const [r, g, b, a = 1] = nums;
    if (a < 1) return '';
    const scale = String(cssColor).startsWith('color(') ? 255 : 1;
    return (
      '#' +
      [r, g, b]
        .map((c) => Math.max(0, Math.min(255, Math.round(c * scale))).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function resolveNativeCssVarHex(varName) {
    try {
      if (!getComputedStyle(document.documentElement).getPropertyValue(varName).trim()) return '';
      const probe = document.createElement('div');
      probe.style.color = `var(${varName})`;
      probe.style.display = 'none';
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return rgbCssToHex(computed);
    } catch (e) {
      return '';
    }
  }

  function setWindowTitleBarColors(color, symbolColor) {
    if (typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')) {
      return;
    }
    if (bridge && typeof bridge.setTitleBarOverlay === 'function') {
      bridge.setTitleBarOverlay({ color, symbolColor }).catch(() => {});
    } else if (window.electronNative && typeof window.electronNative.setTitleBarOverlay === 'function') {
      try {
        window.electronNative.setTitleBarOverlay({ color, symbolColor });
      } catch (e) {}
    }
  }

  function restoreNativeTitleBarOverlay() {
    const isLight = document.body.classList.contains('theme-light');
    const isDark = !isLight;
    const sidebarHex = resolveNativeCssVarHex('--sidebar');
    const fgHex = resolveNativeCssVarHex('--foreground');
    setWindowTitleBarColors(
      sidebarHex || (isDark ? '#131313' : '#FFFFFF'),
      fgHex || (isDark ? '#FAFAFA' : '#000000')
    );
  }

  // ---------------------------------------------------------------------------
  // 4. Scoped Theme CSS & Background Layer (#7, #8)
  // ---------------------------------------------------------------------------
  function ensureScopedThemeStyle() {
    let styleEl = document.getElementById('agy-enhance-scoped-style');
    if (!globalPrefs.enabled) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'agy-enhance-scoped-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      body:has([data-testid="context-usage-indicator"]) #agy-ctx-ring-pill {
        display: none !important;
      }

      #agy-ctx-ring-pill {
        display: none;
        position: fixed;
        z-index: 40;
        align-items: center;
        justify-content: center;
        gap: 0;
        width: 24px;
        height: 24px;
        padding: 0;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        font-family: "JetBrains Mono", "SF Mono", "Menlo", "PingFang SC", "Microsoft YaHei", monospace, system-ui;
        line-height: 1;
        user-select: none;
        white-space: nowrap;
        cursor: pointer;
        background: rgba(36, 36, 40, 0.90);
        border: 1px solid rgba(255, 255, 255, 0.20);
        color: #e4e4e7;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.20);
        transition: padding 0.14s ease, background-color 0.14s ease;
      }
      #agy-ctx-ring-pill.show-num {
        width: auto;
        gap: 5px;
        padding: 0 8px 0 6px;
      }
      #agy-ctx-ring-pill #agy-ctx-ring-text {
        display: none;
      }
      #agy-ctx-ring-pill.show-num #agy-ctx-ring-text {
        display: inline;
      }
      html[data-agy-color-mode="light"] #agy-ctx-ring-pill,
      body.theme-light #agy-ctx-ring-pill {
        background: #f4f4f5;
        border: 1px solid rgba(0, 0, 0, 0.10);
        color: #52525b;
        box-shadow: none;
      }
      .agy-ctx-ring-svg {
        width: 14px;
        height: 14px;
        transform: rotate(-90deg);
        flex-shrink: 0;
      }

      /* Inline 1M Context Guard Chip & Handoff Button (never position: fixed) */
      #agy-ctx-guard {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 22px;
        padding: 0 6px;
        margin-right: 4px;
        border-radius: 6px;
        font-family: "JetBrains Mono", "SF Mono", "Consolas", "PingFang SC", "Microsoft YaHei", monospace, system-ui;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        user-select: none;
        flex-shrink: 0;
        background: rgba(255, 255, 255, 0.05);
        color: var(--muted-foreground, #a1a1aa);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard,
      body.theme-light #agy-ctx-guard {
        background: #f4f4f5;
        color: #52525b;
        border-color: #e4e4e7;
      }
      #agy-ctx-guard[data-level="amber"] {
        background: rgba(245, 158, 11, 0.16);
        color: #fbbf24;
        border-color: rgba(245, 158, 11, 0.38);
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard[data-level="amber"],
      body.theme-light #agy-ctx-guard[data-level="amber"] {
        background: #fffbeb;
        color: #b45309;
        border-color: #fcd34d;
      }
      #agy-ctx-guard[data-level="red"] {
        background: rgba(239, 68, 68, 0.18);
        color: #f87171;
        border-color: rgba(239, 68, 68, 0.45);
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard[data-level="red"],
      body.theme-light #agy-ctx-guard[data-level="red"] {
        background: #fef2f2;
        color: #b91c1c;
        border-color: #fca5a5;
      }
      #agy-ctx-guard-btn {
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.4;
        padding: 1px 6px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.08);
        color: inherit;
        cursor: pointer;
        white-space: nowrap;
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard-btn,
      body.theme-light #agy-ctx-guard-btn {
        background: #ffffff;
        border-color: #d4d4d8;
        color: #3f3f46;
      }
      #agy-ctx-guard[data-level="amber"] #agy-ctx-guard-btn {
        background: rgba(245, 158, 11, 0.28);
        border-color: rgba(251, 191, 36, 0.55);
        color: #fef3c7;
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard[data-level="amber"] #agy-ctx-guard-btn,
      body.theme-light #agy-ctx-guard[data-level="amber"] #agy-ctx-guard-btn {
        background: #f59e0b;
        border-color: #d97706;
        color: #ffffff;
      }
      #agy-ctx-guard[data-level="red"] #agy-ctx-guard-btn {
        background: rgba(239, 68, 68, 0.34);
        border-color: rgba(248, 113, 113, 0.60);
        color: #fee2e2;
      }
      html[data-agy-color-mode="light"] #agy-ctx-guard[data-level="red"] #agy-ctx-guard-btn,
      body.theme-light #agy-ctx-guard[data-level="red"] #agy-ctx-guard-btn {
        background: #dc2626;
        border-color: #b91c1c;
        color: #ffffff;
      }
      #agy-ctx-guard.compact-btn-only #agy-ctx-guard-text {
        display: none;
      }
      #agy-ctx-guard.compact-num-only #agy-ctx-guard-btn {
        display: none;
      }

      /* In-Conversation Work Project & Folder Switcher Trigger (inline beside titlebar breadcrumb, zero overlap) */
      #agy-project-switcher-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 22px;
        max-width: 148px;
        padding: 0 8px;
        margin-left: 8px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.06);
        color: var(--foreground, #e4e4e7);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
        font-size: 11.5px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        user-select: none;
        -webkit-app-region: no-drag;
        transition: background-color 0.12s ease, border-color 0.12s ease;
      }
      #agy-project-switcher-btn:hover {
        background: rgba(255, 255, 255, 0.12);
        border-color: rgba(255, 255, 255, 0.24);
      }
      #agy-project-switcher-btn[aria-expanded="true"] {
        background: rgba(59, 130, 246, 0.18);
        border-color: rgba(96, 165, 250, 0.45);
        color: #93c5fd;
      }
      html[data-agy-color-mode="light"] #agy-project-switcher-btn,
      body.theme-light #agy-project-switcher-btn {
        background: #f4f4f5;
        border-color: #e4e4e7;
        color: #3f3f46;
      }
      html[data-agy-color-mode="light"] #agy-project-switcher-btn:hover,
      body.theme-light #agy-project-switcher-btn:hover {
        background: #e4e4e7;
        border-color: #d4d4d8;
        color: #18181b;
      }
      html[data-agy-color-mode="light"] #agy-project-switcher-btn[aria-expanded="true"],
      body.theme-light #agy-project-switcher-btn[aria-expanded="true"] {
        background: #eff6ff;
        border-color: #93c5fd;
        color: #1d4ed8;
      }
      #agy-project-switcher-btn .agy-ps-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #agy-project-switcher-btn svg {
        flex-shrink: 0;
        pointer-events: none;
      }

      [data-testid="project-selector-new-workspace"],
      [role="option"]:has(span[title*="\\\\AppData\\\\Local\\\\Temp\\\\agy_"]),
      [role="option"]:has(span[title*="\\\\AppData\\\\Local\\\\Temp\\\\ocr_"]),
      [role="option"]:has(span[title*="AppData/Local/Temp/agy_"]),
      [role="option"]:has(span[title*="AppData/Local/Temp/ocr_"]),
      [role="option"]:has(span[title*="/T/agy_"]),
      [role="option"]:has(span[title*="/T/ocr_"]),
      [role="menuitem"]:has(span[title*="\\\\AppData\\\\Local\\\\Temp\\\\agy_"]),
      [role="menuitem"]:has(span[title*="\\\\AppData\\\\Local\\\\Temp\\\\ocr_"]),
      [role="menuitem"]:has(span[title*="AppData/Local/Temp/agy_"]),
      [role="menuitem"]:has(span[title*="AppData/Local/Temp/ocr_"]),
      [role="option"]:has(span[title*="/tmp/agy_"]),
      [role="option"]:has(span[title*="/tmp/ocr_"]),
      [role="menuitem"]:has(span[title*="/T/agy_"]),
      [role="menuitem"]:has(span[title*="/T/ocr_"]),
      [role="menuitem"]:has(span[title*="/tmp/agy_"]),
      [role="menuitem"]:has(span[title*="/tmp/ocr_"]) {
        display: none !important;
      }
      [data-testid="project-selector-search"] + div {
        max-height: min(35vh, 220px) !important;
        overflow-y: auto !important;
        overscroll-behavior: contain !important;
      }
    `;
  }

  // ---------------------------------------------------------------------------
  // 5. Active Conversation Detection & Real Agent State Tracking
  // ---------------------------------------------------------------------------
  let realAgentState = 'IDLE';
  let lastRunningExecKey = null;

  function getActiveConversationView() {
    if (!document.querySelectorAll) return null;
    const cvs = document.querySelectorAll('[data-testid="conversation-view"]');
    for (const cv of cvs) {
      if (cv.closest && cv.closest('[hidden]')) continue;
      if (cv.offsetWidth > 0 && cv.offsetHeight > 0) return cv;
    }
    return cvs[0] || null;
  }

  function getActiveConversationId() {
    const activeCv = getActiveConversationView();
    if (activeCv && activeCv.getAttribute) {
      const domCid = activeCv.getAttribute('data-cascade-id') || '';
      if (/^[0-9a-f-]{36}$/i.test(domCid)) return domCid;
    }
    const m = window.location.pathname.match(/\/c\/([0-9a-f-]{36})/i);
    if (m) return m[1];
    const sp = new URLSearchParams(window.location.search);
    return sp.get('conversationId') || sp.get('cascadeId') || '';
  }

  // ---------------------------------------------------------------------------
  // 6. Verified Unary Token Adapter + Multi-Page Tail Verification (#10, #11)
  // ---------------------------------------------------------------------------
  let ctxRingPill = null;
  let globalMetadataInFlight = false;
  let activeMetadataAbortCtrl = null;
  const tokenCacheByConvo = new Map();
  let trailingFetchTimer = null;

  function normalizeUsage(s, active) {
    const unknown = {
      kind: 'unknown',
      usedTokens: null,
      percent: null
    };

    if (
      !s?.latestVerified ||
      !s.requestId ||
      s.conversationId !== active.conversationId ||
      s.documentGeneration !== active.documentGeneration ||
      s.lsGeneration !== active.lsGeneration ||
      s.modelId !== active.modelId
    ) {
      return unknown;
    }

    const count = (value) => {
      if (
        !(
          typeof value === 'number' ||
          typeof value === 'bigint' ||
          (typeof value === 'string' && /^\d+$/.test(value))
        )
      ) {
        return null;
      }
      const n = Number(value);
      return Number.isSafeInteger(n) && n >= 0 ? n : null;
    };

    const h = s.metadata;
    let usage = h?.usage;
    const retries = h?.retryInfos ?? [];

    for (let i = retries.length - 1; i >= 0; --i) {
      if (retries[i]?.usage) {
        usage = retries[i].usage;
        break;
      }
    }

    const parts = [
      usage?.inputTokens,
      usage?.cacheReadTokens,
      usage?.outputTokens
    ].map(count);

    if (parts.some((n) => n === null) || parts[0] + parts[1] <= 0) return unknown;

    const usedTokens = parts.reduce((a, b) => a + b, 0);
    if (!Number.isSafeInteger(usedTokens)) return unknown;

    const maxTokens = count(
      h?.chatStartMetadata?.contextWindowMetadata?.maxContextTokens
    );
    const percent = maxTokens > 0 ? (usedTokens / maxTokens) * 100 : null;

    return {
      kind: 'last-request',
      usedTokens,
      maxTokens,
      percent,
      arcFraction: percent === null ? null : Math.min(1, percent / 100),
      measuredAt: s.measuredAt,
      requestId: s.requestId
    };
  }

  function fillProto3UsageZeros(rawUsage) {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    return Object.assign(
      {
        inputTokens: '0',
        cacheReadTokens: '0',
        outputTokens: '0'
      },
      rawUsage
    );
  }

  function prepareChatModelMetadataForNormalize(chatModel) {
    if (!chatModel || typeof chatModel !== 'object') return null;
    const cloned = Object.assign({}, chatModel);
    if (cloned.usage) {
      cloned.usage = fillProto3UsageZeros(cloned.usage);
    }
    if (Array.isArray(cloned.retryInfos)) {
      cloned.retryInfos = cloned.retryInfos.map((r) => {
        if (r && r.usage) {
          return Object.assign({}, r, { usage: fillProto3UsageZeros(r.usage) });
        }
        return r;
      });
    }
    return cloned;
  }

  async function requestMetadataPage(cascadeId, offset, externalSignal) {
    if (bridge && typeof bridge.fetchGeneratorMetadata === 'function') {
      return await bridge.fetchGeneratorMetadata({
        cascadeId,
        generatorMetadataOffset: offset,
        includeMessages: false
      });
    }
    const csrf =
      window.__APP_CONFIG__?.csrfToken ||
      document.cookie.split('; ').find((a) => a.startsWith('csrfToken='))?.split('=')[1] ||
      '';
    if (!csrf) return null;
    const ctrl = new AbortController();
    const onExtAbort = () => ctrl.abort();
    if (externalSignal) {
      if (externalSignal.aborted) return null;
      externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const resp = await window.fetch(
        `${window.location.origin}/exa.language_server_pb.LanguageServerService/GetCascadeTrajectoryGeneratorMetadata`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-codeium-csrf-token': csrf
          },
          body: JSON.stringify({
            cascadeId,
            generatorMetadataOffset: offset,
            includeMessages: false
          }),
          signal: ctrl.signal
        }
      );
      if (!resp.ok) return null;
      const contentLen = Number(resp.headers?.get?.('content-length') || 0);
      if (contentLen > 2 * 1024 * 1024) return null;
      const rawText = await resp.text();
      if (rawText.length > 2 * 1024 * 1024) return null;
      return JSON.parse(rawText);
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExtAbort);
      }
    }
  }

  function scheduleTokenMetadataRefresh(forceImmediate = false) {
    if (disposed || !globalPrefs.enabled || document.hidden) return;
    const cid = getActiveConversationId();
    if (!cid) return;

    let state = tokenCacheByConvo.get(cid);
    if (!state) {
      state = {
        knownLength: 0,
        entriesByIndex: new Map(),
        normalized: { kind: 'unknown', usedTokens: null, percent: null },
        lastFetchTs: 0,
        reachedTail: false,
        stale: false
      };
      tokenCacheByConvo.set(cid, state);
    }

    const now = Date.now();
    const elapsed = now - state.lastFetchTs;
    if (globalMetadataInFlight) {
      if (!trailingFetchTimer) {
        trailingFetchTimer = setTimeout(() => {
          trailingFetchTimer = null;
          scheduleTokenMetadataRefresh(true);
        }, 1200);
      }
      return;
    }
    if (!forceImmediate && elapsed < 3000) {
      if (!trailingFetchTimer) {
        trailingFetchTimer = setTimeout(() => {
          trailingFetchTimer = null;
          scheduleTokenMetadataRefresh(true);
        }, 3000 - elapsed + 50);
      }
      return;
    }

    globalMetadataInFlight = true;
    state.lastFetchTs = now;
    const reqLsGen = currentLsGeneration;
    const reqOrigin = window.location.origin;
    const reqCtrl = new AbortController();
    activeMetadataAbortCtrl = reqCtrl;

    (async () => {
      try {
        let offset = Math.max(0, state.knownLength - 1);
        let pagesFetched = 0;
        const MAX_PAGES_PER_CYCLE = 4;
        let hitError = false;

        while (pagesFetched < MAX_PAGES_PER_CYCLE) {
          if (disposed || !globalPrefs.enabled || reqCtrl.signal.aborted || currentLsGeneration !== reqLsGen) {
            hitError = true;
            break;
          }
          const data = await requestMetadataPage(cid, offset, reqCtrl.signal);
          if (disposed || !globalPrefs.enabled || reqCtrl.signal.aborted || currentLsGeneration !== reqLsGen) {
            hitError = true;
            break;
          }
          if (!data || typeof data !== 'object' || Array.isArray(data) || 'error' in data || 'code' in data) {
            hitError = true;
            break;
          }
          // ProtoJSON omits empty repeated fields: `{}` means generatorMetadata is `[]` (EOF!)
          let batch = null;
          if (data.generatorMetadata === undefined) {
            batch = [];
          } else if (Array.isArray(data.generatorMetadata)) {
            batch = data.generatorMetadata;
          } else {
            hitError = true;
            break;
          }

          pagesFetched++;
          if (batch.length === 0) {
            state.reachedTail = true;
            break;
          }
          for (let i = 0; i < batch.length; i++) {
            state.entriesByIndex.set(offset + i, batch[i]);
          }
          offset += batch.length;
          if (offset > state.knownLength) {
            state.knownLength = offset;
          }
          state.reachedTail = false;
        }

        if (hitError) {
          state.stale = true;
        } else {
          state.stale = false;
        }

        if (!hitError && state.reachedTail && state.knownLength > 0) {
          let latestWithUsage = null;
          for (let idx = state.knownLength - 1; idx >= 0; idx--) {
            const item = state.entriesByIndex.get(idx);
            if (item && item.chatModel && (item.chatModel.usage || item.chatModel.retryInfos?.length)) {
              latestWithUsage = item;
              break;
            }
          }
          const currentActiveCid = getActiveConversationId();
          if (
            latestWithUsage &&
            latestWithUsage.chatModel &&
            currentActiveCid === cid &&
            currentLsGeneration === reqLsGen &&
            window.location.origin === reqOrigin
          ) {
            const preparedMeta = prepareChatModelMetadataForNormalize(latestWithUsage.chatModel);
            const metaModelId = preparedMeta?.usage?.model || preparedMeta?.model || 'unknown';
            const reqModelId = latestWithUsage.chatModel?.model || metaModelId;
            const reqId =
              latestWithUsage.executionId ||
              preparedMeta?.usage?.messageId ||
              preparedMeta?.usage?.responseId ||
              `step-${state.knownLength}`;
            const reqLsGenKey = `${reqOrigin}#gen${reqLsGen}`;
            const curLsGenKey = `${window.location.origin}#gen${currentLsGeneration}`;
            const activeCtx = {
              conversationId: currentActiveCid,
              documentGeneration: instanceId,
              lsGeneration: curLsGenKey,
              modelId: reqModelId
            };
            const sample = {
              latestVerified: state.reachedTail && !state.stale,
              requestId: reqId,
              conversationId: cid,
              documentGeneration: instanceId,
              lsGeneration: reqLsGenKey,
              modelId: metaModelId,
              metadata: preparedMeta,
              measuredAt: new Date().toLocaleTimeString()
            };
            state.normalized = normalizeUsage(sample, activeCtx);
          }
        } else if (!state.reachedTail && !hitError && globalPrefs.enabled && !disposed) {
          if (!trailingFetchTimer) {
            trailingFetchTimer = setTimeout(() => {
              trailingFetchTimer = null;
              scheduleTokenMetadataRefresh(true);
            }, 800);
          }
        }
      } catch (e) {
        state.stale = true;
      } finally {
        if (activeMetadataAbortCtrl === reqCtrl) {
          activeMetadataAbortCtrl = null;
        }
        globalMetadataInFlight = false;
        updateFloatingContextRing();
        updateContextGuardChip();
      }
    })();
  }

  function hasVisibleOverlappingPopup(targetRect) {
    const candidates = document.querySelectorAll(
      '[role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper]'
    );
    for (const el of candidates) {
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) <= 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 4 || r.height <= 4) continue;
      if (el.getAttribute('role') === 'dialog' || r.bottom >= targetRect.top - 12) {
        return true;
      }
    }
    return false;
  }

  function findActiveComposerTurboButton() {
    const allTurbo = document.querySelectorAll('button[data-testid="permissions-selector-trigger"]');
    for (const btn of allTurbo) {
      const r = btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
        return btn;
      }
    }
    return null;
  }

  let ctxRingHovered = false;
  let ctxRingPinned = false;

  function onDocumentMouseDownForRing(e) {
    if (!ctxRingPinned || !ctxRingPill) return;
    if (e && e.target && (e.target === ctxRingPill || (ctxRingPill.contains && ctxRingPill.contains(e.target)))) {
      return;
    }
    ctxRingPinned = false;
    updateFloatingContextRing();
  }

  function extractRealtimeFiberUsage(cid) {
    if (!cid || !document.querySelectorAll) return null;
    try {
      const activeCv = getActiveConversationView();
      if (!activeCv) return null;

      let lastUsage = null;
      let maxTokens = null;

      const av = activeCv.querySelector ? activeCv.querySelector('[data-testid="autoscroll-viewport"]') : null;
      if (av) {
        const ctxHolder = findAncestorFiberProps(av, (p) => Boolean(p.value?.cascadeContext?.state?.agentStateProvider), 20);
        const provider = ctxHolder?.value?.cascadeContext?.state?.agentStateProvider;
        if (provider && typeof provider.getState === 'function') {
          const st = provider.getState();
          const steps = st?.trajectorySlice?.stepsInSlice || [];
          for (let i = steps.length - 1; i >= 0; i--) {
            if (steps[i]?.metadata?.modelUsage) {
              lastUsage = steps[i].metadata.modelUsage;
              break;
            }
          }
          const gm = st?.trajectorySlice?.generatorMetadatasInSlice?.[0];
          if (!lastUsage && gm?.chatModel?.usage) {
            lastUsage = gm.chatModel.usage;
          }
          const gmMax = Number(gm?.chatModel?.chatStartMetadata?.contextWindowMetadata?.maxContextTokens || 0);
          if (gmMax > 0) maxTokens = gmMax;
        }
      }

      if (!lastUsage && activeCv.querySelectorAll) {
        const gbs = activeCv.querySelectorAll('button[data-testid="tool-group-collapsible"], button[data-testid="worked-for-collapsible"]');
        for (let gi = gbs.length - 1; gi >= 0 && !lastUsage; gi--) {
          const fp = findAncestorFiberProps(gbs[gi], (p) => Array.isArray(p.steps) || Array.isArray(p.segment?.steps));
          const steps = fp?.steps || fp?.segment?.steps || [];
          for (let si = steps.length - 1; si >= 0; si--) {
            if (steps[si]?.metadata?.modelUsage) {
              lastUsage = steps[si].metadata.modelUsage;
              break;
            }
          }
        }
      }

      if (!lastUsage) return null;

      const inTok = Number(lastUsage.inputTokens || 0);
      const cacheTok = Number(lastUsage.cacheReadTokens || 0);
      const outTok = Number(lastUsage.outputTokens || 0);
      const usedTokens = inTok + cacheTok + outTok;
      if (!Number.isSafeInteger(usedTokens) || usedTokens <= 0) return null;

      if (!maxTokens) {
        const modelBtns = document.querySelectorAll('[data-testid="model-selector-trigger"]');
        for (const mb of modelBtns) {
          if (mb.offsetWidth > 0) {
            const txt = mb.textContent || '';
            const mK = txt.match(/(\d+)\s*K\b/i);
            const mM = txt.match(/(\d+(?:\.\d+)?)\s*M\b/i);
            if (mK) {
              maxTokens = parseInt(mK[1], 10) * 1000;
              break;
            } else if (mM) {
              maxTokens = Math.round(parseFloat(mM[1]) * 1000000);
              break;
            }
          }
        }
      }
      if (!maxTokens || maxTokens <= 0) maxTokens = 983040;

      const percent = (usedTokens / maxTokens) * 100;
      return {
        kind: 'last-request',
        usedTokens,
        maxTokens,
        percent,
        arcFraction: Math.min(1, percent / 100),
        measuredAt: new Date().toLocaleTimeString(),
        requestId: lastUsage.responseId || lastUsage.messageId || 'fiber-live'
      };
    } catch (e) {
      return null;
    }
  }

  function updateFloatingContextRing() {
    if (disposed || !globalPrefs.enabled) {
      if (ctxRingPill) ctxRingPill.style.display = 'none';
      return;
    }

    const officialInd = document.querySelector
      ? document.querySelector('[data-testid="context-usage-indicator"]')
      : null;
    if (officialInd && officialInd.offsetWidth > 0 && officialInd.offsetHeight > 0) {
      if (ctxRingPill) ctxRingPill.style.display = 'none';
      return;
    }

    const turboBtn = findActiveComposerTurboButton();
    if (!turboBtn) {
      if (ctxRingPill) ctxRingPill.style.display = 'none';
      return;
    }

    if (!ctxRingPill || ctxRingPill.parentElement !== document.body) {
      const existing = document.getElementById('agy-ctx-ring-pill');
      if (existing) existing.remove();
      ctxRingPill = document.createElement('div');
      ctxRingPill.id = 'agy-ctx-ring-pill';
      ctxRingPill.innerHTML = `
        <svg class="agy-ctx-ring-svg" viewBox="0 0 18 18">
          <circle cx="9" cy="9" r="6.8" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="2.3"></circle>
          <circle id="agy-ctx-ring-arc" cx="9" cy="9" r="6.8" fill="none" stroke="#4ade80" stroke-width="2.3"
                  stroke-dasharray="42.72" stroke-dashoffset="42.72" stroke-linecap="round"></circle>
        </svg>
        <span id="agy-ctx-ring-text">--%</span>
      `;
      ctxRingPill.addEventListener('mouseenter', () => {
        ctxRingHovered = true;
        updateFloatingContextRing();
      });
      ctxRingPill.addEventListener('mouseleave', () => {
        ctxRingHovered = false;
        updateFloatingContextRing();
      });
      ctxRingPill.addEventListener('click', (e) => {
        e.stopPropagation();
        ctxRingPinned = !ctxRingPinned;
        updateFloatingContextRing();
      });
      document.body.appendChild(ctxRingPill);
    }

    const tRect = turboBtn.getBoundingClientRect();
    if (hasVisibleOverlappingPopup(tRect)) {
      ctxRingPill.style.display = 'none';
      return;
    }

    // Full sibling collision check across all controls inside the same @container/input-footer
    const footer = turboBtn.closest('[class*="@container/input-footer"]') || turboBtn.parentElement?.parentElement;
    let maxLeftControlRight = footer ? footer.getBoundingClientRect().left : 0;
    if (footer) {
      const leftGroup = footer.firstElementChild;
      if (leftGroup && leftGroup !== turboBtn.parentElement) {
        const leftButtons = leftGroup.querySelectorAll('button, [role="button"]');
        for (const lb of leftButtons) {
          const lr = lb.getBoundingClientRect();
          if (lr.width > 0 && lr.height > 0) {
            if (Math.abs(lr.top - tRect.top) > 14) {
              ctxRingPill.style.display = 'none';
              return;
            }
            maxLeftControlRight = Math.max(maxLeftControlRight, lr.right);
          }
        }
      }
      if (turboBtn.parentElement) {
        for (const sib of turboBtn.parentElement.children) {
          if (sib === turboBtn || sib.id === 'agy-ctx-ring-pill' || sib.id === 'agy-ctx-guard') continue;
          const sr = sib.getBoundingClientRect();
          if (sr.width > 0 && sr.right <= tRect.left + 2) {
            maxLeftControlRight = Math.max(maxLeftControlRight, sr.right);
          }
        }
      }
    }

    let anchorLeft = tRect.left;
    if (ctxGuardEl && ctxGuardEl.parentElement === turboBtn.parentElement && ctxGuardEl.style.display !== 'none') {
      const gr = ctxGuardEl.getBoundingClientRect();
      if (gr.width > 0 && gr.left < anchorLeft) {
        anchorLeft = gr.left;
      }
    }

    const availableGap = anchorLeft - maxLeftControlRight;
    if (availableGap < 30) {
      ctxRingPill.style.display = 'none';
      return;
    }

    const cid = getActiveConversationId();
    const state = cid ? tokenCacheByConvo.get(cid) : null;
    let norm = state?.normalized || { kind: 'unknown', usedTokens: null, percent: null };
    const liveNorm = extractRealtimeFiberUsage(cid);
    if (liveNorm && liveNorm.usedTokens !== null) {
      norm = liveNorm;
    }

    const showNum = Boolean(ctxRingHovered || ctxRingPinned);
    ctxRingPill.classList.toggle('show-num', showNum);
    ctxRingPill.title = '';

    const arc = ctxRingPill.querySelector('#agy-ctx-ring-arc');
    const txt = ctxRingPill.querySelector('#agy-ctx-ring-text');
    const circumference = 42.72;
    const compactMode = availableGap < 112;

    if (norm.kind === 'last-request' && norm.usedTokens !== null) {
      const pctNum = norm.percent !== null ? Math.round(norm.percent) : null;
      const arcFrac = norm.arcFraction !== null ? norm.arcFraction : 0;
      const offset = (circumference * (1 - arcFrac)).toFixed(2);
      const strokeColor =
        pctNum !== null && pctNum >= 80 ? '#ef4444' : pctNum !== null && pctNum >= 55 ? '#f59e0b' : '#10b981';

      if (arc) {
        arc.setAttribute('stroke-dashoffset', String(offset));
        arc.setAttribute('stroke', strokeColor);
      }
      const usedK = norm.usedTokens / 1000;
      const kFormatted = usedK >= 100 ? `${Math.round(usedK)}k` : `${usedK.toFixed(1)}k`;
      const pctStr = pctNum !== null ? `${pctNum}%` : '--%';
      if (txt) {
        txt.textContent = compactMode ? pctStr : `${pctStr} · ${kFormatted}`;
      }
    } else {
      if (arc) {
        arc.setAttribute('stroke-dashoffset', String(circumference));
        arc.setAttribute('stroke', '#94a3b8');
      }
      if (txt) {
        txt.textContent = '--%';
      }
    }

    ctxRingPill.style.display = 'inline-flex';
    const actualPillWidth = ctxRingPill.getBoundingClientRect().width || (showNum ? (compactMode ? 52 : 92) : 24);
    if (actualPillWidth + 6 > availableGap) {
      ctxRingPill.style.display = 'none';
      return;
    }
    ctxRingPill.style.left = `${Math.round(anchorLeft - actualPillWidth - 6)}px`;
    ctxRingPill.style.top = `${Math.round(tRect.top + (tRect.height - 24) / 2)}px`;
  }

  // ---------------------------------------------------------------------------
  // 6b. Inline Context Guard Chip (#agy-ctx-guard) & One-Click Handoff Filler
  // ---------------------------------------------------------------------------
  const CTX_GUARD_HANDOFF_PROMPT =
    '请现在收尾并存档换窗：\n' +
    '1. 提交已完成的改动，按路径白名单，不推送；\n' +
    '2. 整理一份简明交接摘要（做到哪、下一步、未决事项），若项目配有工作线存档工具则一并原子存档；\n' +
    '3. 把新窗口可直接粘贴的接续唤醒提示词单独贴给我。存档完成前不开新活。';

  // Layout mode: 'hud-top' (方案三·默认，收在输入框顶部任务条右上角) | 'footer-always' (方案一) | 'footer-threshold' (方案二)
  let ctxGuardLayout = 'hud-top';
  let ctxGuardEl = null;
  let ctxGuardTextEl = null;
  let ctxGuardBtnEl = null;
  let ctxGuardResetTimer = null;
  let composerComposing = false;

  function onCompositionStart() {
    composerComposing = true;
  }
  function onCompositionEnd() {
    composerComposing = false;
  }

  function formatKCompact(tokens) {
    if (!Number.isFinite(tokens) || tokens <= 0) return '--';
    const k = tokens / 1000;
    return k >= 100 ? `${Math.round(k)}K` : `${k.toFixed(1).replace(/\.0$/, '')}K`;
  }

  function deriveCompactionCount(cid, tokenState) {
    // 1. Authoritative compactionInfo.compactedAtStepIndices from buffered AgentStateUpdate
    try {
      const records = cid && (globalThis.__asu?.conversations?.get?.(cid) || globalThis.__asu?.[cid]);
      if (Array.isArray(records)) {
        let best = null;
        for (let i = records.length - 1; i >= 0; i--) {
          const u = records[i]?.update || records[i];
          const idxs = u?.compactionInfo?.compactedAtStepIndices;
          if (Array.isArray(idxs)) {
            best = idxs.length;
            break;
          }
        }
        if (typeof best === 'number') return best;
      }
    } catch (_) {}

    // 2. Steep-drop count across tokenCacheByConvo pagination history using effective retry usage & responseId dedup (prev > 200K && next < prev * 0.5)
    try {
      if (tokenState && tokenState.entriesByIndex instanceof Map && tokenState.entriesByIndex.size >= 2) {
        const keys = Array.from(tokenState.entriesByIndex.keys()).sort((a, b) => a - b);
        const seenRespIds = new Set();
        let prevTok = null;
        let drops = 0;
        for (const k of keys) {
          const item = tokenState.entriesByIndex.get(k);
          if (!item?.chatModel) continue;
          const prepared =
            typeof prepareChatModelMetadataForNormalize === 'function'
              ? prepareChatModelMetadataForNormalize(item.chatModel)
              : item.chatModel;
          let u = prepared?.usage || item.chatModel.usage;
          const retries = prepared?.retryInfos ?? item.chatModel.retryInfos ?? [];
          for (let i = retries.length - 1; i >= 0; --i) {
            if (retries[i]?.usage) {
              u = retries[i].usage;
              break;
            }
          }
          if (!u) continue;
          const respId = String(u.responseId || u.messageId || '');
          if (respId) {
            if (seenRespIds.has(respId)) continue;
            seenRespIds.add(respId);
          }
          const total = Number(u.inputTokens || 0) + Number(u.cacheReadTokens || 0) + Number(u.outputTokens || 0);
          if (!Number.isFinite(total) || total <= 0) continue;
          if (prevTok !== null && prevTok > 200000 && total < prevTok * 0.5) {
            drops += 1;
          }
          prevTok = total;
        }
        return drops;
      }
    } catch (_) {}
    return null;
  }

  function deriveSessionDurationLabel(cid) {
    try {
      const records = cid && (globalThis.__asu?.conversations?.get?.(cid) || globalThis.__asu?.[cid]);
      if (!Array.isArray(records) || records.length === 0) return '';
      let earliestMs = null;
      for (const rec of records) {
        const u = rec?.update || rec;
        const steps = u?.mainTrajectoryUpdate?.stepsUpdate?.steps;
        if (Array.isArray(steps)) {
          for (const s of steps) {
            const rawTs = s?.metadata?.createdAt || s?.createdAt;
            if (!rawTs) continue;
            let ms = null;
            if (typeof rawTs === 'string') {
              const parsed = Date.parse(rawTs);
              if (Number.isFinite(parsed)) ms = parsed;
            } else if (typeof rawTs === 'object' && typeof rawTs.seconds === 'number') {
              ms = rawTs.seconds * 1000;
            }
            if (ms !== null && (earliestMs === null || ms < earliestMs)) {
              earliestMs = ms;
            }
          }
        }
      }
      if (earliestMs === null) return '';
      const mins = Math.max(0, Math.floor((Date.now() - earliestMs) / 60000));
      if (mins < 60) return `${mins}m`;
      return `${Math.floor(mins / 60)}h`;
    } catch (_) {
      return '';
    }
  }

  function computeGuardState(cid) {
    const tokenState = cid ? tokenCacheByConvo.get(cid) : null;
    let norm = tokenState?.normalized || { kind: 'unknown', usedTokens: null, maxTokens: null };
    const liveNorm = extractRealtimeFiberUsage(cid);
    if (liveNorm && liveNorm.usedTokens !== null) {
      norm = liveNorm;
    }
    const used = Number(norm?.usedTokens || 0);
    const max = Number(norm?.maxTokens || 983040) || 983040;
    if (!Number.isFinite(used) || used <= 0) {
      return null;
    }

    const amberLine = max >= 900000 ? 500000 : Math.round(max * 0.51);
    const redLine = max >= 900000 ? 650000 : Math.round(max * 0.66);
    const level = used >= redLine ? 'red' : used >= amberLine ? 'amber' : 'normal';
    const ckptCount = deriveCompactionCount(cid, tokenState);
    const dur = deriveSessionDurationLabel(cid);

    const parts = [`${formatKCompact(used)} / ${formatKCompact(max)}`];
    if (typeof ckptCount === 'number') parts.push(`压${ckptCount}`);
    if (dur) parts.push(dur);

    return {
      used,
      max,
      level,
      ckptCount,
      dur,
      label: parts.join(' · ')
    };
  }

  function findActiveComposerEditor() {
    const turboBtn = findActiveComposerTurboButton();
    const box =
      (turboBtn && turboBtn.closest && turboBtn.closest('[data-testid="agent-input-box"]')) ||
      document.querySelector('[data-testid="agent-input-box"]') ||
      document.getElementById('antigravity.agentSidePanelInputBox')?.parentElement ||
      null;
    const scope = box || document;
    const candidates = scope.querySelectorAll
      ? scope.querySelectorAll('textarea, input[type="text"], [contenteditable="true"], [contenteditable=""], [role="textbox"]')
      : [];
    for (const el of candidates) {
      if (el.id && el.id.startsWith('agy-')) continue;
      if (el.disabled || el.readOnly) continue;
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  function readComposerDraft(editor) {
    if (!editor) return '';
    const tag = (editor.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      return String(editor.value || '').trim();
    }
    return String(editor.textContent || '').trim();
  }

  function flashGuardBtnCopied(label = '已复制，粘贴发送') {
    if (!ctxGuardBtnEl) return;
    ctxGuardBtnEl.textContent = label;
    if (ctxGuardResetTimer) clearTimeout(ctxGuardResetTimer);
    ctxGuardResetTimer = setTimeout(() => {
      ctxGuardResetTimer = null;
      if (ctxGuardBtnEl) ctxGuardBtnEl.textContent = '存档换窗';
    }, 3000);
  }

  function fallbackCopyHandoffPrompt() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        const p = navigator.clipboard.writeText(CTX_GUARD_HANDOFF_PROMPT);
        if (p && typeof p.then === 'function') {
          p.then(
            () => flashGuardBtnCopied('已复制，粘贴发送'),
            () => flashGuardBtnCopied('复制失败，请手动输入')
          );
          return 'clipboard-pending';
        }
        flashGuardBtnCopied('已复制，粘贴发送');
        return 'clipboard';
      }
    } catch (_) {}
    flashGuardBtnCopied('复制失败，请手动输入');
    return 'clipboard-failed';
  }

  function normalizePromptForCompare(text) {
    // Strip all whitespace so rich-text contenteditable blocks (e.g. Lexical <p>/<div> where textContent drops \n)
    // still match exact character-for-character content while any truncated/dropped character fails strictly.
    return String(text || '').replace(/\s+/g, '');
  }

  function isCompleteHandoffDraft(text) {
    const actual = normalizePromptForCompare(text);
    const expected = normalizePromptForCompare(CTX_GUARD_HANDOFF_PROMPT);
    return Boolean(actual) && actual === expected;
  }

  function fillComposerWithHandoffPrompt() {
    // Guard 1: Never interfere while IME composition is active
    if (composerComposing) {
      return 'composing';
    }
    const editor = findActiveComposerEditor();
    if (!editor) {
      return fallbackCopyHandoffPrompt();
    }
    // Guard 2: Never overwrite non-empty existing user draft -> fall back to clipboard
    if (readComposerDraft(editor).length > 0) {
      return fallbackCopyHandoffPrompt();
    }

    const tag = (editor.tagName || '').toUpperCase();
    try {
      if (tag === 'TEXTAREA' || tag === 'INPUT') {
        const proto = tag === 'TEXTAREA' ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
        const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) {
          setter.call(editor, CTX_GUARD_HANDOFF_PROMPT);
        } else {
          editor.value = CTX_GUARD_HANDOFF_PROMPT;
        }
        if (typeof editor.focus === 'function') editor.focus();
        if (typeof editor.setSelectionRange === 'function') {
          editor.setSelectionRange(CTX_GUARD_HANDOFF_PROMPT.length, CTX_GUARD_HANDOFF_PROMPT.length);
        }
        const ev = typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true };
        editor.dispatchEvent(ev);
      } else {
        if (typeof editor.focus === 'function') editor.focus();
        let inserted = false;
        if (typeof document.execCommand === 'function') {
          try {
            inserted = Boolean(document.execCommand('insertText', false, CTX_GUARD_HANDOFF_PROMPT));
          } catch (_) {
            inserted = false;
          }
        }
        if (!inserted && readComposerDraft(editor).length === 0) {
          try {
            const dt = typeof DataTransfer === 'function' ? new DataTransfer() : null;
            if (dt) dt.setData('text/plain', CTX_GUARD_HANDOFF_PROMPT);
            const pasteEvt =
              typeof ClipboardEvent === 'function'
                ? new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
                : { type: 'paste', bubbles: true, clipboardData: { getData: () => CTX_GUARD_HANDOFF_PROMPT } };
            editor.dispatchEvent(pasteEvt);
          } catch (_) {}
        }
      }
    } catch (_) {}

    // Guard 3: Read back full prompt after filling; partial or rejected fill falls back to clipboard (NEVER auto-send!)
    if (isCompleteHandoffDraft(readComposerDraft(editor))) {
      flashGuardBtnCopied('已填入，按回车发送');
      return 'filled';
    }
    return fallbackCopyHandoffPrompt();
  }

  function isElementVisiblyDisplayed(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: el.offsetWidth || 0, height: el.offsetHeight || 0 };
    if (r.width <= 0 || r.height <= 0) return false;
    let cur = el;
    const seen = new Set();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur.hidden) return false;
      if (cur.getAttribute && cur.getAttribute('aria-hidden') === 'true') return false;
      if (typeof getComputedStyle === 'function') {
        try {
          const st = getComputedStyle(cur);
          if (
            st.display === 'none' ||
            st.visibility === 'hidden' ||
            st.visibility === 'collapse' ||
            parseFloat(st.opacity) <= 0.05
          ) {
            return false;
          }
        } catch (_) {}
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function ensureGuardChipMounted() {
    if (disposed || !globalPrefs.enabled) return null;

    if (!ctxGuardEl) {
      const existing = document.getElementById('agy-ctx-guard');
      if (existing) existing.remove();
      ctxGuardEl = document.createElement('span');
      ctxGuardEl.id = 'agy-ctx-guard';
      ctxGuardEl.setAttribute('data-level', 'normal');

      ctxGuardTextEl = document.createElement('span');
      ctxGuardTextEl.id = 'agy-ctx-guard-text';

      ctxGuardBtnEl = document.createElement('button');
      ctxGuardBtnEl.id = 'agy-ctx-guard-btn';
      ctxGuardBtnEl.type = 'button';
      ctxGuardBtnEl.textContent = '存档换窗';
      ctxGuardBtnEl.title = '仅填入交接提示词到输入框，绝不自动发送';
      ctxGuardBtnEl.addEventListener('click', (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        fillComposerWithHandoffPrompt();
      });

      ctxGuardEl.appendChild(ctxGuardTextEl);
      ctxGuardEl.appendChild(ctxGuardBtnEl);
    }

    // Mount inline before visible official context-usage-indicator (skipping hidden ancestors),
    // falling back to before visible permissions-selector-trigger
    const turboBtn = findActiveComposerTurboButton();
    const footerScope =
      (turboBtn && turboBtn.closest && turboBtn.closest('[class*="@container/input-footer"]')) ||
      (turboBtn && turboBtn.parentElement) ||
      document;
    let anchor = null;
    const indNodes = footerScope.querySelectorAll
      ? footerScope.querySelectorAll('[data-testid="context-usage-indicator"]')
      : [];
    for (const cand of indNodes) {
      if (cand.parentElement && isElementVisiblyDisplayed(cand)) {
        anchor = cand;
        break;
      }
    }
    if (!anchor && turboBtn && turboBtn.parentElement && isElementVisiblyDisplayed(turboBtn)) {
      anchor = turboBtn;
    }
    if (!anchor || !anchor.parentElement) {
      return null;
    }

    const parent = anchor.parentElement;
    if (ctxGuardEl.parentElement !== parent || ctxGuardEl.nextElementSibling !== anchor) {
      parent.insertBefore(ctxGuardEl, anchor);
    }
    return ctxGuardEl;
  }

  function syncHudContextGuard(gs) {
    const hudChip = missionHudRefs.ctxGuard;
    const hudText = missionHudRefs.ctxGuardText;
    const hudBtn = missionHudRefs.ctxGuardBtn;
    if (!hudChip) return;

    if (ctxGuardLayout !== 'hud-top' || disposed || !globalPrefs.enabled || !gs) {
      hudChip.style.display = 'none';
      return;
    }

    ctxGuardEl = hudChip;
    ctxGuardTextEl = hudText || null;
    ctxGuardBtnEl = hudBtn || null;

    hudChip.style.display = 'inline-flex';
    if (hudChip.getAttribute('data-level') !== gs.level) {
      hudChip.setAttribute('data-level', gs.level);
    }
    if (hudText && hudText.textContent !== gs.label) {
      hudText.textContent = gs.label;
    }
    if (hudBtn) {
      hudBtn.style.display = 'inline-block';
    }
  }

  function updateContextGuardChip() {
    if (ctxGuardLayout === 'hud-top') {
      const staleFooterChip = document.getElementById('agy-ctx-guard');
      if (staleFooterChip) staleFooterChip.remove();
      if (disposed || !globalPrefs.enabled || globalPrefs.bossMode) {
        syncHudContextGuard(null);
        return;
      }
      const cid = getActiveConversationId();
      const gs = computeGuardState(cid);
      if (!gs) {
        syncHudContextGuard(null);
        return;
      }
      if (!missionHudHost || !missionHudRefs.ctxGuard || missionHudHost.style.display === 'none') {
        updateMissionHud();
      }
      syncHudContextGuard(gs);
      return;
    }

    syncHudContextGuard(null);
    if (disposed || !globalPrefs.enabled) {
      if (ctxGuardEl) ctxGuardEl.style.display = 'none';
      return;
    }
    const cid = getActiveConversationId();
    const gs = computeGuardState(cid);
    if (!gs) {
      if (ctxGuardEl) ctxGuardEl.style.display = 'none';
      return;
    }
    const chip = ensureGuardChipMounted();
    if (!chip) return;

    chip.style.display = 'inline-flex';
    if (chip.getAttribute('data-level') !== gs.level) {
      chip.setAttribute('data-level', gs.level);
    }
    if (ctxGuardTextEl && ctxGuardTextEl.textContent !== gs.label) {
      ctxGuardTextEl.textContent = gs.label;
    }
    if (ctxGuardBtnEl) {
      const showBtn = ctxGuardLayout === 'footer-always' || gs.level !== 'normal';
      ctxGuardBtnEl.style.display = showBtn ? 'inline-block' : 'none';
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Authoritative Agent State Observation via stepsUpdate.steps (#28, Round 4 III.5)
  // ---------------------------------------------------------------------------
  const STEP_STATUS_DONE = 3;
  const STEP_STATUS_CANCELED = 6;
  const STEP_STATUS_ERROR = 7;
  const STEP_STATUS_INTERRUPTED = 12;

  function mergeBufferedConversationState(cid) {
    const records = globalThis.__asu?.conversations?.get?.(cid) || globalThis.__asu?.[cid];
    if (!Array.isArray(records) || records.length === 0) return null;

    const stepsByIndex = new Map();
    const bgByIndex = new Map();
    const pendingByIndex = new Map();
    let maxTotalLength = 0;
    let bgTotalLength = null;
    let pendingTotalLength = null;
    let latestStatus = null;
    let latestFullyIdle = null;
    let latestTrajectoryId = '';
    let hasTerminalError = false;

    for (const rec of records) {
      const u = rec?.update || rec;
      if (!u) continue;
      if (u.trajectoryId) latestTrajectoryId = u.trajectoryId;
      if (u.status !== undefined) latestStatus = u.status;
      if (u.fullyIdle !== undefined) latestFullyIdle = u.fullyIdle;
      if (u.lastStepError || u.error || u.mainTrajectoryUpdate?.lastStepError) {
        hasTerminalError = true;
      }
      const su = u.mainTrajectoryUpdate?.stepsUpdate;
      if (su) {
        if (typeof su.totalLength === 'number' && su.totalLength > maxTotalLength) {
          maxTotalLength = su.totalLength;
        }
        const steps = Array.isArray(su.steps) ? su.steps : [];
        const indices = Array.isArray(su.indices) ? su.indices : [];
        for (let i = 0; i < steps.length; i++) {
          const idx = typeof indices[i] === 'number' ? indices[i] : (steps[i]?.metadata?.stepIndex ?? i);
          stepsByIndex.set(idx, steps[i]);
          if (idx + 1 > maxTotalLength) maxTotalLength = idx + 1;
        }
      }
      const bu = u.backgroundTasksUpdate;
      if (bu) {
        if (Array.isArray(bu.backgroundTasks)) {
          const indices = Array.isArray(bu.indices) ? bu.indices : [];
          for (let i = 0; i < bu.backgroundTasks.length; i++) {
            const idx = typeof indices[i] === 'number' ? indices[i] : i;
            if (bu.backgroundTasks[i] == null) bgByIndex.delete(idx);
            else bgByIndex.set(idx, bu.backgroundTasks[i]);
          }
        }
        if (typeof bu.totalLength === 'number') {
          bgTotalLength = bu.totalLength;
        }
      }
      const pu = u.pendingAgentMessagesUpdate;
      if (pu) {
        if (Array.isArray(pu.pendingAgentMessages)) {
          const indices = Array.isArray(pu.indices) ? pu.indices : [];
          for (let i = 0; i < pu.pendingAgentMessages.length; i++) {
            const idx = typeof indices[i] === 'number' ? indices[i] : i;
            if (pu.pendingAgentMessages[i] == null) pendingByIndex.delete(idx);
            else pendingByIndex.set(idx, pu.pendingAgentMessages[i]);
          }
        }
        if (typeof pu.totalLength === 'number') {
          pendingTotalLength = pu.totalLength;
        }
      }
    }

    if (typeof bgTotalLength === 'number') {
      for (const idx of [...bgByIndex.keys()]) {
        if (idx >= bgTotalLength) bgByIndex.delete(idx);
      }
    }
    if (typeof pendingTotalLength === 'number') {
      for (const idx of [...pendingByIndex.keys()]) {
        if (idx >= pendingTotalLength) pendingByIndex.delete(idx);
      }
    }

    const tailIndex = maxTotalLength > 0 ? maxTotalLength - 1 : -1;
    const tailStep = tailIndex >= 0 ? (stepsByIndex.get(tailIndex) || null) : null;
    return {
      trajectoryId: latestTrajectoryId,
      status: latestStatus,
      fullyIdle: latestFullyIdle,
      hasTerminalError,
      tailIndex,
      tailStep,
      backgroundTasks: bgByIndex.size > 0 || bgTotalLength !== null ? [...bgByIndex.values()] : null,
      pendingAgentMessages: pendingByIndex.size > 0 || pendingTotalLength !== null ? [...pendingByIndex.values()] : null,
      pendingTotalLength
    };
  }

  function pollLiveAgentState() {
    if (disposed || !globalPrefs.enabled) return;
    const cid = getActiveConversationId();

    let nextState = 'IDLE';
    try {
      const mainPane =
        document.querySelector('[data-pane-focused="true"]') ||
        document.querySelector('main') ||
        document.getElementById('root') ||
        document.body;
      const buttons = mainPane.querySelectorAll('button');
      for (const b of buttons) {
        if (b.offsetWidth === 0 || b.offsetHeight === 0) continue;
        const t = (b.textContent || '').trim();
        if (
          t === 'Approve' ||
          t === '批准执行' ||
          t === 'Proceed' ||
          t === '批准继续'
        ) {
          nextState = 'WAITING';
          break;
        }
      }

      if (nextState !== 'WAITING' && cid) {
        const merged = mergeBufferedConversationState(cid);
        if (merged) {
          const tailStep = merged.tailStep;
          const tailStatus = tailStep?.status ?? tailStep?.step?.status ?? null;
          const execKey = `${cid}:${merged.trajectoryId}`;

          if (merged.fullyIdle === false || merged.status === 2) {
            nextState = 'RUNNING';
            lastRunningExecKey = execKey;
          } else if (
            merged.hasTerminalError ||
            tailStatus === STEP_STATUS_ERROR ||
            tailStatus === 'CORTEX_STEP_STATUS_ERROR' ||
            tailStep?.type === 'CORTEX_STEP_TYPE_ERROR_MESSAGE' ||
            tailStep?.errorMessage
          ) {
            nextState = 'ERROR';
          } else if (
            tailStatus === STEP_STATUS_CANCELED ||
            tailStatus === STEP_STATUS_INTERRUPTED ||
            tailStatus === 'CORTEX_STEP_STATUS_CANCELED' ||
            tailStatus === 'CORTEX_STEP_STATUS_INTERRUPTED'
          ) {
            nextState = 'IDLE';
          } else if (
            merged.fullyIdle === true &&
            lastRunningExecKey === execKey &&
            tailStep !== null &&
            (tailStatus === STEP_STATUS_DONE || tailStatus === 'CORTEX_STEP_STATUS_DONE')
          ) {
            nextState = 'DONE';
          }
        }
      }
    } catch (e) {}

    if (nextState !== realAgentState) {
      const prev = realAgentState;
      realAgentState = nextState;
      if (prev === 'RUNNING' && nextState !== 'RUNNING') {
        scheduleTokenMetadataRefresh(true);
      }
    }

    if (globalPrefs.enabled && !globalPrefs.bossMode) {
      enhanceConversationStreamDOM();
      pollMissionHud(false);
    } else {
      hideMissionHud();
    }
  }

  // ---------------------------------------------------------------------------
  // 7.5 Stream Qualitative UX & Live Mission HUD Engine (AGY-01)
  // ---------------------------------------------------------------------------
  let missionHudHost = null;
  let missionHudShadow = null;
  let missionHudRefs = {};
  let missionHudCollapsed = true;
  let inlineSeqCounter = 0;
  const domElementUidMap = new WeakMap();
  const reactFiberCache = new WeakMap();
  let lastMissionPollTs = 0;

  function pollMissionHud(force = false) {
    const now = Date.now();
    if (!force && now - lastMissionPollTs < 250) return;
    lastMissionPollTs = now;
    updateMissionHud();
  }

  function getStableDomUid(el) {
    let id = domElementUidMap.get(el);
    if (!id) {
      id = 's' + (++inlineSeqCounter);
      domElementUidMap.set(el, id);
    }
    return id;
  }

  function getReactFiber(el) {
    if (!el || typeof el !== 'object') return null;
    if (reactFiberCache.has(el)) {
      return reactFiberCache.get(el);
    }
    let found = null;
    try {
      const keys = Object.keys(el);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
          found = el[k];
          break;
        }
      }
    } catch (e) {}
    reactFiberCache.set(el, found);
    return found;
  }

  function findAncestorFiberProps(el, predicate, maxDepth = 18) {
    let cur = getReactFiber(el);
    let depth = 0;
    while (cur && depth < maxDepth) {
      const props = cur.memoizedProps;
      if (props && typeof props === 'object') {
        try {
          if (predicate(props, cur)) return props;
        } catch (e) {}
      }
      cur = cur.return;
      depth++;
    }
    return null;
  }

  function cleanNaturalSentence(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = stripBackendTags(raw);
    s = s
      .replace(/^[-*+•>\d.)\s]+/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s*(?:本步意图|核心判断|下一步动作|下一步|阶段成果|结论|判断|目标|全局图景|总目标)[：:]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return s;
  }

  function basenameFromUriOrPath(uriOrPath) {
    if (!uriOrPath || typeof uriOrPath !== 'string') return '';
    let decoded = uriOrPath;
    try {
      decoded = decodeURIComponent(uriOrPath);
    } catch (e) {}
    const cleaned = decoded.replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = cleaned.split('/');
    return parts[parts.length - 1] || '';
  }

  function describeStepQualitatively(stepWrapper) {
    if (!stepWrapper || typeof stepWrapper !== 'object') return '';
    const meta = stepWrapper.metadata || {};
    const stepCase = stepWrapper.step?.case || '';
    const val = stepWrapper.step?.value || {};
    const args = (stepCase === 'generic' && val.args && typeof val.args === 'object') ? val.args : {};
    const toolName = meta.toolCall?.name || stepCase || '';

    let summary =
      args.toolSummary ||
      args.toolAction ||
      meta.toolSummary ||
      meta.toolAction ||
      '';
    if (!summary && meta.toolCall?.argumentsJson) {
      try {
        const parsed = JSON.parse(meta.toolCall.argumentsJson);
        summary = parsed.toolSummary || parsed.toolAction || '';
      } catch (e) {}
    }
    const cleanSummary = cleanNaturalSentence(summary);
    if (cleanSummary) {
      return cleanSummary;
    }

    if (toolName === 'read_file' || stepCase === 'viewFile') {
      const bname = basenameFromUriOrPath(args.Path || args.AbsolutePath || val.absolutePathUri || '');
      return bname ? `核阅 ${bname} 内容与实现逻辑` : '核阅工程文件内容';
    }
    if (toolName === 'edit_file' || stepCase === 'codeAction') {
      const uri =
        args.Path ||
        args.TargetFile ||
        val.fileUri ||
        val.targetFileUri ||
        val.actionSpec?.spec?.value?.fileUri ||
        val.actionSpec?.spec?.value?.path ||
        '';
      const bname = basenameFromUriOrPath(uri);
      return bname ? `修改并更新 ${bname} 实现逻辑` : '更新工程代码实现';
    }
    if (toolName === 'write_file' || stepCase === 'writeToFile') {
      const bname = basenameFromUriOrPath(args.Path || args.TargetFile || val.fileUri || '');
      return bname ? `写入并生成 ${bname}` : '创建并写入工程文件';
    }
    if (toolName === 'run_command' || stepCase === 'runCommand') {
      const cmd = String(args.CommandLine || val.commandLine || val.command || '').trim();
      const scriptMatch = cmd.match(/([a-zA-Z0-9_.-]+\.(?:py|mjs|js|ts|ps1|bat|sh))/i);
      const sName = scriptMatch ? scriptMatch[1] : '';
      if (/verify|test|check/i.test(cmd)) return sName ? `运行 ${sName} 校验测试` : '运行自动化验证脚本核查结果';
      if (/build|asar|upgrade|patch/i.test(cmd)) return sName ? `运行 ${sName} 构建与打包` : '运行构建与补丁打包脚本';
      if (/msedge|screenshot/i.test(cmd)) return '生成页面渲染预览截图';
      if (sName) return `执行 ${sName} 脚本任务`;
      return '在工作区执行终端核验命令';
    }
    if (toolName === 'invoke_subagent' || stepCase === 'invokeSubagent') {
      const role = args.Role || (Array.isArray(val.subagents) && val.subagents[0]?.role) || '';
      if (role) {
        return `派生子智能体（${cleanNaturalSentence(role)}）并行处理专项任务`;
      }
      return '派生子智能体并行执行专项任务';
    }
    if (toolName === 'ask_question' || stepCase === 'askQuestion') {
      return '向您请示设计方案与关键取舍';
    }
    if (toolName === 'grep_search' || toolName === 'find_by_name' || stepCase === 'grepSearch' || stepCase === 'find' || stepCase === 'codeSearch') {
      const q = args.Query || args.Pattern || val.query || val.pattern || '';
      return q ? `在工程中检索 ${q} 相关定义与引用` : '在工程中检索相关代码与文件';
    }
    if (toolName === 'list_dir' || stepCase === 'listDirectory') {
      const bname = basenameFromUriOrPath(args.DirectoryPath || val.directoryPathUri || '');
      return bname ? `盘点 ${bname} 目录结构` : '盘点工作区目录结构';
    }
    return '';
  }

  function enhanceConversationStreamDOM() {
    if (!document.querySelectorAll) return;

    // Sanitize any leaked <subagent_message> raw dumps and their trailing raw JSON debug blocks in conversation prose
    const proseContainers = document.querySelectorAll('[data-testid="planner-response-text"], [data-testid="conversation-view"] .prose');
    for (const pc of proseContainers) {
      const txt = pc.textContent || '';
      if (txt.includes('has finished running and returned the following message') || txt.includes('subagent_message>')) {
        const pTags = pc.querySelectorAll('p, pre, code');
        for (const child of pTags) {
          const cTxt = child.textContent || '';
          if (cTxt.includes('has finished running and returned the following message') || cTxt.includes('subagent_message>')) {
            const cleaned = cTxt.replace(/\s*(?:Ahmad\s*)?Subagent\s+[0-9a-f-]{36}\s+has finished running[\s\S]*$/i, '').trim();
            if (cleaned && cleaned.length >= 4) {
              child.textContent = cleaned;
            } else {
              child.style.setProperty('display', 'none', 'important');
            }
          } else if (
            cTxt.includes('"composerChain"') ||
            cTxt.includes('"local_tx_id"') ||
            cTxt.includes('"tx_summary"') ||
            cTxt.includes('Sender: 21eddb10-')
          ) {
            child.style.setProperty('display', 'none', 'important');
          }
        }
        const remTxt = (pc.innerText || '').trim();
        if (!remTxt || /^(?:Ahmad\s*)?Subagent\s+[0-9a-f-]{36}/i.test(remTxt)) {
          pc.style.setProperty('display', 'none', 'important');
        }
      }
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function detectHostLightMode() {
    try {
      if (document.body) {
        if (document.body.classList.contains('theme-light') || document.body.classList.contains('light')) return true;
        if (document.body.classList.contains('theme-dark') || document.body.classList.contains('dark')) return false;
      }
      if (document.documentElement) {
        if (document.documentElement.classList.contains('light')) return true;
        if (document.documentElement.classList.contains('dark')) return false;
      }
      const bgHex = resolveNativeCssVarHex('--background') || resolveNativeCssVarHex('--card');
      if (bgHex && /^#[0-9a-f]{6}$/i.test(bgHex)) {
        const r = parseInt(bgHex.slice(1, 3), 16);
        const g = parseInt(bgHex.slice(3, 5), 16);
        const b = parseInt(bgHex.slice(5, 7), 16);
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        return luma > 160;
      }
    } catch (e) {}
    return true;
  }

  function isDiagnosticNoiseStep(st, desc) {
    if (!desc) return true;
    if (
      /^(清理临时|探测|核查DOM|查看.*字段|使用BigInt|读取构建产物|打印|盘点.*目录|在工程中检索|核阅.*内容|在工作区执行终端核验命令|核阅工程文件内容|更新工程代码实现|创建并写入工程文件)/.test(
        desc
      )
    ) {
      return true;
    }
    const sCase = st?.step?.case || '';
    const sVal = st?.step?.value || {};
    const args = (sCase === 'generic' && sVal.args && typeof sVal.args === 'object') ? sVal.args : {};
    const pathStr = String(args.Path || args.TargetFile || args.CommandLine || '');
    if (/probe_fiber_live|probe_ctx_live|hot_inject_live/i.test(pathStr)) {
      return true;
    }
    return false;
  }

  const LLM_SUMMARY_STORAGE_KEY = 'agy.v3.llmMissionCache.v1';
  const llmSummaryCacheByConvo = new Map();
  let llmSummaryInFlight = false;
  let activeLlmSummaryAbortCtrl = null;

  // Reactive Wakeup Watchdog state per conversation (prevents hung background tasks / subagents from leaving main conversation stuck in IDLE)
  const wakeupWatchdogByConvo = new Map();
  const MAX_WAKEUPS_PER_IDLE_EPISODE = 3;

  function abortInFlightWakeupRpc(rec) {
    if (!rec) return;
    rec.epoch = (rec.epoch || 0) + 1;
    if (rec.abortCtrl) {
      try {
        rec.abortCtrl.abort();
      } catch (e) {}
      rec.abortCtrl = null;
    }
    rec.rpcInFlight = false;
    rec.inFlightReason = '';
  }

  function triggerNativeSystemWakeupRpc(cid, reason, rec, reqEpoch, onSuccessCommit) {
    if (disposed || !globalPrefs.enabled || !cid || !rec || rec.rpcInFlight) return false;
    if (typeof window.fetch !== 'function') return false;

    const csrf =
      window.__APP_CONFIG__?.csrfToken ||
      (document.cookie ? document.cookie.split('; ').find((a) => a.startsWith('csrfToken='))?.split('=')[1] : '') ||
      '';
    if (!csrf) return false;

    rec.rpcInFlight = true;
    rec.inFlightReason = reason;
    const ctrl = new AbortController();
    rec.abortCtrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 8000);

    (async () => {
      try {
        const resp = await window.fetch(
          `${window.location.origin}/exa.language_server_pb.LanguageServerService/SendAgentMessage`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': csrf
            },
            body: JSON.stringify({
              recipient: cid,
              senderId: 'system',
              content: `[System Wakeup Watchdog: ${reason}] Background task or subagent status has updated while the main conversation was idle. Please check current status and continue.`
            }),
            signal: ctrl.signal
          }
        );
        if (ctrl.signal.aborted || disposed || rec.epoch !== reqEpoch) {
          return;
        }
        if (resp && resp.ok) {
          const doneTs = Date.now();
          rec.lastFailedAttemptTs = 0;
          if (typeof onSuccessCommit === 'function') {
            onSuccessCommit(doneTs);
          }
          syncMissionHudWatchdogPill();
        } else {
          rec.lastFailedAttemptTs = Date.now();
        }
      } catch (e) {
        if (!ctrl.signal.aborted && rec.epoch === reqEpoch) {
          rec.lastFailedAttemptTs = Date.now();
        }
      } finally {
        clearTimeout(timer);
        if (rec.abortCtrl === ctrl) {
          rec.abortCtrl = null;
        }
        if (rec.epoch === reqEpoch) {
          rec.rpcInFlight = false;
          rec.inFlightReason = '';
        }
      }
    })();
    return true;
  }

  function ensureWatchdogConvoRecord(cid, totalStepsCount = 0, stepProgressSig = '', mainExecutorRunning = false) {
    let rec = wakeupWatchdogByConvo.get(cid);
    if (!rec) {
      const now = Date.now();
      rec = {
        epoch: 1,
         initialized: false,
        lastStepsCount: totalStepsCount,
        lastStepProgressSig: stepProgressSig,
        lastStepChangeTs: now,
        lastBgStartTs: now,
        activeBgIds: new Set(),
        finishedBgIds: [],
        taskToStepMap: new Map(),
        bgByIndex: new Map(),
        pendingByIndex: new Map(),
        lastNonDaemonBgCount: 0,
        hadActiveBgWhileMainIdle: false,
        bgFinishedEdgeTs: 0,
        pendingMsgFirstSeenTs: 0,
        lastWakeupSentTs: 0,
        lastWakeupStepsCount: -1,
        lastFailedAttemptTs: 0,
        wakeupCount: 0,
        rpcInFlight: false,
        inFlightReason: '',
        abortCtrl: null
      };
      wakeupWatchdogByConvo.set(cid, rec);
    }
    return rec;
  }

  function evaluateReactiveWakeupWatchdog(
    cid,
    totalStepsCount,
    stepProgressSig,
    nextBgIdsInput,
    pendingMsgCount,
    mainExecutorRunning,
    turnCompletedQuietly = false
  ) {
    if (!cid || disposed || !globalPrefs.enabled) return;
    const now = Date.now();
    const nextBgIds =
      nextBgIdsInput instanceof Set
        ? nextBgIdsInput
        : new Set(Array.isArray(nextBgIdsInput) ? nextBgIdsInput : []);
    const nonDaemonBgCount = nextBgIds.size;

    const rec = ensureWatchdogConvoRecord(cid, totalStepsCount, stepProgressSig, mainExecutorRunning);
    if (!rec.initialized) {
      rec.initialized = true;
      rec.lastStepsCount = totalStepsCount;
      rec.lastStepProgressSig = stepProgressSig;
      rec.lastStepChangeTs = now;
      rec.lastBgStartTs = now;
      rec.activeBgIds = new Set(nextBgIds);
      rec.finishedBgIds = [];
      rec.lastNonDaemonBgCount = !mainExecutorRunning ? nonDaemonBgCount : 0;
      rec.hadActiveBgWhileMainIdle = !mainExecutorRunning && nonDaemonBgCount > 0;
      rec.bgFinishedEdgeTs = 0;
      rec.pendingMsgFirstSeenTs = !mainExecutorRunning && pendingMsgCount > 0 ? now : 0;
      return;
    }

    const stepsCountChanged = totalStepsCount !== rec.lastStepsCount;
    const prevBgIds = rec.activeBgIds instanceof Set ? rec.activeBgIds : new Set();
    const finished = [];
    const started = [];
    if (!mainExecutorRunning || stepsCountChanged) {
      for (const id of prevBgIds) {
        if (!nextBgIds.has(id)) {
          if (id === 'children:active' && nextBgIds.size > 0) continue;
          finished.push(id);
        }
      }
      for (const id of nextBgIds) {
        if (!prevBgIds.has(id)) started.push(id);
      }
      rec.activeBgIds = new Set(nextBgIds);
    }

    const prevBgCount = typeof rec.lastNonDaemonBgCount === 'number' ? rec.lastNonDaemonBgCount : 0;
    const waitingOnBgWhileMainIdle = !mainExecutorRunning && nonDaemonBgCount > 0;
    const bgDecreasedWhileMainIdle =
      !mainExecutorRunning &&
      !(stepsCountChanged && nonDaemonBgCount === 0) &&
      (finished.length > 0 ||
        (prevBgCount > 0 && nonDaemonBgCount < prevBgCount) ||
        (rec.hadActiveBgWhileMainIdle && nonDaemonBgCount === 0));

    // Only reset wakeupCount when all non-daemon background tasks have cleared or substantive multi-step work occurred
    if (
      (nonDaemonBgCount === 0 && pendingMsgCount === 0 && (stepsCountChanged || mainExecutorRunning)) ||
      (rec.lastWakeupStepsCount >= 0 && totalStepsCount >= rec.lastWakeupStepsCount + 4)
    ) {
      rec.wakeupCount = 0;
      rec.lastWakeupStepsCount = -1;
    }

    const sigChanged = stepProgressSig !== rec.lastStepProgressSig;
    if (stepsCountChanged || sigChanged || mainExecutorRunning) {
      if (stepsCountChanged || mainExecutorRunning) {
        abortInFlightWakeupRpc(rec);
      }
      rec.lastStepsCount = totalStepsCount;
      rec.lastStepProgressSig = stepProgressSig;
      if (stepsCountChanged || mainExecutorRunning) {
        rec.lastStepChangeTs = now;
      }
      if (mainExecutorRunning || (stepsCountChanged && nonDaemonBgCount === 0)) {
        rec.hadActiveBgWhileMainIdle = false;
        rec.bgFinishedEdgeTs = 0;
        rec.pendingMsgFirstSeenTs = 0;
      }
    }

    if (!mainExecutorRunning && started.length > 0) {
      rec.lastBgStartTs = now;
      if (rec.rpcInFlight && rec.inFlightReason === 'background_work_65s_check') {
        abortInFlightWakeupRpc(rec);
      }
    }
    if (bgDecreasedWhileMainIdle) {
      rec.bgFinishedEdgeTs = now;
      if (finished.length > 0) {
        rec.finishedBgIds = finished;
      }
      if (nonDaemonBgCount === 0) {
        rec.hadActiveBgWhileMainIdle = false;
      }
    }
    if (waitingOnBgWhileMainIdle) {
      rec.hadActiveBgWhileMainIdle = true;
    } else if (mainExecutorRunning) {
      rec.hadActiveBgWhileMainIdle = false;
      rec.bgFinishedEdgeTs = 0;
    }
    if (!mainExecutorRunning || stepsCountChanged) {
      rec.lastNonDaemonBgCount = nonDaemonBgCount;
    }

    if (!mainExecutorRunning && pendingMsgCount > 0) {
      if (!rec.pendingMsgFirstSeenTs) rec.pendingMsgFirstSeenTs = now;
    } else {
      rec.pendingMsgFirstSeenTs = 0;
    }

    // Never send wakeup if the main executor loop is actively running, waiting for user approval, or an RPC is already in flight
    if (mainExecutorRunning || realAgentState === 'WAITING' || rec.rpcInFlight) {
      return;
    }

    // Cap wakeups per idle episode so a permanently orphaned background task never spams the conversation
    if (rec.wakeupCount >= MAX_WAKEUPS_PER_IDLE_EPISODE) {
      return;
    }

    // Enforce a minimum 45s cooldown after a successful wakeup, and 10s retry backoff after a failed HTTP/network attempt
    if (rec.lastWakeupSentTs && now - rec.lastWakeupSentTs < 45000) {
      return;
    }
    if (rec.lastFailedAttemptTs && now - rec.lastFailedAttemptTs < 10000) {
      return;
    }

    const mainIdleDurationMs = now - rec.lastStepChangeTs;
    const bgIdleDurationMs = now - Math.max(rec.lastStepChangeTs, rec.lastBgStartTs || 0);
    const reqEpoch = rec.epoch;

    // Condition 1: Undelivered pending messages sitting in AgentState while main executor has been idle > 5s
    if (pendingMsgCount > 0 && rec.pendingMsgFirstSeenTs && now - rec.pendingMsgFirstSeenTs > 5000 && mainIdleDurationMs > 5000) {
      triggerNativeSystemWakeupRpc(cid, 'undelivered_pending_message', rec, reqEpoch, (doneTs) => {
        if (rec.epoch !== reqEpoch) return;
        rec.lastWakeupSentTs = doneTs;
        rec.lastWakeupStepsCount = totalStepsCount;
        rec.pendingMsgFirstSeenTs = doneTs;
        rec.wakeupCount += 1;
      });
      return;
    }

    // Condition 2: Non-daemon background task or subagent finished while main executor was idle (including 2 -> 1 or ID swap), and main executor stayed idle > 6s
    if (rec.bgFinishedEdgeTs && now - rec.bgFinishedEdgeTs > 6000 && mainIdleDurationMs > 6000) {
      const sentEdge = rec.bgFinishedEdgeTs;
      triggerNativeSystemWakeupRpc(cid, 'background_work_completed', rec, reqEpoch, (doneTs) => {
        if (rec.epoch !== reqEpoch) return;
        rec.lastWakeupSentTs = doneTs;
        rec.lastWakeupStepsCount = totalStepsCount;
        if (rec.bgFinishedEdgeTs === sentEdge) {
          rec.bgFinishedEdgeTs = 0;
        }
        rec.hadActiveBgWhileMainIdle = rec.activeBgIds.size > 0;
        rec.wakeupCount += 1;
      });
      return;
    }

    // Condition 3: Non-daemon background task or subagent still hanging while main executor has been sitting idle for > 65s without advancing steps
    if (waitingOnBgWhileMainIdle && !turnCompletedQuietly && bgIdleDurationMs > 65000) {
      triggerNativeSystemWakeupRpc(cid, 'background_work_65s_check', rec, reqEpoch, (doneTs) => {
        if (rec.epoch !== reqEpoch) return;
        rec.lastWakeupSentTs = doneTs;
        rec.lastWakeupStepsCount = totalStepsCount;
        rec.lastStepChangeTs = doneTs;
        rec.lastBgStartTs = doneTs;
        rec.wakeupCount += 1;
      });
    }
  }

  function loadPersistedLlmSummaryCache() {
    try {
      const raw = window.localStorage.getItem(LLM_SUMMARY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.title === 'string' && Array.isArray(v.tasks)) {
            llmSummaryCacheByConvo.set(k, v);
          }
        }
      }
    } catch (e) {}
  }

  function savePersistedLlmSummaryCache() {
    try {
      const obj = {};
      const entries = Array.from(llmSummaryCacheByConvo.entries()).slice(-24);
      for (const [k, v] of entries) {
        obj[k] = {
          sig: v.sig,
          title: v.title,
          tasks: v.tasks,
          updatedAt: v.updatedAt
        };
      }
      window.localStorage.setItem(LLM_SUMMARY_STORAGE_KEY, JSON.stringify(obj));
    } catch (e) {}
  }

  function buildTraceTextForLlm(allSteps) {
    const traceLines = [];
    const startIdx = Math.max(0, allSteps.length - 26);
    for (let i = startIdx; i < allSteps.length; i++) {
      const s = allSteps[i];
      if (!s) continue;
      const sc = s.step?.case || '';
      const sv = s.step?.value || {};
      const st = s.status;
      if (sc === 'userInput') {
        let uTxt = '';
        try {
          uTxt = JSON.stringify(sv, (k, v) => (typeof v === 'bigint' ? v.toString() : v));
        } catch (e) {}
        if (uTxt) traceLines.push(`[用户请求 step=${i}] ${uTxt.slice(0, 180)}`);
      } else if (sc === 'plannerResponse') {
        if (sv.thinking) traceLines.push(`[思考 step=${i}] ${String(sv.thinking).slice(0, 160)}`);
        if (sv.response) traceLines.push(`[模型回复 step=${i}] ${String(sv.response).slice(0, 180)}`);
      } else if (sc === 'generic') {
        const tname = s.metadata?.toolCall?.name || '';
        const args = sv.args || {};
        const target = args.toolSummary || args.Path || args.TargetFile || args.Role || args.CommandLine || '';
        if (/probe_fiber_live|probe_ctx_live|hot_inject_live|list_ls_rpcs/i.test(String(target))) continue;
        traceLines.push(`[步骤 step=${i} status=${st} tool=${tname}] ${String(target).slice(0, 140)}`);
      }
    }
    return traceLines;
  }

  function triggerLlmMissionSummarization(cid, sig, allSteps, isRunningNow) {
    if (disposed || !globalPrefs.enabled || !cid || llmSummaryInFlight) return;
    if (typeof window.fetch !== 'function') return;

    const csrf =
      window.__APP_CONFIG__?.csrfToken ||
      (document.cookie ? document.cookie.split('; ').find((a) => a.startsWith('csrfToken='))?.split('=')[1] : '') ||
      '';
    if (!csrf) return;

    const traceLines = buildTraceTextForLlm(allSteps);
    if (traceLines.length === 0) return;

    const existing = llmSummaryCacheByConvo.get(cid);
    const now = Date.now();
    if (existing && existing.lastAttemptTs && now - existing.lastAttemptTs < 3500) {
      return;
    }
    if (existing) {
      existing.lastAttemptTs = now;
    }

    llmSummaryInFlight = true;
    const ctrl = new AbortController();
    activeLlmSummaryAbortCtrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 12000);

    const prompt = [
      '你是一个研发与学术工作台的实时态势总结器。请阅读以下当前会话最近的任务执行轨迹，从整体目的、设计与施工进展出发，用简练纯正的中文总结理解当前这一轮任务到底在干什么（严禁照抄会话标题，严禁出现英文单词或半中半英，严禁带【】或[]括号标签）。',
      isRunningNow
        ? '注意：当前任务仍在推进中，请将最后一个正在进行的阶段 status 标为 "active"，已完成的前序阶段标为 "done"。'
        : '注意：当前各阶段已执行就绪，请将已完成阶段 status 标为 "done"。',
      '请仅输出严格合法的 JSON 对象（不要 markdown 代码块标记），格式如下：',
      '{"title":"用12-24个纯中文汉字概括当前这一轮任务在干什么","tasks":[{"status":"done或active","title":"宏观阶段名称（纯中文，10-26字，共3到4项）","outcome":"定性结果或进展（纯中文，4-12字）"}]}',
      '当前会话轨迹：',
      traceLines.join('\n')
    ].join('\n');

    (async () => {
      try {
        const resp = await window.fetch(
          `${window.location.origin}/exa.language_server_pb.LanguageServerService/GetModelResponse`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': csrf
            },
            body: JSON.stringify({
              prompt,
              model: 'MODEL_PLACEHOLDER_M18'
            }),
            signal: ctrl.signal
          }
        );
        if (!resp.ok) return;
        const data = await resp.json();
        let rawResp = String(data?.response || '').trim();
        rawResp = rawResp.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
        const mJson = rawResp.match(/\{[\s\S]*\}/);
        if (!mJson) return;
        const parsed = JSON.parse(mJson[0]);
        if (parsed && typeof parsed.title === 'string' && Array.isArray(parsed.tasks) && parsed.tasks.length > 0) {
          const cleanTitle = cleanNaturalSentence(parsed.title).replace(/[【】\[\]]/g, '');
          const cleanTasks = parsed.tasks
            .slice(0, 4)
            .map((t) => ({
              status: t.status === 'active' ? 'active' : t.status === 'todo' ? 'todo' : 'done',
              title: cleanNaturalSentence(t.title || '').replace(/[【】\[\]]/g, ''),
              outcome: cleanNaturalSentence(t.outcome || '').replace(/[【】\[\]]/g, '')
            }))
            .filter((t) => t.title.length >= 4);

          if (cleanTitle && cleanTasks.length > 0) {
            llmSummaryCacheByConvo.set(cid, {
              sig,
              title: cleanTitle,
              tasks: cleanTasks,
              updatedAt: Date.now(),
              lastAttemptTs: Date.now()
            });
            savePersistedLlmSummaryCache();
            if (!disposed && globalPrefs.enabled) {
              updateMissionHud();
            }
          }
        }
      } catch (e) {
      } finally {
        clearTimeout(timer);
        if (activeLlmSummaryAbortCtrl === ctrl) {
          activeLlmSummaryAbortCtrl = null;
        }
        llmSummaryInFlight = false;
      }
    })();
  }

  function summarizeFallbackFromSteps(allSteps, isRunningNow) {
    if (!Array.isArray(allSteps) || allSteps.length === 0) {
      return { missionTitle: '', phases: [] };
    }

    const editedFiles = [];
    const substantiveSteps = [];
    let latestModelHeading = '';

    for (let i = 0; i < allSteps.length; i++) {
      const st = allSteps[i];
      if (!st) continue;
      const sCase = st.step?.case || '';
      const sVal = st.step?.value || {};

      if (sCase === 'plannerResponse') {
        const resp = String(sVal.response || '');
        const firstLine = cleanNaturalSentence(resp.split(/[\r\n。；;！!]+/)[0] || '').replace(/（[^）]*）/g, '');
        if (firstLine && /[\u4e00-\u9fa5]{6,}/.test(firstLine)) {
          let condensed = firstLine
            .replace(/^(?:主人[，,：:\s]*)?(?:我已经?|我已为您|已经?|目前已|现已|本次已)?(?:按照?您的要求|按刚才对齐的[^，,]*[，,]?)?\s*/, '')
            .replace(/^将(.+?)全部(.+?)(?:到了|至)(.+?)中$/, '$2$1至$3')
            .replace(/^将(.+?)(?:落实|更新|写入)(?:到了|至)(.+?)中$/, '落实$1至$2')
            .trim();
          if (condensed.length > 38) {
            condensed = condensed.split(/[，,]/)[0].trim();
          }
          if (condensed.length >= 8 && condensed.length <= 42) {
            latestModelHeading = condensed;
          }
        }
        continue;
      }

      const args = (sCase === 'generic' && sVal.args && typeof sVal.args === 'object') ? sVal.args : {};
      const toolName = st.metadata?.toolCall?.name || sCase || '';

      if (toolName === 'edit_file' || toolName === 'write_file' || sCase === 'codeAction') {
        const bname = basenameFromUriOrPath(args.Path || args.TargetFile || valUri(sVal) || '');
        if (bname && !/^probe_|^tmp_|hot_inject_live|list_ls_rpcs/i.test(bname) && !editedFiles.includes(bname)) {
          editedFiles.push(bname);
        }
      }

      const d = describeStepQualitatively(st);
      if (d && !isDiagnosticNoiseStep(st, d) && !/[a-zA-Z]{4,}\s+[a-zA-Z]{4,}/.test(d)) {
        substantiveSteps.push({ st, desc: d, editedFile: basenameFromUriOrPath(args.Path || args.TargetFile || '') });
      }
    }

    let buckets = [];
    if (substantiveSteps.length > 0) {
      const targetCount = Math.min(4, substantiveSteps.length);
      const chunkSz = Math.max(1, Math.ceil(substantiveSteps.length / targetCount));
      for (let i = 0; i < substantiveSteps.length; i += chunkSz) {
        buckets.push(substantiveSteps.slice(i, i + chunkSz));
      }
      buckets = buckets.slice(-4);
    }

    const phases = [];
    const seenTitles = new Set();
    for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
      const grp = buckets[bIdx];
      const isLast = bIdx === buckets.length - 1;
      let grpRunning = false;
      let chosenTitle = grp[grp.length - 1].desc;
      const grpFiles = [];

      for (const item of grp) {
        const sStatus = item.st.status;
        if (
          sStatus === 1 ||
          sStatus === 2 ||
          sStatus === 9 ||
          sStatus === 'CORTEX_STEP_STATUS_RUNNING' ||
          sStatus === 'CORTEX_STEP_STATUS_GENERATING' ||
          sStatus === 'CORTEX_STEP_STATUS_WAITING'
        ) {
          grpRunning = true;
        }
        if (item.editedFile && !/^probe_|^tmp_|list_ls_rpcs/i.test(item.editedFile) && !grpFiles.includes(item.editedFile)) {
          grpFiles.push(item.editedFile);
        }
        if (!/^修改并更新|^写入并生成/.test(item.desc)) {
          chosenTitle = item.desc;
        }
      }

      if (seenTitles.has(chosenTitle) && grpFiles.length > 0) {
        chosenTitle = `更新 ${grpFiles.slice(0, 2).join('、')} 核心实现`;
      }
      seenTitles.add(chosenTitle);

      const active = grpRunning || (isLast && isRunningNow);
      phases.push({
        status: active ? 'active' : 'done',
        title: chosenTitle,
        outcome: active ? '正在推进' : (grpFiles.length > 0 ? `已更新 ${grpFiles.slice(0, 2).join('、')}` : '已完成')
      });
    }

    const missionTitle = latestModelHeading || (phases.length > 0 ? phases[phases.length - 1].title : '');
    return { missionTitle, phases };
  }

  function valUri(sVal) {
    if (!sVal || typeof sVal !== 'object') return '';
    return sVal.fileUri || sVal.targetFileUri || sVal.absolutePathUri || '';
  }

  function collectLiveSessionMissionState() {
    const cid = getActiveConversationId();
    let globalGoal = '';
    const explicitTasks = [];
    const activeRuntimes = [];

    if (!document.querySelectorAll) {
      return { hasData: false, globalGoal, tasks: [], activeRuntimes: [], isRunning: false };
    }

    if (llmSummaryCacheByConvo.size === 0) {
      loadPersistedLlmSummaryCache();
    }

    const activeCv = getActiveConversationView() || document;

    // 1. Check explicit mission plan registered on globalThis.__AGY_MISSION_PLAN__
    const customPlan = globalThis.__AGY_MISSION_PLAN__ && (globalThis.__AGY_MISSION_PLAN__[cid] || globalThis.__AGY_MISSION_PLAN__.default);
    if (customPlan) {
      if (customPlan.title) globalGoal = cleanNaturalSentence(customPlan.title);
      if (Array.isArray(customPlan.tasks) && customPlan.tasks.length > 0) {
        for (const ct of customPlan.tasks) {
          explicitTasks.push({
            status: ct.status || 'todo',
            title: cleanNaturalSentence(ct.title || ''),
            outcome: cleanNaturalSentence(ct.outcome || '')
          });
        }
      }
    }

    // 2. Collect full stepsInSlice from activeCv's agentStateProvider (plus visible groups fallback)
    const allSteps = [];
    const seenStepObjs = new Set();
    const seenRuntimeKeys = new Set();
    let totalStepsCount = 0;
    let providerDaemonCount = 0;
    let providerPendingMsgCount = 0;
    let providerExecStatus = null;
    let providerFullyIdle = null;
    let providerHasActiveChildren = false;
    const rawProviderTasks = [];
    const convoRec = cid ? ensureWatchdogConvoRecord(cid) : null;
    const mergedSnap = cid ? mergeBufferedConversationState(cid) : null;

    const av = activeCv.querySelector ? activeCv.querySelector('[data-testid="autoscroll-viewport"]') : null;
    if (av) {
      const ctxHolder = findAncestorFiberProps(av, (p) => Boolean(p.value?.cascadeContext?.state?.agentStateProvider), 20);
      const provider = ctxHolder?.value?.cascadeContext?.state?.agentStateProvider;
      if (provider && typeof provider.getState === 'function') {
        const st = provider.getState();
        totalStepsCount = Number(st?.trajectorySlice?.totalStepsLength || 0);
        if (st?.executorLoopStatus !== undefined) providerExecStatus = st.executorLoopStatus;
        if (st?.fullyIdle !== undefined) providerFullyIdle = st.fullyIdle;
        if (st?.hasActiveChildren === true) providerHasActiveChildren = true;

        // Prefer authoritative st.backgroundTasks array; only fall back to sparse st.backgroundTasksUpdate when full array is absent
        if (Array.isArray(st?.backgroundTasks)) {
          if (convoRec) {
            convoRec.bgByIndex.clear();
            for (let i = 0; i < st.backgroundTasks.length; i++) {
              if (st.backgroundTasks[i] != null) convoRec.bgByIndex.set(i, st.backgroundTasks[i]);
            }
          }
          for (const t of st.backgroundTasks) {
            if (t != null) rawProviderTasks.push(t);
          }
        } else if (st?.backgroundTasksUpdate && convoRec) {
          const upd = st.backgroundTasksUpdate;
          if (Array.isArray(upd.backgroundTasks)) {
            const indices = Array.isArray(upd.indices) ? upd.indices : [];
            for (let i = 0; i < upd.backgroundTasks.length; i++) {
              const idx = typeof indices[i] === 'number' ? indices[i] : i;
              if (upd.backgroundTasks[i] == null) convoRec.bgByIndex.delete(idx);
              else convoRec.bgByIndex.set(idx, upd.backgroundTasks[i]);
            }
          }
          if (typeof upd.totalLength === 'number') {
            for (const idx of [...convoRec.bgByIndex.keys()]) {
              if (idx >= upd.totalLength) convoRec.bgByIndex.delete(idx);
            }
          }
          for (const t of convoRec.bgByIndex.values()) {
            if (t != null) rawProviderTasks.push(t);
          }
        } else if (Array.isArray(mergedSnap?.backgroundTasks)) {
          for (const t of mergedSnap.backgroundTasks) {
            if (t != null) rawProviderTasks.push(t);
          }
        }

        if (Array.isArray(st?.activeSubagents)) {
          for (const sub of st.activeSubagents) {
            if (sub != null) rawProviderTasks.push(sub);
          }
        }

        // Pending agent messages: support full arrays and sparse pendingAgentMessagesUpdate
        const fullPending = Array.isArray(st?.pendingAgentMessages)
          ? st.pendingAgentMessages
          : Array.isArray(st?.pendingMessages)
            ? st.pendingMessages
            : null;
        if (fullPending) {
          providerPendingMsgCount = fullPending.length;
          if (convoRec) {
            convoRec.pendingByIndex.clear();
            for (let i = 0; i < fullPending.length; i++) {
              if (fullPending[i] != null) convoRec.pendingByIndex.set(i, fullPending[i]);
            }
          }
        } else if (st?.pendingAgentMessagesUpdate && convoRec) {
          const pu = st.pendingAgentMessagesUpdate;
          if (Array.isArray(pu.pendingAgentMessages)) {
            const indices = Array.isArray(pu.indices) ? pu.indices : [];
            for (let i = 0; i < pu.pendingAgentMessages.length; i++) {
              const idx = typeof indices[i] === 'number' ? indices[i] : i;
              if (pu.pendingAgentMessages[i] == null) convoRec.pendingByIndex.delete(idx);
              else convoRec.pendingByIndex.set(idx, pu.pendingAgentMessages[i]);
            }
          }
          if (typeof pu.totalLength === 'number') {
            for (const idx of [...convoRec.pendingByIndex.keys()]) {
              if (idx >= pu.totalLength) convoRec.pendingByIndex.delete(idx);
            }
          }
          providerPendingMsgCount = Math.max(
            convoRec.pendingByIndex.size,
            typeof pu.totalLength === 'number' ? pu.totalLength : 0
          );
        } else if (mergedSnap?.pendingAgentMessages) {
          providerPendingMsgCount = Math.max(
            mergedSnap.pendingAgentMessages.length,
            typeof mergedSnap.pendingTotalLength === 'number' ? mergedSnap.pendingTotalLength : 0
          );
        }

        const sliceSteps = st?.trajectorySlice?.stepsInSlice || [];
        for (const s of sliceSteps) {
          if (s && !seenStepObjs.has(s)) {
            seenStepObjs.add(s);
            allSteps.push(s);
          }
        }
      }
    }

    const allGroupBtns = activeCv.querySelectorAll
      ? Array.from(activeCv.querySelectorAll('button[data-testid="tool-group-collapsible"], button[data-testid="worked-for-collapsible"]'))
      : [];
    for (const gb of allGroupBtns) {
      const fiberProps = findAncestorFiberProps(
        gb,
        (p) => Array.isArray(p.steps) || Array.isArray(p.segment?.steps)
      );
      const steps = fiberProps?.steps || fiberProps?.segment?.steps || [];
      for (const s of steps) {
        if (s && !seenStepObjs.has(s)) {
          seenStepObjs.add(s);
          allSteps.push(s);
        }
      }
    }

    for (let i = 0; i < allSteps.length; i++) {
      const st = allSteps[i];
      const sCase = st.step?.case || '';
      const sVal = st.step?.value || {};
      const args = (sCase === 'generic' && sVal.args && typeof sVal.args === 'object') ? sVal.args : {};
      const toolName = st.metadata?.toolCall?.name || sCase || '';
      const sStatus = st.status;
      const isRunning =
        sStatus === 1 ||
        sStatus === 2 ||
        sStatus === 9 ||
        sStatus === 'CORTEX_STEP_STATUS_RUNNING' ||
        sStatus === 'CORTEX_STEP_STATUS_GENERATING' ||
        sStatus === 'CORTEX_STEP_STATUS_WAITING';

      if (sCase === 'plannerResponse' || !isRunning) continue;

      const stepIdx = st.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? i;
      const desc = describeStepQualitatively(st);
      if (toolName === 'run_command' || toolName.endsWith(':run_command') || sCase === 'runCommand') {
        const key = `cmd:${stepIdx}`;
        const isDaemonStep = Boolean(
          args.IsDaemon === true ||
            args.isDaemon === true ||
            sVal.IsDaemon === true ||
            sVal.isDaemon === true
        );
        const isNonBlockingStep = Boolean(
          args.blocking === false ||
            sVal.blocking === false ||
            args.runPersistent === true ||
            sVal.runPersistent === true
        );
        const rawWaitMs =
          args.WaitMsBeforeAsync ??
          args.waitMsBeforeAsync ??
          sVal.WaitMsBeforeAsync ??
          sVal.waitMsBeforeAsync;
        const waitMsNum =
          typeof rawWaitMs === 'number'
            ? rawWaitMs
            : typeof rawWaitMs === 'bigint'
              ? Number(rawWaitMs)
              : typeof rawWaitMs === 'string' && rawWaitMs.trim() !== ''
                ? Number(rawWaitMs)
                : NaN;
        const isAsyncBgCmd = isDaemonStep || isNonBlockingStep || (Number.isFinite(waitMsNum) && waitMsNum <= 1000);
        if (!seenRuntimeKeys.has(key)) {
          seenRuntimeKeys.add(key);
          activeRuntimes.push({
            kind: 'cmd',
            stepIndex: stepIdx,
            taskId: args.taskId || sVal.taskId || args.commandId || sVal.commandId || null,
            isBackground: isAsyncBgCmd,
            isDaemon: isDaemonStep,
            role: desc || '正在执行终端核验任务',
            statusText: '运行中'
          });
        }
      } else if (toolName === 'invoke_subagent' || toolName.endsWith(':invoke_subagent') || sCase === 'invokeSubagent') {
        const roleName = cleanNaturalSentence(
          args.Role || args.role || sVal.Role || sVal.role || (Array.isArray(sVal.subagents) && sVal.subagents[0]?.role) || '专项子智能体'
        );
        const key = `sub:${roleName}:${stepIdx}`;
        if (!seenRuntimeKeys.has(key)) {
          seenRuntimeKeys.add(key);
          activeRuntimes.push({
            kind: 'subagent',
            stepIndex: stepIdx,
            taskId: args.conversationId || sVal.conversationId || null,
            isBackground: true,
            isDaemon: false,
            role: `子智能体（${roleName}）正在独立执行专项核查`,
            statusText: '独立运行中'
          });
        }
      } else if (desc) {
        const key = `act:${desc}`;
        if (!seenRuntimeKeys.has(key)) {
          seenRuntimeKeys.add(key);
          activeRuntimes.push({
            kind: 'tool',
            stepIndex: stepIdx,
            isBackground: false,
            isDaemon: false,
            role: desc,
            statusText: '执行中'
          });
        }
      }
    }

    const isRunningNow =
      realAgentState === 'RUNNING' ||
      realAgentState === 'THINKING' ||
      activeRuntimes.length > 0;

    // Build deduplicated Set of non-daemon background task/subagent IDs (joining provider rows with running steps)
    const nextBgIds = new Set();
    const bgStepRuntimes = activeRuntimes.filter((r) => r.isBackground === true && !r.isDaemon);
    const daemonRuntimeCount = activeRuntimes.filter((r) => r.isBackground === true && r.isDaemon === true).length;
    const fgRuntimeCount = activeRuntimes.filter((r) => !r.isBackground).length;

    const unclaimedStepIds = bgStepRuntimes.map((r) => `step:${r.stepIndex}`);
    const taskToStepMap = convoRec ? convoRec.taskToStepMap : new Map();

    for (let idx = 0; idx < rawProviderTasks.length; idx++) {
      const t = rawProviderTasks[idx];
      const isDaemonTask = Boolean(
        t &&
          (t.isDaemon === true ||
            t.IsDaemon === true ||
            t.taskSnapshot?.isDaemon === true ||
            t.taskSnapshot?.IsDaemon === true)
      );
      if (isDaemonTask) {
        providerDaemonCount += 1;
        continue;
      }
      const explicitStepIdx =
        t?.stepIndex ??
        t?.taskSnapshot?.stepIndex ??
        t?.step?.metadata?.sourceTrajectoryStepInfo?.stepIndex;
      if (explicitStepIdx !== undefined && explicitStepIdx !== null) {
        const sid = `step:${explicitStepIdx}`;
        nextBgIds.add(sid);
        const uPos = unclaimedStepIds.indexOf(sid);
        if (uPos >= 0) unclaimedStepIds.splice(uPos, 1);
        continue;
      }
      const rawId =
        t?.id ??
        t?.taskId ??
        t?.commandId ??
        t?.conversationId ??
        t?.taskSnapshot?.taskId ??
        t?.taskSnapshot?.id ??
        t?.taskSnapshot?.commandId;
      const taskKey = rawId !== undefined && rawId !== null ? `task:${rawId}` : `idx:${idx}`;
      let mappedStepId = taskToStepMap.get(taskKey);
      if (mappedStepId) {
        const uPos = unclaimedStepIds.indexOf(mappedStepId);
        if (uPos >= 0) unclaimedStepIds.splice(uPos, 1);
        nextBgIds.add(mappedStepId);
      } else if (unclaimedStepIds.length > 0) {
        mappedStepId = unclaimedStepIds.shift();
        taskToStepMap.set(taskKey, mappedStepId);
        nextBgIds.add(mappedStepId);
      } else {
        nextBgIds.add(taskKey);
      }
    }

    for (const r of bgStepRuntimes) {
      nextBgIds.add(`step:${r.stepIndex}`);
    }

    const daemonBgCount = daemonRuntimeCount + providerDaemonCount;
    if (providerHasActiveChildren && nextBgIds.size === 0 && daemonBgCount === 0) {
      nextBgIds.add('children:active');
    }
    const nonDaemonBgCount = nextBgIds.size;

    const effExecStatus = providerExecStatus ?? mergedSnap?.status ?? null;
    const effFullyIdle = providerFullyIdle ?? mergedSnap?.fullyIdle ?? null;
    const isExecExplicitlyIdle =
      effExecStatus === 1 ||
      effExecStatus === 'EXECUTOR_LOOP_STATUS_IDLE' ||
      effExecStatus === 'CASCADE_RUN_STATUS_IDLE';
    const prevActiveBgCount = convoRec?.activeBgIds instanceof Set ? convoRec.activeBgIds.size : 0;
    const mainExecutorRunning =
      effExecStatus === 2 ||
      effExecStatus === 4 ||
      effExecStatus === 'EXECUTOR_LOOP_STATUS_RUNNING' ||
      effExecStatus === 'CASCADE_RUN_STATUS_RUNNING' ||
      effExecStatus === 'CASCADE_RUN_STATUS_BUSY' ||
      realAgentState === 'THINKING' ||
      fgRuntimeCount > 0 ||
      (!isExecExplicitlyIdle &&
        prevActiveBgCount === 0 &&
        (realAgentState === 'RUNNING' || effFullyIdle === false) &&
        nonDaemonBgCount === 0 &&
        daemonBgCount === 0);

    const effTotalSteps = totalStepsCount > 0 ? totalStepsCount : allSteps.length;
    const tailStepObj = allSteps.length > 0 ? allSteps[allSteps.length - 1] : mergedSnap?.tailStep || null;
    const tailStepIdx =
      tailStepObj?.metadata?.sourceTrajectoryStepInfo?.stepIndex ??
      mergedSnap?.tailIndex ??
      allSteps.length - 1;
    const tailStepStatus = tailStepObj?.status ?? tailStepObj?.step?.status ?? 'none';
    const stepProgressSig = `${effTotalSteps}:${allSteps.length}:${tailStepIdx}:${tailStepStatus}:${fgRuntimeCount}`;

    const isExecIdle = isExecExplicitlyIdle || effExecStatus === null;
    const isTailPlannerDone =
      tailStepObj?.step?.case === 'plannerResponse' &&
      (tailStepStatus === 3 || tailStepStatus === 'CORTEX_STEP_STATUS_DONE');
    const turnCompletedQuietly = Boolean(isExecIdle && effFullyIdle === true && isTailPlannerDone);

    evaluateReactiveWakeupWatchdog(
      cid,
      effTotalSteps,
      stepProgressSig,
      nextBgIds,
      providerPendingMsgCount,
      mainExecutorRunning,
      turnCompletedQuietly
    );

    // 3. Use real LLM mission summarization (via GetModelResponse MODEL_PLACEHOLDER_M18) with instant cache
    const sig = `${Math.floor((totalStepsCount || allSteps.length) / 3)}:${isRunningNow ? 'run' : 'idle'}`;
    const llmCached = cid ? llmSummaryCacheByConvo.get(cid) : null;
    if (cid && allSteps.length > 0 && (!llmCached || llmCached.sig !== sig)) {
      triggerLlmMissionSummarization(cid, sig, allSteps, isRunningNow);
    }

    let finalTasks = [];
    if (explicitTasks.length > 0) {
      finalTasks = explicitTasks;
    } else if (llmCached && Array.isArray(llmCached.tasks) && llmCached.tasks.length > 0) {
      finalTasks = llmCached.tasks;
      if (!globalGoal && llmCached.title) {
        globalGoal = llmCached.title;
      }
    } else if (allSteps.length > 0) {
      globalGoal = '正在理解并概括当前任务脉络…';
      finalTasks = [];
    }

    const hasData = Boolean(cid && (finalTasks.length > 0 || allSteps.length > 0));
    return {
      hasData,
      globalGoal: globalGoal || '正在理解并概括当前任务脉络…',
      tasks: finalTasks,
      activeRuntimes: activeRuntimes.slice(-2),
      isRunning: isRunningNow
    };
  }

  function hideMissionHud() {
    if (missionHudHost) {
      missionHudHost.style.display = 'none';
    }
    if (document.documentElement) {
      document.documentElement.removeAttribute('data-agy-hud-pad');
    }
  }

  function ensureMissionHudMounted() {
    if (missionHudHost && missionHudShadow) return;
    const existing = document.getElementById('agy-mission-hud-host');
    if (existing) existing.remove();

    missionHudHost = document.createElement('div');
    missionHudHost.id = 'agy-mission-hud-host';
    missionHudHost.style.position = 'relative';
    missionHudHost.style.width = '100%';
    missionHudHost.style.margin = '0 0 6px 0';
    missionHudHost.style.zIndex = '10';
    missionHudHost.style.display = 'none';

    missionHudShadow = missionHudHost.attachShadow({ mode: 'open' });
      missionHudShadow.innerHTML = `
      <style>
        :host {
          all: initial;
          display: block;
          width: 100%;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
          user-select: none;
        }
        .mission-box {
          background: #fafafa;
          border: 1px solid rgba(0, 0, 0, 0.08);
          border-radius: 10px;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.03);
          overflow: hidden;
          color: #1f2937;
          transition: border-color 0.15s ease;
        }
        .mission-box.dark {
          background: #1a1a1e;
          border-color: rgba(255, 255, 255, 0.09);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
          color: #e4e4e7;
        }
        .mission-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 6px 12px;
          border-bottom: 1px solid rgba(0, 0, 0, 0.05);
          cursor: pointer;
        }
        .mission-box.dark .mission-top {
          border-bottom-color: rgba(255, 255, 255, 0.06);
        }
        .mission-box.collapsed .mission-top {
          border-bottom: none;
        }
        .goal-left {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          flex: 1;
        }
        .status-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #10b981;
          flex-shrink: 0;
        }
        @keyframes agy-breathe {
          0%, 100% { opacity: 1; transform: scale(1); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.45); }
          50% { opacity: 0.55; transform: scale(0.92); box-shadow: 0 0 0 4px rgba(37, 99, 235, 0); }
        }
        .status-dot.running {
          background: #2563eb;
          animation: agy-breathe 1.8s ease-in-out infinite;
        }
        .goal-text {
          font-size: 12px;
          font-weight: 600;
          color: #374151;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .mission-box.dark .goal-text {
          color: #e4e4e7;
        }
        .top-right {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
          font-size: 11.5px;
          color: #6b7280;
          font-variant-numeric: tabular-nums;
        }
        .mission-box.dark .top-right {
          color: #9ca3af;
        }
        .mission-body {
          padding: 5px 12px 6px;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .mission-box.collapsed .mission-body,
        .mission-box.collapsed .rt-bar {
          display: none !important;
        }
        .t-row {
          display: flex;
          align-items: center;
          gap: 7px;
          height: 22px;
          font-size: 12px;
          white-space: nowrap;
          overflow: hidden;
        }
        .t-chk {
          width: 12px;
          text-align: center;
          font-size: 11px;
          flex-shrink: 0;
          color: #9ca3af;
        }
        .t-row.active .t-chk {
          color: #2563eb;
          font-size: 9px;
        }
        .mission-box.dark .t-row.active .t-chk {
          color: #60a5fa;
        }
        .t-title {
          overflow: hidden;
          text-overflow: ellipsis;
          color: #4b5563;
        }
        .mission-box.dark .t-title {
          color: #d4d4d8;
        }
        .t-row.done .t-title {
          color: #9ca3af;
          text-decoration: line-through;
          text-decoration-color: #d1d5db;
          text-decoration-thickness: 1px;
        }
        .mission-box.dark .t-row.done .t-title {
          color: #71717a;
          text-decoration-color: #52525b;
        }
        .t-row.active .t-title {
          color: #111827;
          font-weight: 600;
        }
        .mission-box.dark .t-row.active .t-title {
          color: #fafafa;
        }
        .t-out {
          margin-left: auto;
          padding-left: 10px;
          font-size: 11px;
          color: #9ca3af;
          flex-shrink: 0;
        }
        .mission-box.dark .t-out {
          color: #71717a;
        }
        .t-row.active .t-out {
          color: #2563eb;
        }
        .mission-box.dark .t-row.active .t-out {
          color: #60a5fa;
        }
        .rt-bar {
          display: none;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 4px 12px;
          background: rgba(0, 0, 0, 0.025);
          border-top: 1px solid rgba(0, 0, 0, 0.05);
          font-size: 11.5px;
          color: #4b5563;
          white-space: nowrap;
          overflow: hidden;
        }
        .mission-box.dark .rt-bar {
          background: rgba(255, 255, 255, 0.03);
          border-top-color: rgba(255, 255, 255, 0.06);
          color: #a1a1aa;
        }
        .rt-bar.visible {
          display: flex;
        }
        .rt-text {
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .rt-status {
          color: #2563eb;
          font-weight: 500;
          flex-shrink: 0;
        }
        .mission-box.dark .rt-status {
          color: #60a5fa;
        }
        .wd-pill {
          font-size: 11px;
          line-height: 16px;
          padding: 0 6px;
          border-radius: 999px;
          background: rgba(37, 99, 235, 0.1);
          color: #2563eb;
          font-weight: 500;
        }
        .mission-box.dark .wd-pill {
          color: #93c5fd;
          background: rgba(147, 197, 253, 0.12);
        }
        /* Option 3: 1M Context Guard Chip embedded in Mission HUD top-right (zero footer footprint) */
        .ctx-guard {
          display: none;
          align-items: center;
          gap: 5px;
          height: 22px;
          padding: 0 6px;
          border-radius: 6px;
          font-family: "JetBrains Mono", "SF Mono", "Consolas", "PingFang SC", "Microsoft YaHei", monospace, system-ui;
          font-size: 11px;
          font-weight: 500;
          line-height: 1;
          white-space: nowrap;
          flex-shrink: 0;
          cursor: default;
          background: #f4f4f5;
          color: #52525b;
          border: 1px solid #e4e4e7;
        }
        .mission-box.dark .ctx-guard {
          background: rgba(255, 255, 255, 0.05);
          color: #a1a1aa;
          border-color: rgba(255, 255, 255, 0.10);
        }
        .ctx-guard[data-level="amber"] {
          background: #fffbeb;
          color: #b45309;
          border-color: #f59e0b;
        }
        .mission-box.dark .ctx-guard[data-level="amber"] {
          background: rgba(245, 158, 11, 0.15);
          color: #fbbf24;
          border-color: rgba(245, 158, 11, 0.45);
        }
        .ctx-guard[data-level="red"] {
          background: #fef2f2;
          color: #b91c1c;
          border-color: #ef4444;
        }
        .mission-box.dark .ctx-guard[data-level="red"] {
          background: rgba(239, 68, 68, 0.16);
          color: #f87171;
          border-color: rgba(239, 68, 68, 0.48);
        }
        .ctx-guard-btn {
          appearance: none;
          border: 1px solid #d4d4d8;
          background: #ffffff;
          color: #27272a;
          border-radius: 4px;
          padding: 2px 6px;
          font-size: 10.5px;
          font-weight: 600;
          line-height: 1.1;
          cursor: pointer;
          font-family: inherit;
          white-space: nowrap;
          transition: opacity 0.12s ease, background 0.12s ease;
        }
        .mission-box.dark .ctx-guard-btn {
          border-color: rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.09);
          color: #e4e4e7;
        }
        .ctx-guard-btn:hover {
          opacity: 0.9;
        }
        .ctx-guard[data-level="amber"] .ctx-guard-btn {
          background: #f59e0b;
          color: #ffffff;
          border-color: #d97706;
        }
        .mission-box.dark .ctx-guard[data-level="amber"] .ctx-guard-btn {
          background: #d97706;
          color: #ffffff;
          border-color: #f59e0b;
        }
        .ctx-guard[data-level="red"] .ctx-guard-btn {
          background: #ef4444;
          color: #ffffff;
          border-color: #dc2626;
        }
        .mission-box.dark .ctx-guard[data-level="red"] .ctx-guard-btn {
          background: #dc2626;
          color: #ffffff;
          border-color: #ef4444;
        }
      </style>
      <div class="mission-box" id="m-box">
        <div class="mission-top" id="m-top" title="点击收起或展开阶段任务清单">
          <div class="goal-left">
            <span class="status-dot" id="m-dot"></span>
            <span class="goal-text" id="m-goal"></span>
          </div>
          <div class="top-right">
            <span id="m-wd" class="wd-pill" hidden></span>
            <span id="m-phase"></span>
            <span id="agy-ctx-guard" class="ctx-guard" data-level="normal">
              <span id="agy-ctx-guard-text" class="ctx-guard-text"></span>
              <button id="agy-ctx-guard-btn" class="ctx-guard-btn" type="button" title="仅填入交接提示词到输入框，绝不自动发送">存档换窗</button>
            </span>
            <span id="m-fold">▾</span>
          </div>
        </div>
        <div class="mission-body" id="m-task-list"></div>
        <div class="rt-bar" id="m-rt-bar">
          <span class="rt-text" id="m-rt-text"></span>
          <span class="rt-status" id="m-rt-status"></span>
        </div>
      </div>
    `;

    missionHudRefs = {
      box: missionHudShadow.getElementById('m-box'),
      top: missionHudShadow.getElementById('m-top'),
      dot: missionHudShadow.getElementById('m-dot'),
      goal: missionHudShadow.getElementById('m-goal'),
      wd: missionHudShadow.getElementById('m-wd'),
      phase: missionHudShadow.getElementById('m-phase'),
      fold: missionHudShadow.getElementById('m-fold'),
      ctxGuard: missionHudShadow.getElementById('agy-ctx-guard'),
      ctxGuardText: missionHudShadow.getElementById('agy-ctx-guard-text'),
      ctxGuardBtn: missionHudShadow.getElementById('agy-ctx-guard-btn'),
      taskList: missionHudShadow.getElementById('m-task-list'),
      rtBar: missionHudShadow.getElementById('m-rt-bar'),
      rtText: missionHudShadow.getElementById('m-rt-text'),
      rtStatus: missionHudShadow.getElementById('m-rt-status')
    };

    if (missionHudRefs.ctxGuard) {
      missionHudRefs.ctxGuard.setAttribute('data-level', 'normal');
      missionHudRefs.ctxGuard.style.display = 'none';
      missionHudRefs.ctxGuard.addEventListener('click', (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      });
    }
    if (missionHudRefs.ctxGuardBtn) {
      missionHudRefs.ctxGuardBtn.textContent = '存档换窗';
      missionHudRefs.ctxGuardBtn.addEventListener('click', (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        fillComposerWithHandoffPrompt();
      });
    }
    if (missionHudRefs.top) {
      missionHudRefs.top.addEventListener('click', (e) => {
        const t = e && e.target;
        if (
          t &&
          (t === missionHudRefs.ctxGuard ||
            t === missionHudRefs.ctxGuardText ||
            t === missionHudRefs.ctxGuardBtn ||
            (typeof t.closest === 'function' && t.closest('#agy-ctx-guard')))
        ) {
          return;
        }
        if (missionHudRefs.fold && !missionHudRefs.fold.textContent) {
          return;
        }
        missionHudCollapsed = !missionHudCollapsed;
        updateMissionHud();
      });
    }
  }

  function syncMissionHudWatchdogPill() {
    if (!missionHudRefs.wd) return;
    const wdRec = wakeupWatchdogByConvo.get(getActiveConversationId());
    const activeBgCnt = wdRec?.activeBgIds instanceof Set ? wdRec.activeBgIds.size : 0;
    const nowMs = Date.now();
    let wdText = '';
    if (wdRec?.lastWakeupSentTs && nowMs - wdRec.lastWakeupSentTs < 15000) {
      wdText = '已接管';
    } else if (wdRec?.bgFinishedEdgeTs || wdRec?.pendingMsgFirstSeenTs) {
      wdText = '等待接管';
    } else if (activeBgCnt > 0) {
      wdText = `后台 ${activeBgCnt}`;
    }
    missionHudRefs.wd.hidden = !wdText;
    if (missionHudRefs.wd.textContent !== wdText) {
      missionHudRefs.wd.textContent = wdText;
    }
  }

  function updateMissionHud() {
    const isLight = detectHostLightMode();
    if (document.documentElement) {
      document.documentElement.setAttribute('data-agy-color-mode', isLight ? 'light' : 'dark');
    }

    if (disposed || !globalPrefs.enabled || globalPrefs.bossMode) {
      hideMissionHud();
      return;
    }

    const turboBtn = findActiveComposerTurboButton();
    if (!turboBtn) {
      hideMissionHud();
      return;
    }

    const agentInputBox =
      turboBtn.closest('[data-testid="agent-input-box"]') ||
      document.getElementById('antigravity.agentSidePanelInputBox')?.parentElement ||
      turboBtn.closest('[class*="@container/input-footer"]')?.parentElement?.parentElement;
    if (!agentInputBox || !agentInputBox.getBoundingClientRect) {
      hideMissionHud();
      return;
    }

    const cRect = agentInputBox.getBoundingClientRect();
    if (cRect.width < 220) {
      hideMissionHud();
      return;
    }

    const state = collectLiveSessionMissionState();
    const cid = getActiveConversationId();
    const guardState = ctxGuardLayout === 'hud-top' ? computeGuardState(cid) : null;
    if (!state.hasData && !guardState) {
      hideMissionHud();
      return;
    }

    ensureMissionHudMounted();
    if (!missionHudRefs.box) return;

    const totalTasks = state.tasks.length;
    const doneTasks = state.tasks.filter((t) => t.status === 'done').length;
    const effectiveCollapsed = missionHudCollapsed || totalTasks === 0;

    missionHudRefs.box.classList.toggle('dark', !isLight);
    missionHudRefs.box.classList.toggle('collapsed', effectiveCollapsed);
    if (missionHudRefs.dot) {
      missionHudRefs.dot.classList.toggle('running', state.isRunning || (state.hasData && totalTasks === 0));
    }
    if (missionHudRefs.fold) {
      missionHudRefs.fold.textContent = totalTasks === 0 ? '' : (missionHudCollapsed ? '展开 ▴' : '收起 ▾');
    }
    if (missionHudRefs.top) {
      missionHudRefs.top.style.cursor = totalTasks > 0 ? 'pointer' : 'default';
    }
    if (missionHudRefs.goal) {
      missionHudRefs.goal.textContent = state.hasData ? state.globalGoal : '1M 上下文护航';
    }

    if (missionHudRefs.phase) {
      missionHudRefs.phase.textContent = totalTasks > 0 ? `${doneTasks} / ${totalTasks}` : '';
    }
    syncMissionHudWatchdogPill();
    syncHudContextGuard(guardState);

    if (missionHudRefs.taskList) {
      const taskHtml = state.tasks
        .map((t, idx) => {
          const chk = t.status === 'done' ? '✓' : t.status === 'active' ? '●' : '○';
          const outSpan = t.outcome ? `<span class="t-out">${escapeHtml(t.outcome)}</span>` : '';
          const numPrefix = /^\d+\./.test(t.title) ? '' : `${idx + 1}. `;
          return `<div class="t-row ${t.status}"><span class="t-chk">${chk}</span><span class="t-title">${escapeHtml(numPrefix + t.title)}</span>${outSpan}</div>`;
        })
        .join('');
      if (missionHudRefs.taskList.getAttribute('data-sig') !== taskHtml) {
        missionHudRefs.taskList.setAttribute('data-sig', taskHtml);
        missionHudRefs.taskList.innerHTML = taskHtml;
      }
    }

    if (missionHudRefs.rtBar) {
      const hasActiveRt = state.activeRuntimes.length > 0;
      missionHudRefs.rtBar.classList.toggle('visible', hasActiveRt);
      if (hasActiveRt) {
        const latestRt = state.activeRuntimes[state.activeRuntimes.length - 1];
        if (missionHudRefs.rtText) {
          missionHudRefs.rtText.textContent = `正在运行：${latestRt.role}`;
        }
        if (missionHudRefs.rtStatus) {
          missionHudRefs.rtStatus.textContent = latestRt.statusText;
        }
      }
    }

    if (agentInputBox && missionHudHost.parentElement !== agentInputBox) {
      agentInputBox.insertBefore(missionHudHost, agentInputBox.firstElementChild);
    } else if (agentInputBox && agentInputBox.firstElementChild !== missionHudHost) {
      agentInputBox.insertBefore(missionHudHost, agentInputBox.firstElementChild);
    }
    missionHudHost.style.position = 'relative';
    missionHudHost.style.left = '';
    missionHudHost.style.top = '';
    missionHudHost.style.width = '100%';
    missionHudHost.style.margin = '0 0 8px 0';
    missionHudHost.style.display = 'block';
  }

  // ---------------------------------------------------------------------------
  // 8. In-Conversation Work Project & Work Folder Switcher (Native Embedded)
  // ---------------------------------------------------------------------------
  let switcherBtnEl = null;
  let switcherPopoverHost = null;
  let switcherPopoverShadow = null;
  let switcherOpen = false;
  let switcherFetchGen = 0;
  let switcherAbortCtrl = null;
  let switcherLifecycleAbortCtrl = new AbortController();
  let switcherDocListenersBound = false;

  function isSwitcherLifecycleInvalid(signal = null) {
    return Boolean(disposed || !globalPrefs.enabled || (signal && signal.aborted) || switcherLifecycleAbortCtrl.signal.aborted);
  }

  function isLocalFileUri(uri) {
    return typeof uri === 'string' && /^file:\/\//i.test(uri.trim());
  }

  function getLocalFolderUriFromResource(item) {
    if (!item || typeof item !== 'object') return '';
    let uri = '';
    if (typeof item.folderUri === 'string' && item.folderUri) {
      uri = item.folderUri;
    } else if (item.gitFolder && typeof item.gitFolder.folderUri === 'string' && item.gitFolder.folderUri) {
      uri = item.gitFolder.folderUri;
    } else if (item.type && item.type.case === 'folderUri' && typeof item.type.value === 'string') {
      uri = item.type.value;
    } else if (item.type && item.type.case === 'gitFolder' && typeof item.type.value?.folderUri === 'string') {
      uri = item.type.value.folderUri;
    }
    return isLocalFileUri(uri) ? uri : '';
  }

  const switcherState = {
    loading: false,
    busy: false,
    error: '',
    notice: '',
    searchQuery: '',
    copyHandoffOnSwitch: false,
    activeCascadeId: '',
    currentProjectId: '',
    projects: []
  };

  function getCsrfToken() {
    return (
      window.__APP_CONFIG__?.csrfToken ||
      (document.cookie ? document.cookie.split('; ').find((a) => a.startsWith('csrfToken='))?.split('=')[1] : '') ||
      ''
    );
  }

  async function callLanguageServerRpc(method, payload = {}, externalSignal = null) {
    if (typeof window.fetch !== 'function') {
      throw new Error('当前环境缺少 fetch 接口');
    }
    const csrf = getCsrfToken();
    if (!csrf) {
      throw new Error('未获取到本地服务令牌 (csrfToken)');
    }
    const ctrl = new AbortController();
    const onExtAbort = () => ctrl.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        const abortErr = new Error('请求已取消');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await window.fetch(
        `${window.location.origin}/exa.language_server_pb.LanguageServerService/${method}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-codeium-csrf-token': csrf
          },
          body: JSON.stringify(payload || {}),
          signal: ctrl.signal
        }
      );
      const rawTxt = typeof resp.text === 'function' ? await resp.text() : null;
      if (!resp.ok) {
        let errData = {};
        try {
          if (rawTxt !== null) errData = rawTxt ? JSON.parse(rawTxt) : {};
          else if (typeof resp.json === 'function') errData = (await resp.json()) || {};
        } catch (e) {}
        const msg = errData?.message || errData?.error || `HTTP ${resp.status || 'ERROR'}`;
        throw new Error(`${method} 失败：${msg}`);
      }
      let data = {};
      if (rawTxt !== null) {
        if (rawTxt.trim() !== '') {
          try {
            data = JSON.parse(rawTxt);
          } catch (parseErr) {
            throw new Error(`${method} 响应 JSON 解析失败`);
          }
        }
      } else if (typeof resp.json === 'function') {
        data = await resp.json();
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error(`${method} 响应结构无效`);
      }
      return data;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExtAbort);
      }
    }
  }

  function generateProjectId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0;
      const v = ch === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function encodePathSegmentsForFileUri(normPath) {
    return normPath
      .split('/')
      .map((seg, idx) => {
        if (idx === 0 && seg === '') return '';
        if (idx === 1 && /^[a-zA-Z]:$/.test(seg)) {
          return seg[0].toLowerCase() + '%3A';
        }
        return encodeURIComponent(seg);
      })
      .join('/');
  }

  function pathToFileUri(rawPath) {
    const s = String(rawPath || '').trim();
    if (!s) return '';
    if (/^file:\/\//i.test(s)) {
      return fileUriToCanonical(s);
    }
    // Windows UNC path: \\server\share\dir
    if (/^\\\\[^\\]+\\[^\\]+/.test(s)) {
      const rest = s.slice(2).replace(/\\/g, '/').replace(/\/+$/, '');
      const firstSlash = rest.indexOf('/');
      const authority = firstSlash >= 0 ? rest.slice(0, firstSlash).toLowerCase() : rest.toLowerCase();
      const pathPart = firstSlash >= 0 ? rest.slice(firstSlash) : '/';
      return `file://${authority}${encodePathSegmentsForFileUri(pathPart)}`;
    }
    // Windows drive path: D:\foo\bar or D:/foo/bar
    if (/^[a-zA-Z]:[\\/]/.test(s) || /^[a-zA-Z]:$/.test(s)) {
      let norm = '/' + s.replace(/\\/g, '/');
      if (norm.length > 4) norm = norm.replace(/\/+$/, '');
      else if (norm.length === 3) norm = norm + '/';
      return `file://${encodePathSegmentsForFileUri(norm)}`;
    }
    // POSIX path: /Users/...
    let norm = s.replace(/\\/g, '/');
    if (!norm.startsWith('/')) norm = '/' + norm;
    if (norm.length > 1) norm = norm.replace(/\/+$/, '');
    return `file://${encodePathSegmentsForFileUri(norm)}`;
  }

  function fileUriToCanonical(uri) {
    const display = fileUriToDisplayPath(uri);
    if (!display) return String(uri || '').trim();
    return pathToFileUri(display);
  }

  function fileUriToDisplayPath(uri) {
    const raw = String(uri || '').trim();
    if (!raw) return '';
    if (!/^file:\/\//i.test(raw)) return raw;
    try {
      const parsed = new URL(raw);
      let decodedPath = parsed.pathname || '';
      try {
        decodedPath = decodeURIComponent(decodedPath);
      } catch (e) {}
      if (parsed.hostname) {
        const winRest = decodedPath.replace(/\//g, '\\').replace(/\\+$/, '');
        return `\\\\${parsed.hostname}${winRest || '\\'}`;
      }
      if (/^\/[a-zA-Z]:(?:\/|$)/.test(decodedPath)) {
        const drive = decodedPath[1].toUpperCase();
        let rest = decodedPath.slice(3).replace(/\//g, '\\');
        if (!rest) rest = '\\';
        else if (rest.length > 1) rest = rest.replace(/\\+$/, '');
        return `${drive}:${rest}`;
      }
      return decodedPath.length > 1 ? decodedPath.replace(/\/+$/, '') : decodedPath;
    } catch (e) {
      return raw.replace(/^file:\/\//i, '');
    }
  }

  function normalizeFolderUriKey(uriOrPath) {
    const disp = fileUriToDisplayPath(uriOrPath);
    if (!disp) return '';
    let key = disp.replace(/\\/g, '/').trim();
    if (/^[a-zA-Z]:/.test(key)) {
      key = key[0].toLowerCase() + key.slice(1);
      if (key.length > 3) key = key.replace(/\/+$/, '');
    } else if (key.startsWith('//')) {
      key = key.toLowerCase().replace(/\/+$/, '');
    } else if (key.length > 1) {
      key = key.replace(/\/+$/, '');
    }
    return key;
  }

  function extractProjectLocalFolders(project) {
    const resources = project?.projectResources?.resources;
    if (!Array.isArray(resources)) return [];
    const out = [];
    for (let i = 0; i < resources.length; i++) {
      const r = resources[i];
      const uri = getLocalFolderUriFromResource(r);
      if (!uri) continue;
      const kind =
        (r.gitFolder && typeof r.gitFolder.folderUri === 'string') || r.type?.case === 'gitFolder'
          ? 'gitFolder'
          : 'folderUri';
      out.push({
        resourceIndex: i,
        uri,
        key: normalizeFolderUriKey(uri),
        displayPath: fileUriToDisplayPath(uri),
        kind
      });
    }
    return out;
  }

  function isTempDiagnosticProject(project) {
    const nm = String(project?.name || '');
    if (TEMP_DIAG_FOLDER_RE.test(nm)) return true;
    const folders = extractProjectLocalFolders(project);
    if (folders.length > 0 && folders.every((f) => TEMP_DIAG_FOLDER_RE.test(f.displayPath) || TEMP_DIAG_FOLDER_RE.test(f.uri))) {
      return true;
    }
    return false;
  }

  function resolveProjectIdFromLocalState(cid) {
    try {
      const st = cachedReduxStore?.getState?.();
      if (cid && st) {
        const sumPid =
          st.trajectorySummaries?.summaries?.[cid]?.trajectoryMetadata?.projectId ||
          st.trajectorySummaries?.externalSummaries?.[cid]?.trajectoryMetadata?.projectId ||
          st.newConvoWorkspace?.projectIdsByCascadeId?.[cid] ||
          '';
        if (sumPid) return sumPid;
      }
      if (!cid) {
        const sp = new URLSearchParams(window.location.search || '');
        const urlPid = sp.get('project') || '';
        if (urlPid) return urlPid;
        const lastPid = st?.newConvoResourceSelector?.lastSelectedProjectId || '';
        if (lastPid) return lastPid;
      }
    } catch (e) {}
    return '';
  }

  async function refreshProjectSwitcherData(clearNotice = false) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true, state: switcherState };
    const gen = ++switcherFetchGen;
    if (switcherAbortCtrl) {
      try {
        switcherAbortCtrl.abort();
      } catch (e) {}
    }
    const ctrl = new AbortController();
    switcherAbortCtrl = ctrl;
    const lifeSig = switcherLifecycleAbortCtrl.signal;
    const onLifeAbort = () => ctrl.abort();
    lifeSig.addEventListener('abort', onLifeAbort, { once: true });

    switcherState.loading = true;
    switcherState.error = '';
    if (clearNotice) switcherState.notice = '';
    switcherState.activeCascadeId = getActiveConversationId();
    renderProjectSwitcherPopover();

    try {
      const listResp = await callLanguageServerRpc('ListProjects', {}, ctrl.signal);
      if (isSwitcherLifecycleInvalid(ctrl.signal) || gen !== switcherFetchGen) {
        return { ok: false, aborted: true, state: switcherState };
      }

      const rawIds = Array.isArray(listResp?.projectIds) ? listResp.projectIds.filter((id) => typeof id === 'string' && id) : [];
      let rawProjects = [];
      if (rawIds.length > 0) {
        const readResp = await callLanguageServerRpc('ReadProjects', { ids: rawIds }, ctrl.signal);
        if (isSwitcherLifecycleInvalid(ctrl.signal) || gen !== switcherFetchGen) {
          return { ok: false, aborted: true, state: switcherState };
        }
        if (Array.isArray(readResp?.projects)) {
          rawProjects = readResp.projects;
        }
      }

      let curPid = resolveProjectIdFromLocalState(switcherState.activeCascadeId);
      if (!curPid && switcherState.activeCascadeId) {
        try {
          const allResp = await callLanguageServerRpc('GetAllCascadeTrajectories', {}, ctrl.signal);
          if (isSwitcherLifecycleInvalid(ctrl.signal) || gen !== switcherFetchGen) {
            return { ok: false, aborted: true, state: switcherState };
          }
          const summary = allResp?.trajectorySummaries?.[switcherState.activeCascadeId];
          curPid = summary?.trajectoryMetadata?.projectId || '';
        } catch (e) {}
      }

      if (curPid === 'outside-of-project') curPid = '';

      const filtered = [];
      for (const proj of rawProjects) {
        if (!proj || !proj.id || proj.id === 'outside-of-project' || proj.coordinator) continue;
        if (proj.archived && proj.id !== curPid) continue;
        if (isTempDiagnosticProject(proj)) continue;
        const folders = extractProjectLocalFolders(proj);
        filtered.push({
          id: proj.id,
          name: proj.name || (folders[0] ? basenameFromUriOrPath(folders[0].displayPath) : proj.id),
          archived: Boolean(proj.archived),
          backendType: proj.backendType ?? 0,
          folders,
          raw: proj
        });
      }

      filtered.sort((a, b) => {
        if (a.id === curPid && b.id !== curPid) return -1;
        if (b.id === curPid && a.id !== curPid) return 1;
        return String(a.name).localeCompare(String(b.name), 'zh-CN');
      });

      switcherState.currentProjectId = curPid;
      switcherState.projects = filtered;
      switcherState.loading = false;
      updateProjectSwitcherButtonLabel();
      renderProjectSwitcherPopover();
      return { ok: true, state: switcherState };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, aborted: true, error: '请求已取消', state: switcherState };
      }
      const errMsg = err instanceof Error ? err.message : String(err || '加载工作项目失败');
      if (gen === switcherFetchGen && !isSwitcherLifecycleInvalid()) {
        switcherState.loading = false;
        switcherState.error = errMsg;
        renderProjectSwitcherPopover();
      }
      return { ok: false, error: errMsg, state: switcherState };
    } finally {
      lifeSig.removeEventListener('abort', onLifeAbort);
      if (switcherAbortCtrl === ctrl) {
        switcherAbortCtrl = null;
      }
    }
  }

  async function readFreshProjectProto(projectId, signal = null) {
    if (isSwitcherLifecycleInvalid(signal)) {
      const e = new Error('实例已卸载');
      e.name = 'AbortError';
      throw e;
    }
    try {
      const resp = await callLanguageServerRpc('ReadProject', { id: projectId }, signal);
      if (resp && resp.project && resp.project.id === projectId) {
        return resp.project;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
    }
    if (isSwitcherLifecycleInvalid(signal)) {
      const e = new Error('实例已卸载');
      e.name = 'AbortError';
      throw e;
    }
    const batch = await callLanguageServerRpc('ReadProjects', { ids: [projectId] }, signal);
    const found = Array.isArray(batch?.projects) ? batch.projects.find((p) => p && p.id === projectId) : null;
    if (!found) {
      throw new Error(`未能读取项目最新配置 (${projectId})`);
    }
    return found;
  }

  function cloneProjectResourcesList(project) {
    const res = project?.projectResources?.resources;
    return Array.isArray(res) ? res.map((item) => (item && typeof item === 'object' ? Object.assign({}, item) : item)) : [];
  }

  async function pickLocalFolderPath() {
    if (typeof window.dialog?.showOpenDialog !== 'function') {
      throw new Error('当前页面未暴露系统文件夹选择框接口');
    }
    const picked = await window.dialog.showOpenDialog();
    if (!picked) return '';
    if (typeof picked === 'string') return picked.trim();
    if (Array.isArray(picked) && typeof picked[0] === 'string') return picked[0].trim();
    if (typeof picked === 'object') {
      if (picked.canceled) return '';
      if (Array.isArray(picked.filePaths) && typeof picked.filePaths[0] === 'string') return picked.filePaths[0].trim();
      if (typeof picked.path === 'string') return picked.path.trim();
    }
    return '';
  }

  async function moveConversationToProject(targetProjectId) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true };
    const cid = getActiveConversationId();
    if (!cid) {
      switcherState.error = '当前不在已有会话内，请直接点「新开会话」';
      renderProjectSwitcherPopover();
      return { ok: false, reason: 'no-cascade-id' };
    }
    if (switcherState.busy) return { ok: false, reason: 'busy' };
    const opSignal = switcherLifecycleAbortCtrl.signal;
    switcherState.busy = true;
    switcherState.error = '';
    switcherState.notice = '';
    renderProjectSwitcherPopover();

    const effectivePid = targetProjectId && targetProjectId !== 'outside-of-project' ? targetProjectId : 'outside-of-project';
    try {
      await callLanguageServerRpc(
        'UpdateConversationAnnotations',
        {
          cascadeIds: [cid],
          annotations: { projectId: effectivePid },
          mergeAnnotations: true
        },
        opSignal
      );
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      switcherState.currentProjectId = effectivePid === 'outside-of-project' ? '' : effectivePid;
      const targetProj = switcherState.projects.find((p) => p.id === effectivePid);
      switcherState.notice =
        effectivePid === 'outside-of-project'
          ? '已将当前会话移出项目分组'
          : `已归入「${targetProj ? targetProj.name : effectivePid}」；需切换命令工作目录请点「新开会话」`;
      updateProjectSwitcherButtonLabel();
      return { ok: true, projectId: effectivePid };
    } catch (err) {
      if (isSwitcherLifecycleInvalid(opSignal) || (err && err.name === 'AbortError')) {
        return { ok: false, disposed: true };
      }
      switcherState.error = err instanceof Error ? err.message : String(err || '切换会话项目失败');
      return { ok: false, error: switcherState.error };
    } finally {
      switcherState.busy = false;
      if (!isSwitcherLifecycleInvalid()) renderProjectSwitcherPopover();
    }
  }

  async function addFolderToProject(projectId, overridePath = null) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true };
    if (!projectId || switcherState.busy) return { ok: false, reason: 'busy' };
    const opSignal = switcherLifecycleAbortCtrl.signal;
    switcherState.busy = true;
    switcherState.error = '';
    switcherState.notice = '';
    renderProjectSwitcherPopover();
    try {
      const pickedPath = overridePath !== null ? String(overridePath).trim() : await pickLocalFolderPath();
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      if (!pickedPath) return { ok: false, canceled: true };

      const newUri = pathToFileUri(pickedPath);
      const newKey = normalizeFolderUriKey(newUri);
      const freshProj = await readFreshProjectProto(projectId, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      const existingFolders = extractProjectLocalFolders(freshProj);
      if (existingFolders.some((f) => f.key === newKey)) {
        switcherState.notice = '该项目已包含此工作文件夹，无需重复添加';
        return { ok: true, duplicate: true, folderUri: newUri };
      }

      const nextResources = cloneProjectResourcesList(freshProj);
      nextResources.push({ folderUri: newUri });
      const updatedProj = Object.assign({}, freshProj, {
        projectResources: Object.assign({}, freshProj.projectResources || {}, {
          resources: nextResources
        })
      });
      await callLanguageServerRpc('UpdateProject', { project: updatedProj }, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      switcherState.notice = `已添加工作文件夹：${fileUriToDisplayPath(newUri)}`;
      await refreshProjectSwitcherData(false);
      return { ok: true, folderUri: newUri };
    } catch (err) {
      if (isSwitcherLifecycleInvalid(opSignal) || (err && err.name === 'AbortError')) {
        return { ok: false, disposed: true };
      }
      switcherState.error = err instanceof Error ? err.message : String(err || '添加文件夹失败');
      return { ok: false, error: switcherState.error };
    } finally {
      switcherState.busy = false;
      if (!isSwitcherLifecycleInvalid()) renderProjectSwitcherPopover();
    }
  }

  async function replaceFolderInProject(projectId, resourceIndex, overridePath = null, expectedUri = null) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true };
    if (!projectId || typeof resourceIndex !== 'number' || resourceIndex < 0 || switcherState.busy) {
      return { ok: false, reason: 'invalid' };
    }
    const opSignal = switcherLifecycleAbortCtrl.signal;
    switcherState.busy = true;
    switcherState.error = '';
    switcherState.notice = '';
    renderProjectSwitcherPopover();
    try {
      const pickedPath = overridePath !== null ? String(overridePath).trim() : await pickLocalFolderPath();
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      if (!pickedPath) return { ok: false, canceled: true };

      const newUri = pathToFileUri(pickedPath);
      const freshProj = await readFreshProjectProto(projectId, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      const nextResources = cloneProjectResourcesList(freshProj);
      let targetIdx = resourceIndex;
      if (expectedUri) {
        const expKey = normalizeFolderUriKey(expectedUri);
        const curItemUri = getLocalFolderUriFromResource(nextResources[targetIdx]);
        if (!curItemUri || normalizeFolderUriKey(curItemUri) !== expKey) {
          const matched = extractProjectLocalFolders(freshProj).find((f) => f.key === expKey);
          targetIdx = matched ? matched.resourceIndex : -1;
        }
      }
      if (targetIdx < 0 || targetIdx >= nextResources.length) {
        throw new Error('目标文件夹已被变更，请刷新后重试');
      }
      if (!getLocalFolderUriFromResource(nextResources[targetIdx])) {
        throw new Error('目标条目不是本地文件夹，已取消修改');
      }

      nextResources[targetIdx] = { folderUri: newUri };
      // Deduplicate only local file:// folder entries; preserve all non-local resources intact
      const seenKeys = new Set();
      const dedupedResources = [];
      for (const item of nextResources) {
        const localUri = getLocalFolderUriFromResource(item);
        if (localUri) {
          const k = normalizeFolderUriKey(localUri);
          if (seenKeys.has(k)) continue;
          seenKeys.add(k);
        }
        dedupedResources.push(item);
      }

      const updatedProj = Object.assign({}, freshProj, {
        projectResources: Object.assign({}, freshProj.projectResources || {}, {
          resources: dedupedResources
        })
      });
      await callLanguageServerRpc('UpdateProject', { project: updatedProj }, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      switcherState.notice = `已更换工作文件夹为：${fileUriToDisplayPath(newUri)}`;
      await refreshProjectSwitcherData(false);
      return { ok: true, folderUri: newUri };
    } catch (err) {
      if (isSwitcherLifecycleInvalid(opSignal) || (err && err.name === 'AbortError')) {
        return { ok: false, disposed: true };
      }
      switcherState.error = err instanceof Error ? err.message : String(err || '更换文件夹失败');
      return { ok: false, error: switcherState.error };
    } finally {
      switcherState.busy = false;
      if (!isSwitcherLifecycleInvalid()) renderProjectSwitcherPopover();
    }
  }

  async function removeFolderFromProject(projectId, resourceIndex, expectedUri = null) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true };
    if (!projectId || typeof resourceIndex !== 'number' || resourceIndex < 0 || switcherState.busy) {
      return { ok: false, reason: 'invalid' };
    }
    const opSignal = switcherLifecycleAbortCtrl.signal;
    switcherState.busy = true;
    switcherState.error = '';
    switcherState.notice = '';
    renderProjectSwitcherPopover();
    try {
      const freshProj = await readFreshProjectProto(projectId, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      const nextResources = cloneProjectResourcesList(freshProj);
      let targetIdx = resourceIndex;
      if (expectedUri) {
        const expKey = normalizeFolderUriKey(expectedUri);
        const curItemUri = getLocalFolderUriFromResource(nextResources[targetIdx]);
        if (!curItemUri || normalizeFolderUriKey(curItemUri) !== expKey) {
          const matched = extractProjectLocalFolders(freshProj).find((f) => f.key === expKey);
          targetIdx = matched ? matched.resourceIndex : -1;
        }
      }
      if (targetIdx < 0 || targetIdx >= nextResources.length) {
        throw new Error('目标文件夹已被变更，请刷新后重试');
      }
      const targetLocalUri = getLocalFolderUriFromResource(nextResources[targetIdx]);
      if (!targetLocalUri) {
        throw new Error('目标条目不是本地文件夹，已取消移除');
      }
      nextResources.splice(targetIdx, 1);
      const updatedProj = Object.assign({}, freshProj, {
        projectResources: Object.assign({}, freshProj.projectResources || {}, {
          resources: nextResources
        })
      });
      await callLanguageServerRpc('UpdateProject', { project: updatedProj }, opSignal);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

      const removedDisp = fileUriToDisplayPath(targetLocalUri);
      switcherState.notice = removedDisp ? `已移除工作文件夹：${removedDisp}` : '已移除工作文件夹';
      await refreshProjectSwitcherData(false);
      return { ok: true };
    } catch (err) {
      if (isSwitcherLifecycleInvalid(opSignal) || (err && err.name === 'AbortError')) {
        return { ok: false, disposed: true };
      }
      switcherState.error = err instanceof Error ? err.message : String(err || '移除文件夹失败');
      return { ok: false, error: switcherState.error };
    } finally {
      switcherState.busy = false;
      if (!isSwitcherLifecycleInvalid()) renderProjectSwitcherPopover();
    }
  }

  async function copyHandoffPromptSilently() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(CTX_GUARD_HANDOFF_PROMPT);
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function openNewConversationForProject(projectId, opts = {}) {
    const opSignal = switcherLifecycleAbortCtrl.signal;
    if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
    const pid = projectId || 'outside-of-project';
    const shouldCopy = opts.copyHandoff !== undefined ? Boolean(opts.copyHandoff) : switcherState.copyHandoffOnSwitch;
    if (shouldCopy) {
      await copyHandoffPromptSilently();
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
    }
    try {
      if (cachedReduxStore && typeof cachedReduxStore.dispatch === 'function') {
        cachedReduxStore.dispatch({ type: 'newConvoResourceSelector/setMagicWorkspaceSelected', payload: false });
        cachedReduxStore.dispatch({ type: 'newConvoResourceSelector/setPseudoProjectSelected', payload: false });
        cachedReduxStore.dispatch({ type: 'newConvoResourceSelector/setLastSelectedProject', payload: pid });
      }
    } catch (e) {}

    closeProjectSwitcher();
    if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };

    if (cachedRouter && typeof cachedRouter.navigate === 'function') {
      try {
        await Promise.resolve(
          cachedRouter.navigate({
            to: '/',
            search: (prev) => {
              const next = Object.assign({}, prev || {});
              delete next.cascadeId;
              delete next.focused;
              delete next.tab;
              delete next.q;
              delete next.ws;
              delete next.message;
              delete next.sideThread;
              delete next.panel;
              delete next.customizationsLocationId;
              delete next.template;
              next.project = pid;
              return next;
            }
          })
        );
        if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
        return { ok: true, mode: 'router', projectId: pid };
      } catch (e) {
        if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      }
    }

    if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
    const targetUrl = `${window.location.origin}/?project=${encodeURIComponent(pid)}`;
    if (typeof window.location?.assign === 'function') {
      window.location.assign(targetUrl);
    } else if (window.location) {
      window.location.href = targetUrl;
    }
    return { ok: true, mode: 'location', projectId: pid, url: targetUrl };
  }

  async function openFolderAsNewConversation(overridePath = null) {
    if (isSwitcherLifecycleInvalid()) return { ok: false, disposed: true };
    if (switcherState.busy) return { ok: false, reason: 'busy' };
    const opSignal = switcherLifecycleAbortCtrl.signal;
    switcherState.busy = true;
    switcherState.error = '';
    switcherState.notice = '';
    renderProjectSwitcherPopover();

    try {
      const pickedPath = overridePath !== null ? String(overridePath).trim() : await pickLocalFolderPath();
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      if (!pickedPath) return { ok: false, canceled: true };

      // Always fetch a verified, up-to-date project list before matching or creating (never create blindly after a list error)
      const refreshRes = await refreshProjectSwitcherData(false);
      if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
      if (!refreshRes || !refreshRes.ok) {
        switcherState.error = refreshRes?.error || switcherState.error || '读取现有项目列表失败，已取消新建项目';
        return { ok: false, error: switcherState.error };
      }

      const folderUri = pathToFileUri(pickedPath);
      const folderKey = normalizeFolderUriKey(folderUri);

      // Prefer reusing an existing single-folder project (or containing project) before creating a new one
      const exactSingle = switcherState.projects.find(
        (p) => !p.archived && p.folders.length === 1 && p.folders[0].key === folderKey
      );
      const anyContaining =
        exactSingle ||
        switcherState.projects.find((p) => !p.archived && p.folders.some((f) => f.key === folderKey));

      let targetProjectId = anyContaining ? anyContaining.id : '';
      let created = false;
      if (!targetProjectId) {
        const baseName = basenameFromUriOrPath(pickedPath) || fileUriToDisplayPath(folderUri) || '工作项目';
        let uniqueName = baseName;
        const usedNames = new Set(switcherState.projects.map((p) => p.name));
        let suffix = 2;
        while (usedNames.has(uniqueName) && suffix < 50) {
          uniqueName = `${baseName} (${suffix++})`;
        }
        targetProjectId = generateProjectId();
        await callLanguageServerRpc(
          'CreateProject',
          {
            project: {
              id: targetProjectId,
              name: uniqueName,
              projectResources: {
                resources: [{ folderUri }]
              },
              isWorkspaceOnly: false
            }
          },
          opSignal
        );
        if (isSwitcherLifecycleInvalid(opSignal)) return { ok: false, disposed: true };
        created = true;
      }

      const navRes = await openNewConversationForProject(targetProjectId);
      if (!navRes || !navRes.ok) return navRes || { ok: false };
      return Object.assign({ ok: true, created, folderUri, projectId: targetProjectId }, navRes);
    } catch (err) {
      if (isSwitcherLifecycleInvalid(opSignal) || (err && err.name === 'AbortError')) {
        return { ok: false, disposed: true };
      }
      switcherState.error = err instanceof Error ? err.message : String(err || '选文件夹新开会话失败');
      return { ok: false, error: switcherState.error };
    } finally {
      switcherState.busy = false;
      if (!isSwitcherLifecycleInvalid() && switcherOpen) renderProjectSwitcherPopover();
    }
  }

  function findProjectSwitcherMountPoint() {
    if (!document.querySelectorAll) return null;
    // 1. Primary: beside the top-left titlebar breadcrumb <nav> inside .agy-layout-vars
    const navCandidates = document.querySelectorAll('.agy-layout-vars nav, nav');
    for (const nav of navCandidates) {
      if (!nav.parentElement) continue;
      if (nav.closest && (nav.closest('[role="dialog"]') || nav.closest('[data-testid="agent-input-box"]'))) continue;
      const hasBreadcrumbList = Boolean(nav.querySelector && nav.querySelector('ol'));
      const inTitlebar = Boolean(nav.closest && nav.closest('.agy-layout-vars'));
      if (!hasBreadcrumbList && !inTitlebar) continue;
      if (nav.offsetWidth <= 0 && nav.offsetHeight <= 0) continue;
      return {
        mode: 'after-nav',
        parent: nav.parentElement,
        refNode: nav.nextElementSibling
      };
    }

    // 2. Secondary: blank new-conversation view with .agy-layout-vars top bar
    const bars = document.querySelectorAll('.agy-layout-vars');
    for (const bar of bars) {
      if (bar.closest && (bar.closest('[role="dialog"]') || bar.closest('[data-testid="agent-input-box"]'))) continue;
      if (bar.offsetWidth <= 0 && bar.offsetHeight <= 0) continue;
      return {
        mode: 'append-titlebar',
        parent: bar,
        refNode: null
      };
    }
    return null;
  }

  function updateProjectSwitcherButtonLabel() {
    if (!switcherBtnEl) return;
    const curProj = switcherState.projects.find((p) => p.id === switcherState.currentProjectId);
    const titleTip = curProj
      ? `当前项目：${curProj.name}${curProj.folders.length > 0 ? '\n' + curProj.folders.map((f) => f.displayPath).join('\n') : ''}`
      : '切换当前会话所属项目或管理工作文件夹';
    switcherBtnEl.setAttribute('title', titleTip);
    switcherBtnEl.setAttribute('aria-expanded', switcherOpen ? 'true' : 'false');
  }

  function ensureProjectSwitcherMounted() {
    if (disposed || !globalPrefs.enabled || globalPrefs.bossMode) {
      if (switcherBtnEl) switcherBtnEl.remove();
      switcherBtnEl = null;
      return null;
    }

    const mount = findProjectSwitcherMountPoint();
    if (!mount || !mount.parent) {
      return null;
    }

    if (!switcherBtnEl) {
      const existing = document.getElementById('agy-project-switcher-btn');
      if (existing) existing.remove();
      switcherBtnEl = document.createElement('button');
      switcherBtnEl.id = 'agy-project-switcher-btn';
      switcherBtnEl.type = 'button';
      switcherBtnEl.setAttribute('aria-haspopup', 'dialog');
      switcherBtnEl.setAttribute('aria-expanded', 'false');
      switcherBtnEl.setAttribute('title', '切换工作项目或管理工作文件夹');
      switcherBtnEl.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7z"/></svg>' +
        '<span class="agy-ps-label">切换项目</span>' +
        '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg>';
      switcherBtnEl.addEventListener('click', (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        if (switcherOpen) {
          closeProjectSwitcher();
        } else {
          openProjectSwitcher();
        }
      });
    }

    if (switcherBtnEl.parentElement !== mount.parent) {
      if (mount.refNode && mount.refNode !== switcherBtnEl && mount.refNode.parentElement === mount.parent) {
        mount.parent.insertBefore(switcherBtnEl, mount.refNode);
      } else {
        mount.parent.appendChild(switcherBtnEl);
      }
    }
    updateProjectSwitcherButtonLabel();
    return switcherBtnEl;
  }

  function ensureProjectSwitcherPopoverHost() {
    if (switcherPopoverHost && switcherPopoverShadow) return;
    const stale = document.getElementById('agy-project-switcher-popover');
    if (stale) stale.remove();

    switcherPopoverHost = document.createElement('div');
    switcherPopoverHost.id = 'agy-project-switcher-popover';
    switcherPopoverHost.style.position = 'fixed';
    switcherPopoverHost.style.zIndex = '99999';
    switcherPopoverHost.style.display = 'none';
    switcherPopoverShadow = switcherPopoverHost.attachShadow({ mode: 'open' });
    switcherPopoverShadow.innerHTML = `
      <style>
        :host {
          all: initial;
          display: block;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
          font-size: 12px;
          color: #18181b;
        }
        .ps-panel {
          display: flex;
          flex-direction: column;
          background: #ffffff;
          color: #18181b;
          border: 1px solid #e4e4e7;
          border-radius: 12px;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
          overflow: hidden;
        }
        .ps-panel.dark {
          background: #1c1c20;
          color: #f4f4f5;
          border-color: rgba(255, 255, 255, 0.12);
          box-shadow: 0 16px 36px rgba(0, 0, 0, 0.45);
        }
        .ps-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 10px 12px;
          border-bottom: 1px solid #f0f0f2;
        }
        .ps-panel.dark .ps-head {
          border-bottom-color: rgba(255, 255, 255, 0.08);
        }
        .ps-head-info {
          min-width: 0;
          flex: 1;
        }
        .ps-head-title {
          font-size: 12.5px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .ps-head-sub {
          font-size: 11px;
          color: #71717a;
          margin-top: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .ps-panel.dark .ps-head-sub {
          color: #a1a1aa;
        }
        .ps-head-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .ps-body {
          display: flex;
          flex-direction: column;
          gap: 10px;
          padding: 10px 12px;
          overflow-y: auto;
        }
        .ps-banner {
          display: none;
          padding: 6px 8px;
          border-radius: 6px;
          font-size: 11.5px;
          line-height: 1.4;
        }
        .ps-banner.ok {
          display: block;
          background: #ecfdf5;
          color: #065f46;
          border: 1px solid #a7f3d0;
        }
        .ps-panel.dark .ps-banner.ok {
          background: rgba(16, 185, 129, 0.14);
          color: #6ee7b7;
          border-color: rgba(16, 185, 129, 0.32);
        }
        .ps-banner.error {
          display: block;
          background: #fef2f2;
          color: #b91c1c;
          border: 1px solid #fecaca;
        }
        .ps-panel.dark .ps-banner.error {
          background: rgba(239, 68, 68, 0.16);
          color: #fca5a5;
          border-color: rgba(239, 68, 68, 0.35);
        }
        .ps-section {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .ps-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11px;
          font-weight: 600;
          color: #71717a;
        }
        .ps-panel.dark .ps-section-head {
          color: #a1a1aa;
        }
        .ps-folder-list, .ps-proj-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .ps-folder-row, .ps-proj-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 6px 8px;
          border-radius: 8px;
          background: #fafafa;
          border: 1px solid #f0f0f2;
        }
        .ps-panel.dark .ps-folder-row, .ps-panel.dark .ps-proj-row {
          background: rgba(255, 255, 255, 0.04);
          border-color: rgba(255, 255, 255, 0.07);
        }
        .ps-proj-row.current {
          background: #eff6ff;
          border-color: #bfdbfe;
        }
        .ps-panel.dark .ps-proj-row.current {
          background: rgba(59, 130, 246, 0.14);
          border-color: rgba(96, 165, 250, 0.32);
        }
        .ps-folder-path {
          font-family: "JetBrains Mono", "SF Mono", "Consolas", monospace;
          font-size: 11px;
          color: #3f3f46;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          min-width: 0;
          flex: 1;
        }
        .ps-panel.dark .ps-folder-path {
          color: #d4d4d8;
        }
        .ps-proj-meta {
          min-width: 0;
          flex: 1;
        }
        .ps-proj-name {
          display: flex;
          align-items: center;
          gap: 5px;
          min-width: 0;
        }
        .ps-proj-title {
          font-size: 12px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .ps-proj-path {
          font-family: "JetBrains Mono", "SF Mono", "Consolas", monospace;
          font-size: 10.5px;
          color: #71717a;
          margin-top: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .ps-panel.dark .ps-proj-path {
          color: #a1a1aa;
        }
        .ps-badge {
          font-size: 10px;
          font-weight: 600;
          padding: 1px 5px;
          border-radius: 999px;
          background: #2563eb;
          color: #ffffff;
          flex-shrink: 0;
        }
        .ps-row-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .ps-mini-btn {
          appearance: none;
          border: 1px solid #d4d4d8;
          background: #ffffff;
          color: #27272a;
          border-radius: 6px;
          padding: 3px 7px;
          font-size: 11px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          font-family: inherit;
        }
        .ps-mini-btn:hover:not(:disabled) {
          background: #f4f4f5;
        }
        .ps-panel.dark .ps-mini-btn {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.16);
          color: #e4e4e7;
        }
        .ps-panel.dark .ps-mini-btn:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.14);
        }
        .ps-mini-btn.primary {
          border-color: #2563eb;
          background: #2563eb;
          color: #ffffff;
        }
        .ps-mini-btn.primary:hover:not(:disabled) {
          background: #1d4ed8;
        }
        .ps-mini-btn.danger:hover:not(:disabled) {
          border-color: #ef4444;
          color: #dc2626;
        }
        .ps-mini-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .ps-quick-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 7px 8px;
          border-radius: 8px;
          background: #f4f4f5;
        }
        .ps-panel.dark .ps-quick-bar {
          background: rgba(255, 255, 255, 0.06);
        }
        .ps-check {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 11px;
          color: #52525b;
          cursor: pointer;
          user-select: none;
        }
        .ps-panel.dark .ps-check {
          color: #a1a1aa;
        }
        .ps-search {
          width: 100%;
          box-sizing: border-box;
          padding: 6px 8px;
          border-radius: 7px;
          border: 1px solid #d4d4d8;
          background: #ffffff;
          color: #18181b;
          font-size: 12px;
          outline: none;
          font-family: inherit;
        }
        .ps-panel.dark .ps-search {
          background: #141418;
          border-color: rgba(255, 255, 255, 0.16);
          color: #f4f4f5;
        }
        .ps-empty-inline {
          font-size: 11.5px;
          color: #71717a;
          padding: 4px 2px;
          line-height: 1.45;
        }
        .ps-panel.dark .ps-empty-inline {
          color: #a1a1aa;
        }
        .ps-foot {
          padding: 7px 12px;
          border-top: 1px solid #f0f0f2;
          font-size: 10.5px;
          line-height: 1.45;
          color: #71717a;
          background: #fafafa;
        }
        .ps-panel.dark .ps-foot {
          border-top-color: rgba(255, 255, 255, 0.08);
          background: rgba(255, 255, 255, 0.02);
          color: #a1a1aa;
        }
      </style>
      <div id="ps-panel" class="ps-panel">
        <div class="ps-head">
          <div class="ps-head-info">
            <div class="ps-head-title">工作项目与文件夹切换</div>
            <div id="ps-head-sub" class="ps-head-sub">当前归属：未归属项目</div>
          </div>
          <div id="ps-head-actions" class="ps-head-actions"></div>
        </div>
        <div class="ps-body">
          <div id="ps-banner" class="ps-banner"></div>
          <div id="ps-folders-sec" class="ps-section"></div>
          <div class="ps-quick-bar">
            <button id="ps-pick-folder-btn" type="button" class="ps-mini-btn primary" data-action="pick-folder-new-convo">选任意本地文件夹新开会话</button>
            <label class="ps-check">
              <input id="ps-copy-handoff" type="checkbox" />
              <span>同时复制交接词</span>
            </label>
          </div>
          <div class="ps-section">
            <div class="ps-section-head"><span id="ps-proj-count">全部工作项目 (0)</span></div>
            <input id="ps-search" class="ps-search" type="text" placeholder="搜索项目名称或文件夹路径…" />
            <div id="ps-proj-list" class="ps-proj-list"></div>
          </div>
        </div>
        <div class="ps-foot">归入项目会立即调整侧栏分组；若要切换智能体的命令工作目录，请点对应项目的「新开会话」或直接选新文件夹新开。</div>
      </div>
    `;

    const panel = switcherPopoverShadow.getElementById('ps-panel');
    if (panel) {
      panel.addEventListener('keydown', (e) => {
        if (e && e.key !== 'Escape' && e.code !== 'Escape' && typeof e.stopPropagation === 'function') {
          e.stopPropagation();
        }
      });
      panel.addEventListener('click', (e) => {
        const target = e && e.target;
        const btn = target && typeof target.closest === 'function' ? target.closest('button[data-action]') : null;
        if (!btn) return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        const act = btn.getAttribute('data-action');
        const pid = btn.getAttribute('data-proj-id') || '';
        const resIdx = Number(btn.getAttribute('data-res-idx'));
        const folderUri = btn.getAttribute('data-folder-uri') || null;
        if (act === 'close') {
          closeProjectSwitcher();
        } else if (act === 'refresh') {
          refreshProjectSwitcherData(true);
        } else if (act === 'move-outside') {
          moveConversationToProject('outside-of-project');
        } else if (act === 'move-project' && pid) {
          moveConversationToProject(pid);
        } else if (act === 'new-convo-project' && pid) {
          openNewConversationForProject(pid);
        } else if (act === 'add-folder' && pid) {
          addFolderToProject(pid);
        } else if (act === 'replace-folder' && pid && Number.isInteger(resIdx)) {
          replaceFolderInProject(pid, resIdx, null, folderUri);
        } else if (act === 'remove-folder' && pid && Number.isInteger(resIdx)) {
          removeFolderFromProject(pid, resIdx, folderUri);
        } else if (act === 'pick-folder-new-convo') {
          openFolderAsNewConversation();
        }
      });
    }

    const copyChk = switcherPopoverShadow.getElementById('ps-copy-handoff');
    if (copyChk) {
      copyChk.addEventListener('change', () => {
        switcherState.copyHandoffOnSwitch = Boolean(copyChk.checked);
      });
    }

    const searchInput = switcherPopoverShadow.getElementById('ps-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        switcherState.searchQuery = String(searchInput.value || '');
        renderProjectSwitcherPopover();
      });
    }

    document.body.appendChild(switcherPopoverHost);
  }

  function repositionProjectSwitcherPopover() {
    if (!switcherOpen || !switcherPopoverHost) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const panelW = Math.min(392, Math.max(280, vw - 24));
    let left = 16;
    let top = 44;

    if (switcherBtnEl && typeof switcherBtnEl.getBoundingClientRect === 'function') {
      const r = switcherBtnEl.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        left = r.left;
        top = r.bottom + 6;
      }
    }
    left = Math.max(12, Math.min(Math.round(left), Math.max(12, vw - panelW - 12)));
    top = Math.max(12, Math.min(Math.round(top), Math.max(12, vh - 240)));
    const maxH = Math.max(220, Math.min(560, vh - top - 14));

    switcherPopoverHost.style.left = `${left}px`;
    switcherPopoverHost.style.top = `${top}px`;
    switcherPopoverHost.style.width = `${panelW}px`;
    const panel = switcherPopoverShadow && switcherPopoverShadow.getElementById('ps-panel');
    if (panel) {
      panel.style.maxHeight = `${maxH}px`;
    }
  }

  function onProjectSwitcherDocMouseDown(e) {
    if (!switcherOpen || switcherState.busy) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const target = e && e.target;
    if (
      (switcherPopoverHost && (path.includes(switcherPopoverHost) || switcherPopoverHost.contains(target))) ||
      (switcherBtnEl && (path.includes(switcherBtnEl) || switcherBtnEl.contains(target)))
    ) {
      return;
    }
    closeProjectSwitcher();
  }

  function onProjectSwitcherKeyDown(e) {
    if (!switcherOpen) return;
    if (e && (e.key === 'Escape' || e.code === 'Escape')) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      closeProjectSwitcher();
    }
  }

  function bindProjectSwitcherDocListeners() {
    if (switcherDocListenersBound) return;
    switcherDocListenersBound = true;
    document.addEventListener('mousedown', onProjectSwitcherDocMouseDown, true);
    window.addEventListener('keydown', onProjectSwitcherKeyDown, true);
  }

  function unbindProjectSwitcherDocListeners() {
    if (!switcherDocListenersBound) return;
    switcherDocListenersBound = false;
    document.removeEventListener('mousedown', onProjectSwitcherDocMouseDown, true);
    window.removeEventListener('keydown', onProjectSwitcherKeyDown, true);
  }

  function openProjectSwitcher() {
    if (disposed || !globalPrefs.enabled) return;
    ensureProjectSwitcherMounted();
    ensureProjectSwitcherPopoverHost();
    const nextCid = getActiveConversationId();
    if (nextCid !== switcherState.activeCascadeId) {
      switcherState.searchQuery = '';
      const searchInput = switcherPopoverShadow && switcherPopoverShadow.getElementById('ps-search');
      if (searchInput) searchInput.value = '';
    }
    switcherOpen = true;
    switcherState.error = '';
    switcherState.notice = '';
    bindProjectSwitcherDocListeners();
    updateProjectSwitcherButtonLabel();
    renderProjectSwitcherPopover();
    switcherPopoverHost.style.display = 'block';
    repositionProjectSwitcherPopover();
    refreshProjectSwitcherData(true);
  }

  function closeProjectSwitcher() {
    switcherOpen = false;
    if (switcherAbortCtrl) {
      try {
        switcherAbortCtrl.abort();
      } catch (e) {}
      switcherAbortCtrl = null;
    }
    unbindProjectSwitcherDocListeners();
    if (switcherPopoverHost) {
      switcherPopoverHost.style.display = 'none';
    }
    updateProjectSwitcherButtonLabel();
  }

  function renderProjectSwitcherPopover() {
    if (!switcherPopoverShadow || !switcherOpen) return;
    const isLight = detectHostLightMode();
    const panel = switcherPopoverShadow.getElementById('ps-panel');
    if (panel) {
      panel.classList.toggle('dark', !isLight);
    }

    const cid = switcherState.activeCascadeId || getActiveConversationId();
    const curProj = switcherState.projects.find((p) => p.id === switcherState.currentProjectId) || null;
    const q = switcherState.searchQuery.trim().toLowerCase();
    const visibleProjects = switcherState.projects.filter((p) => {
      if (!q) return true;
      if (String(p.name || '').toLowerCase().includes(q)) return true;
      return p.folders.some((f) => String(f.displayPath || '').toLowerCase().includes(q));
    });

    const disabledAttr = switcherState.busy ? 'disabled' : '';

    const headSub = switcherPopoverShadow.getElementById('ps-head-sub');
    if (headSub) {
      headSub.textContent = `当前归属：${curProj ? curProj.name : '未归属项目'}`;
    }
    const headActions = switcherPopoverShadow.getElementById('ps-head-actions');
    if (headActions) {
      headActions.innerHTML =
        (cid && curProj ? `<button type="button" class="ps-mini-btn" data-action="move-outside" ${disabledAttr}>移出项目</button>` : '') +
        `<button type="button" class="ps-mini-btn" data-action="refresh" ${disabledAttr}>刷新</button>` +
        `<button type="button" class="ps-mini-btn" data-action="close">关闭</button>`;
    }

    const bannerEl = switcherPopoverShadow.getElementById('ps-banner');
    if (bannerEl) {
      if (switcherState.error) {
        bannerEl.className = 'ps-banner error';
        bannerEl.textContent = switcherState.error;
      } else if (switcherState.notice) {
        bannerEl.className = 'ps-banner ok';
        bannerEl.textContent = switcherState.notice;
      } else {
        bannerEl.className = 'ps-banner';
        bannerEl.textContent = '';
      }
    }

    const foldersSec = switcherPopoverShadow.getElementById('ps-folders-sec');
    if (foldersSec) {
      if (curProj) {
        const folderRows =
          curProj.folders.length > 0
            ? curProj.folders
                .map(
                  (f) => `
                <div class="ps-folder-row">
                  <span class="ps-folder-path" title="${escapeHtml(f.displayPath)}">${escapeHtml(f.displayPath)}</span>
                  <div class="ps-row-actions">
                    <button type="button" class="ps-mini-btn" data-action="replace-folder" data-proj-id="${escapeHtml(curProj.id)}" data-res-idx="${f.resourceIndex}" data-folder-uri="${escapeHtml(f.uri)}" ${disabledAttr}>更换</button>
                    <button type="button" class="ps-mini-btn danger" data-action="remove-folder" data-proj-id="${escapeHtml(curProj.id)}" data-res-idx="${f.resourceIndex}" data-folder-uri="${escapeHtml(f.uri)}" ${disabledAttr}>移除</button>
                  </div>
                </div>`
                )
                .join('')
            : '<div class="ps-empty-inline">该项目尚未绑定本地工作文件夹</div>';
        foldersSec.innerHTML = `
          <div class="ps-section-head">
            <span>当前项目工作文件夹</span>
            <button type="button" class="ps-mini-btn primary" data-action="add-folder" data-proj-id="${escapeHtml(curProj.id)}" ${disabledAttr}>+ 添加文件夹</button>
          </div>
          <div class="ps-folder-list">${folderRows}</div>
        `;
      } else {
        foldersSec.innerHTML = `
          <div class="ps-section-head"><span>当前工作目录</span></div>
          <div class="ps-empty-inline">当前会话未归属具体项目，可将它归入下方已有项目，或直接选取新文件夹开启会话。</div>
        `;
      }
    }

    const pickBtn = switcherPopoverShadow.getElementById('ps-pick-folder-btn');
    if (pickBtn) {
      pickBtn.disabled = Boolean(switcherState.busy);
    }
    const copyChk = switcherPopoverShadow.getElementById('ps-copy-handoff');
    if (copyChk) {
      copyChk.checked = Boolean(switcherState.copyHandoffOnSwitch);
    }

    const projCount = switcherPopoverShadow.getElementById('ps-proj-count');
    if (projCount) {
      projCount.textContent = `全部工作项目 (${visibleProjects.length})`;
    }

    const projList = switcherPopoverShadow.getElementById('ps-proj-list');
    if (projList) {
      projList.innerHTML = switcherState.loading
        ? '<div class="ps-empty-inline">正在读取工作项目列表…</div>'
        : visibleProjects.length === 0
          ? '<div class="ps-empty-inline">没有匹配的工作项目</div>'
          : visibleProjects
              .map((p) => {
                const isCurrent = Boolean(switcherState.currentProjectId && p.id === switcherState.currentProjectId);
                const primaryPath = p.folders[0]?.displayPath || '未绑定本地文件夹';
                const extraCount = p.folders.length > 1 ? ` (+${p.folders.length - 1})` : '';
                const moveBtn =
                  cid && !isCurrent
                    ? `<button type="button" class="ps-mini-btn" data-action="move-project" data-proj-id="${escapeHtml(p.id)}" ${disabledAttr}>归入此项</button>`
                    : '';
                return `
                  <div class="ps-proj-row ${isCurrent ? 'current' : ''}">
                    <div class="ps-proj-meta">
                      <div class="ps-proj-name">
                        <span class="ps-proj-title" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
                        ${isCurrent ? '<span class="ps-badge">当前</span>' : ''}
                      </div>
                      <div class="ps-proj-path" title="${escapeHtml(primaryPath)}">${escapeHtml(primaryPath + extraCount)}</div>
                    </div>
                    <div class="ps-row-actions">
                      ${moveBtn}
                      <button type="button" class="ps-mini-btn primary" data-action="new-convo-project" data-proj-id="${escapeHtml(p.id)}" ${disabledAttr}>新开会话</button>
                    </div>
                  </div>
                `;
              })
              .join('');
    }

    repositionProjectSwitcherPopover();
  }

  // ---------------------------------------------------------------------------
  // 9. Consumer Suspension (Mode C) & Non-Self-Triggering Observers
  // ---------------------------------------------------------------------------
  let mutObserver = null;
  let ringTimer = null;
  let locThrottleTimer = null;

  function removeLegacyFloatingHosts() {
    const el = document.getElementById('agy-hud-host');
    if (el) el.remove();
  }

  function suspendAllActiveConsumers() {
    consumersActive = false;
    try {
      switcherLifecycleAbortCtrl.abort();
    } catch (e) {}
    switcherLifecycleAbortCtrl = new AbortController();
    closeProjectSwitcher();
    if (activeMetadataAbortCtrl) {
      try {
        activeMetadataAbortCtrl.abort();
      } catch (e) {}
      activeMetadataAbortCtrl = null;
    }
    if (activeLlmSummaryAbortCtrl) {
      try {
        activeLlmSummaryAbortCtrl.abort();
      } catch (e) {}
      activeLlmSummaryAbortCtrl = null;
    }
    for (const rec of wakeupWatchdogByConvo.values()) {
      if (rec && rec.abortCtrl) {
        try {
          rec.abortCtrl.abort();
        } catch (e) {}
        rec.abortCtrl = null;
      }
      if (rec) rec.rpcInFlight = false;
    }
    llmSummaryInFlight = false;
    if (ringTimer) {
      clearInterval(ringTimer);
      ringTimer = null;
    }
    if (locThrottleTimer) {
      clearTimeout(locThrottleTimer);
      locThrottleTimer = null;
    }
    if (trailingFetchTimer) {
      clearTimeout(trailingFetchTimer);
      trailingFetchTimer = null;
    }
    if (mutObserver) {
      mutObserver.disconnect();
      mutObserver = null;
    }
    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('mousedown', onDocumentMouseDownForRing, true);
    document.removeEventListener('compositionstart', onCompositionStart, true);
    document.removeEventListener('compositionend', onCompositionEnd, true);
    composerComposing = false;
    if (ctxGuardResetTimer) {
      clearTimeout(ctxGuardResetTimer);
      ctxGuardResetTimer = null;
    }
    ctxRingHovered = false;
    ctxRingPinned = false;

    document.documentElement.removeAttribute('data-agy-widescreen');
    restoreNativeTitleBarOverlay();
    removeLegacyFloatingHosts();

    for (const id of [
      'agy-enhance-scoped-style',
      'agy-ctx-ring-pill',
      'agy-ctx-guard',
      'agy-mission-hud-host',
      'agy-project-switcher-btn',
      'agy-project-switcher-popover',
      'agy-settings-lang-row',
      'agy-settings-wide-row'
    ]) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    ctxRingPill = null;
    ctxGuardEl = null;
    ctxGuardTextEl = null;
    ctxGuardBtnEl = null;
    missionHudHost = null;
    missionHudShadow = null;
    missionHudRefs = {};
    switcherBtnEl = null;
    switcherPopoverHost = null;
    switcherPopoverShadow = null;
    cachedReduxStore = null;
    cachedRouter = null;
    cachedProjectMgmtService = null;
  }

  function ensureActiveConsumersMounted() {
    if (disposed || !globalPrefs.enabled) return;
    removeLegacyFloatingHosts();
    if (!consumersActive) {
      consumersActive = true;
      window.addEventListener('resize', onWindowResize, { passive: true });
      document.addEventListener('visibilitychange', onVisibilityChange);
      document.addEventListener('mousedown', onDocumentMouseDownForRing, true);
      document.addEventListener('compositionstart', onCompositionStart, true);
      document.addEventListener('compositionend', onCompositionEnd, true);

      ringTimer = setInterval(() => {
        if (disposed || !globalPrefs.enabled || document.hidden) return;
        ensureProjectSwitcherMounted();
        updateFloatingContextRing();
        updateContextGuardChip();
        pollLiveAgentState();
      }, 600);

      mutObserver = new MutationObserver((mutations) => {
        if (disposed || !globalPrefs.enabled) return;
        let hasExternalMutation = false;
        for (const m of mutations) {
          const t = m.target;
          const el = t.nodeType === Node.ELEMENT_NODE ? t : t.parentElement;
          // Strictly filter out our own #agy-* host/ring/switcher updates so timers never self-trigger mutObserver!
          if (el && ((el.id && el.id.startsWith('agy-')) || (el.closest && el.closest('[id^="agy-"]')))) {
            continue;
          }
          if (m.type === 'childList' && m.addedNodes && m.addedNodes.length > 0) {
            let anyNonSelfAdded = false;
            for (const added of m.addedNodes) {
              if (!added) continue;
              if (added.nodeType === Node.ELEMENT_NODE && added.id && added.id.startsWith('agy-')) continue;
              anyNonSelfAdded = true;
            }
            if (!anyNonSelfAdded) continue;
          }
          hasExternalMutation = true;
        }
        if (!hasExternalMutation) return;

        if (!locThrottleTimer) {
          locThrottleTimer = setTimeout(() => {
            locThrottleTimer = null;
            if (!disposed && globalPrefs.enabled) {
              sanitizeWorkspaceAndGoogleCorpClutter();
              hideWorkspaceDropdownClutter(document.body);
              ensureProjectSwitcherMounted();
              pollLiveAgentState();
              scheduleTokenMetadataRefresh(false);
            }
          }, 80);
        }
      });

      mutObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }

  function applyAllStates() {
    if (disposed) return;

    globalPrefs.theme = 'native';

    if (!globalPrefs.enabled) {
      suspendAllActiveConsumers();
      return;
    }

    ensureActiveConsumersMounted();
    ensureScopedThemeStyle();
    sanitizeWorkspaceAndGoogleCorpClutter();
    hideWorkspaceDropdownClutter(document.body);
    restoreNativeTitleBarOverlay();

    document.documentElement.removeAttribute('data-agy-widescreen');

    // Clean any legacy language row if upgrading live from older loader
    for (const staleId of ['agy-settings-lang-row', 'agy-settings-wide-row']) {
      const staleEl = document.getElementById(staleId);
      if (staleEl) staleEl.remove();
    }

    if (globalPrefs.bossMode) {
      closeProjectSwitcher();
      if (switcherBtnEl) switcherBtnEl.remove();
      switcherBtnEl = null;
      hideMissionHud();
    } else {
      ensureProjectSwitcherMounted();
      enhanceConversationStreamDOM();
      updateMissionHud();
    }
    scheduleTokenMetadataRefresh(false);
    updateFloatingContextRing();
    updateContextGuardChip();
  }

  function onVisibilityChange() {
    if (!document.hidden && globalPrefs.enabled) {
      ensureProjectSwitcherMounted();
      scheduleTokenMetadataRefresh(false);
      updateFloatingContextRing();
      updateContextGuardChip();
      updateMissionHud();
    }
  }

  function onWindowResize() {
    if (!disposed && globalPrefs.enabled) {
      ensureProjectSwitcherMounted();
      repositionProjectSwitcherPopover();
      updateFloatingContextRing();
      updateContextGuardChip();
      updateMissionHud();
    }
  }

  let unsubscribeBridgePrefs = null;

  function setupTopLevelListeners() {
    if (bridge && typeof bridge.onPreferencesChanged === 'function') {
      unsubscribeBridgePrefs = bridge.onPreferencesChanged((payload) => {
        if (disposed || !payload) return;
        if (typeof payload.lsGeneration === 'number' && payload.lsGeneration !== currentLsGeneration) {
          currentLsGeneration = payload.lsGeneration;
        }
        if (typeof payload.revision === 'number' && payload.revision > localRevision) {
          localRevision = payload.revision;
          if (payload.global) {
            Object.assign(globalPrefs, payload.global);
            applyAllStates();
          }
        }
      });
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    suspendAllActiveConsumers();

    if (typeof unsubscribeBridgePrefs === 'function') {
      try {
        unsubscribeBridgePrefs();
      } catch (e) {}
      unsubscribeBridgePrefs = null;
    }

    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    removeLegacyFloatingHosts();
  }

  async function init() {
    if (!document.body) {
      await new Promise((resolve) => {
        window.addEventListener('DOMContentLoaded', resolve, { once: true });
      });
    }
    if (disposed) return { status: 'disposed', version: VERSION, instanceId };

    await runOneTimeLegacyFlagsReset();
    loadLocalFallbackPrefs();

    if (bridge && typeof bridge.getPreferences === 'function') {
      try {
        const snap = await bridge.getPreferences();
        if (snap && !disposed) {
          if (typeof snap.revision === 'number') localRevision = snap.revision;
          if (typeof snap.lsGeneration === 'number') currentLsGeneration = snap.lsGeneration;
          if (snap.global) Object.assign(globalPrefs, snap.global);
        }
      } catch (e) {}
    }

    if (disposed) return { status: 'disposed', version: VERSION, instanceId };

    removeLegacyFloatingHosts();
    setupTopLevelListeners();
    applyAllStates();
    if (globalPrefs.enabled) {
      scheduleTokenMetadataRefresh(true);
    }

    const readyReceipt = { status: 'ready', version: VERSION, instanceId };
    if (globalThis.__AGY_V3__) {
      globalThis.__AGY_V3__.status = 'ready';
      globalThis.__AGY_V3__.ready = readyReceipt;
    }
    return readyReceipt;
  }

  const initPromise = init();

  globalThis.__AGY_V3__ = {
    status: 'initializing',
    version: VERSION,
    instanceId,
    ready: null,
    readyPromise: initPromise,
    isDisposed: () => disposed,
    getAgentState: () => realAgentState,
    getWakeupWatchdogState: () =>
      Object.fromEntries(
        Array.from(wakeupWatchdogByConvo.entries()).map(([k, v]) => [
          k,
          {
            ...v,
            activeBgIds: v?.activeBgIds instanceof Set ? [...v.activeBgIds] : [],
            finishedBgIds: Array.isArray(v?.finishedBgIds) ? [...v.finishedBgIds] : []
          }
        ])
      ),
    projectSwitcher: {
      open: openProjectSwitcher,
      close: closeProjectSwitcher,
      refresh: refreshProjectSwitcherData,
      isOpen: () => switcherOpen,
      getState: () => ({
        loading: switcherState.loading,
        busy: switcherState.busy,
        error: switcherState.error,
        notice: switcherState.notice,
        searchQuery: switcherState.searchQuery,
        copyHandoffOnSwitch: switcherState.copyHandoffOnSwitch,
        activeCascadeId: switcherState.activeCascadeId,
        currentProjectId: switcherState.currentProjectId,
        projects: switcherState.projects.map((p) => ({
          id: p.id,
          name: p.name,
          archived: p.archived,
          folders: p.folders.map((f) => Object.assign({}, f))
        }))
      }),
      moveConversationToProject,
      addFolderToProject,
      replaceFolderInProject,
      removeFolderFromProject,
      openNewConversationForProject,
      openFolderAsNewConversation,
      pathToFileUri,
      fileUriToDisplayPath,
      normalizeFolderUriKey
    },
    dispose
  };
  window.__AGY_ENHANCE_CLEANUP__ = dispose;
})();
