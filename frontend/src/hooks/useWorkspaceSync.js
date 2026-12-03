import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  fetchConfig,
  fetchModels,
  fetchVaultTree,
  fetchVaultStatus,
  fetchContextTokens,
  saveVaultSettings,
  saveFileContent,
  createVaultFile,
  createVaultFolder,
  renameVaultItem,
  moveVaultItem,
  copyVaultItem,
  deleteVaultItem,
  canonizeVaultItem,
  startGeneration,
  cancelGeneration,
  showErrorToast,
  showToast,
} from '../api/client';
import {
  buildDefaultActiveFiles,
  findNodeDeep,
  sanitizeActiveFiles,
  updateNodeContentDeep,
  collectFolderIds,
  resolveOptionsList,
  estimateTextTokens,
  serializeChatMessages,
  resolveRootModeFromSection,
  resolveModeContext,
} from '../utils/workspaceUtils.js';

const readInitialPendingJobs = (storageKey) => {
  try {
    const raw = sessionStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Инкапсулирует состояние воркспейса, API-синхронизацию, автосохранение, поллинг и URL-навигацию.
 */
export const useWorkspaceSync = ({ vaultName, urlSection, urlFile, onRouteSync }) => {
  const [config, setConfig] = useState(null);
  const [treeData, setTreeData] = useState({});
  const [collapsedFolders, setCollapsedFolders] = useState([]);
  const collapsedSet = useMemo(() => new Set(collapsedFolders), [collapsedFolders]);
  const [diskQuota, setDiskQuota] = useState({ usedMB: 0, totalMB: 10 });
  const [inputParams, setInputParams] = useState({ apiKey: '', agenda: '' });
  const [promptText, setPromptText] = useState('');
  const [activeCtx, setActiveCtx] = useState({ rootModeKey: '', activeModeKey: '', activeFiles: {} });

  const jobsStorageKey = `stheno_jobs_${vaultName}`;
  const initialPendingJobs = useMemo(() => readInitialPendingJobs(jobsStorageKey), [jobsStorageKey]);

  const [activeGenerations, setActiveGenerations] = useState({});
  const [generatingFileId, setGeneratingFileId] = useState('');
  const [pendingJobs, setPendingJobs] = useState(initialPendingJobs);
  const pendingJobsRef = useRef(initialPendingJobs);
  // Словарь оптимистичных пузырей по chatId, чтобы параллельные чаты не затирали друг друга
  const [optimisticChats, setOptimisticChats] = useState({});
  const [userId, setUserId] = useState(null);
  const [rememberKey, setRememberKey] = useState(false);
  const [isApiKeyError, setIsApiKeyError] = useState(false);
  const [contextBase, setContextBase] = useState({
    staticTokens: 0,
    currentFileTokens: 0,
    currentRawTokens: 0,
    hasActiveContext: false,
    usesCurrent: false,
    usesFocus: false,
  });
  const [liveFileDraft, setLiveFileDraft] = useState(null);
  const contextReqIdRef = useRef(0);

  const saveTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const settingsSaveTimerRef = useRef(null);
  const lastSavedSettingsRef = useRef('');
  const skipNextDropRefreshRef = useRef(false);
  const keyDebounceRef = useRef(null);
  const lastCheckedKeyRef = useRef('');
  const apiKeyRef = useRef('');
  apiKeyRef.current = inputParams.apiKey || '';

  const configRef = useRef(null);
  configRef.current = config;
  const treeRef = useRef({});
  treeRef.current = treeData;
  const activeCtxRef = useRef(activeCtx);
  activeCtxRef.current = activeCtx;
  const onRouteSyncRef = useRef(onRouteSync);
  onRouteSyncRef.current = onRouteSync;
  const urlSectionRef = useRef(urlSection);
  urlSectionRef.current = urlSection;
  const urlFileRef = useRef(urlFile);
  urlFileRef.current = urlFile;

  const baseModelsRef = useRef([]);
  const foldersCollapsedRef = useRef(false);

  const revealInFolders = useCallback((fileId) => {
    if (!fileId) return;
    const section = fileId.split('/')[0];
    setCollapsedFolders((prev) =>
      prev.filter((folderId) => folderId !== `${section}-root` && !fileId.startsWith(`${folderId}/`))
    );
  }, []);

  const clearOptimisticChat = useCallback((chatId) => {
    if (!chatId) return;
    setOptimisticChats((prev) => {
      if (!prev[chatId]) return prev;
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
  }, []);

  const updatePendingJobs = useCallback((updater) => {
    const next = typeof updater === 'function' ? updater(pendingJobsRef.current) : updater;
    pendingJobsRef.current = next;
    setPendingJobs(next);
    try {
      if (Object.keys(next).length > 0) sessionStorage.setItem(jobsStorageKey, JSON.stringify(next));
      else sessionStorage.removeItem(jobsStorageKey);
    } catch {
      // Игнорируем переполнение/блокировку sessionStorage
    }
  }, [jobsStorageKey]);

  const getApiKeyStorageName = useCallback(
    (uid) => (uid ? `stheno_key_u${uid}_${vaultName}` : null),
    [vaultName]
  );

  const persistApiKey = useCallback((uid, val, shouldRemember) => {
    const storageKey = getApiKeyStorageName(uid);
    if (!storageKey) return;
    const trimmed = (val || '').trim();
    localStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey);
    if (!trimmed) return;
    (shouldRemember ? localStorage : sessionStorage).setItem(storageKey, trimmed);
  }, [getApiKeyStorageName]);

  const syncRouteForCtx = useCallback((cfg, nextCtx, replace = false) => {
    if (!cfg || !nextCtx?.rootModeKey) return;
    const { targetFolder, structure, activeFileId } = resolveModeContext(cfg, nextCtx);
    const urlTargetFile = structure === 'chat'
      ? (activeFileId && activeFileId !== 'new' ? activeFileId : null)
      : (activeFileId || null);
    onRouteSyncRef.current?.(nextCtx.rootModeKey, urlTargetFile, { replace });
    if (targetFolder && urlTargetFile) revealInFolders(urlTargetFile);
  }, [revealInFolders]);

  /** Проверяет, находится ли пользователь сейчас именно в том разделе/чате, к которому относится задача. */
  const isUserViewingJobTarget = useCallback((localInfo) => {
    const cfg = configRef.current;
    if (!cfg || !localInfo) return true;
    const { targetFolder, activeFileId } = resolveModeContext(cfg, activeCtxRef.current);
    if (targetFolder !== localInfo.targetFolder) return false;
    if (localInfo.structure === 'chat') {
      return activeFileId === localInfo.chatId || (localInfo.wasNewChat && activeFileId === 'new');
    }
    return true;
  }, []);

  /** Синхронизирует список моделей и валидирует текущую модель при смене/проверке ключа. */
  const verifyAndSyncModels = useCallback(async (rawKey) => {
    const trimmed = (rawKey || '').trim();
    const baseModels = baseModelsRef.current;
    const baseDefault = baseModels[0] || '';

    const rollbackToBase = () => {
      setConfig((prev) => (prev ? { ...prev, models: baseModels, thinking_models: null } : prev));
      setInputParams((prev) => ((!prev.model || !baseModels.includes(prev.model)) ? { ...prev, model: baseDefault } : prev));
    };

    if (!trimmed) {
      lastCheckedKeyRef.current = '';
      setIsApiKeyError(false);
      rollbackToBase();
      return;
    }

    if (trimmed === lastCheckedKeyRef.current) return;

    try {
      const res = await fetchModels(trimmed);
      // Если пользователь успел изменить ключ, пока запрос летел по сети, игнорируем устаревший ответ
      if (apiKeyRef.current.trim() !== trimmed) return;
      lastCheckedKeyRef.current = trimmed;

      const models = Array.isArray(res.models) ? res.models : baseModels;
      const resolvedDefault = res.default_model || models[0] || '';
      const thinkingModels = Array.isArray(res.thinking_models) ? res.thinking_models : null;

      setIsApiKeyError(false);
      setConfig((prev) => (prev ? { ...prev, models, thinking_models: thinkingModels } : prev));
      setInputParams((prev) => {
        const nextModel = (!prev.model || !models.includes(prev.model)) ? resolvedDefault : prev.model;
        const nextThinking = (thinkingModels && !thinkingModels.includes(nextModel)) ? 'default' : prev.thinking;
        if (nextModel === prev.model && nextThinking === prev.thinking) return prev;
        return { ...prev, model: nextModel, thinking: nextThinking };
      });
    } catch (err) {
      if (apiKeyRef.current.trim() !== trimmed) return;
      lastCheckedKeyRef.current = '';
      setIsApiKeyError(true);
      rollbackToBase();
      showErrorToast(err);
    }
  }, []);

  const handleApiKeyChange = useCallback((val) => {
    const trimmed = val.trim();
    setIsApiKeyError(false);
    setInputParams((prev) => ({ ...prev, apiKey: val }));
    persistApiKey(userId, val, rememberKey);

    clearTimeout(keyDebounceRef.current);
    if (!trimmed) {
      verifyAndSyncModels('');
      return;
    }
    keyDebounceRef.current = setTimeout(() => verifyAndSyncModels(trimmed), 700);
  }, [verifyAndSyncModels, persistApiKey, userId, rememberKey]);

  const handleToggleRememberKey = useCallback((checked) => {
    setRememberKey(checked);
    persistApiKey(userId, inputParams.apiKey, checked);
  }, [persistApiKey, userId, inputParams.apiKey]);

  const handleApiKeyCommit = useCallback((val) => {
    clearTimeout(keyDebounceRef.current);
    verifyAndSyncModels(val);
  }, [verifyAndSyncModels]);

  const refreshTreeFromServer = useCallback(async (revealFileId = null) => {
    try {
      const res = await fetchVaultTree(vaultName);
      const nextTree = res.treeData || {};
      setTreeData(nextTree);
      if (revealFileId) revealInFolders(revealFileId);
      if (configRef.current) {
        setActiveCtx((prev) => ({
          ...prev,
          activeFiles: sanitizeActiveFiles(configRef.current, prev.activeFiles, nextTree),
        }));
      }
      if (res.diskQuota) setDiskQuota(res.diskQuota);
    } catch (err) {
      showErrorToast(err);
    }
  }, [vaultName, revealInFolders]);

  const syncStatusFromServer = useCallback(async () => {
    try {
      const res = await fetchVaultStatus(vaultName);
      const nextLocks = {};
      (res.active_locks || []).forEach((l) => { nextLocks[l.target_key] = l.job_id || true; });
      setActiveGenerations(nextLocks);

      const serverJobs = res.jobs || {};
      const runningWsJob = Object.values(serverJobs).find(
        (sj) => sj?.status === 'running' && sj?.lock_key === 'workspace'
      );
      setGeneratingFileId(nextLocks.workspace && runningWsJob?.current ? runningWsJob.current : '');

      const prevJobs = pendingJobsRef.current;
      const remaining = {};
      let shouldRefreshTree = false;
      let revealedPath = null;
      let jobsChanged = false;

      Object.entries(prevJobs).forEach(([jid, localInfo]) => {
        const sj = serverJobs[jid];
        if (!sj) {
          if (Object.keys(nextLocks).length > 0) {
            remaining[jid] = localInfo;
          } else {
            jobsChanged = true;
            if (localInfo.structure === 'chat') clearOptimisticChat(localInfo.chatId);
          }
          return;
        }
        if (sj.status === 'running') {
          remaining[jid] = localInfo;
          return;
        }

        jobsChanged = true;
        if (sj.status === 'cancelled') {
          if (localInfo.structure === 'chat') clearOptimisticChat(localInfo.chatId);
          if (localInfo.wasNewChat) shouldRefreshTree = true;
          if (localInfo.prompt && isUserViewingJobTarget(localInfo)) {
            setPromptText((cur) => (cur.trim() ? cur : localInfo.prompt));
          }
          return;
        }

        shouldRefreshTree = true;
        if (sj.status === 'success') {
          if (sj.output_type === 'chat') {
            clearOptimisticChat(localInfo.chatId);
            if (!isUserViewingJobTarget(localInfo)) {
              showToast('success', 'toast.success', 'toast.gen_complete');
            }
          } else {
            // При завершении не-чатовой генерации переносим пользователя к готовому файлу
            if (sj.output_path) {
              revealedPath = sj.output_path;
              const cfg = configRef.current;
              const curCtx = activeCtxRef.current;
              const targetRoot = cfg
                ? (resolveRootModeFromSection(cfg, localInfo.targetFolder) || curCtx.rootModeKey)
                : curCtx.rootModeKey;
              const nextCtx = {
                rootModeKey: targetRoot,
                activeModeKey: curCtx.rootModeKey === targetRoot ? curCtx.activeModeKey : targetRoot,
                activeFiles: { ...curCtx.activeFiles, [localInfo.targetFolder]: sj.output_path },
              };
              setActiveCtx(nextCtx);
              if (cfg) syncRouteForCtx(cfg, nextCtx, false);
            }
            const msgKey = localInfo.hadCurrent ? 'toast.file_updated' : 'toast.gen_complete';
            showToast('success', 'toast.success', msgKey);
          }
        } else if (sj.status === 'error') {
          if (localInfo.structure === 'chat') clearOptimisticChat(localInfo.chatId);
          if (localInfo.wasNewChat) shouldRefreshTree = true;
          if (localInfo.prompt && isUserViewingJobTarget(localInfo)) {
            setPromptText((cur) => (cur.trim() ? cur : localInfo.prompt));
          }
          if (sj.error?.error_id === 1004) setIsApiKeyError(true);
          if (sj.error?.error_id === 1017 && apiKeyRef.current.trim()) {
            lastCheckedKeyRef.current = '';
            verifyAndSyncModels(apiKeyRef.current);
          }
          showErrorToast(sj.error);
        }
      });

      if (jobsChanged) {
        skipNextDropRefreshRef.current = true;
        updatePendingJobs(remaining);
      }
      if (shouldRefreshTree) refreshTreeFromServer(revealedPath);
    } catch (err) {
      // Если хранилище удалено в другой вкладке, останавливаем поллинг и сбрасываем локальное ожидание
      if (err?.status === 404) {
        setActiveGenerations({});
        setGeneratingFileId('');
        setOptimisticChats({});
        updatePendingJobs({});
        showErrorToast(err);
      }
    }
  }, [vaultName, refreshTreeFromServer, updatePendingJobs, verifyAndSyncModels, syncRouteForCtx, clearOptimisticChat, isUserViewingJobTarget]);

  const syncStatusRef = useRef(syncStatusFromServer);
  syncStatusRef.current = syncStatusFromServer;

  /** Показывает ошибку, при 409 (1005) синхронизирует локи, при 404 (1010) обновляет дерево волта. */
  const handleApiError = useCallback((err) => {
    showErrorToast(err);
    if (err?.errorId === 1005) {
      syncStatusRef.current?.();
    } else if (err?.errorId === 1010) {
      refreshTreeFromServer();
    }
  }, [refreshTreeFromServer]);

  // Начальная загрузка конфига, дерева волта и активных генераций
  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      try {
        const [cfg, treeRes] = await Promise.all([fetchConfig(), fetchVaultTree(vaultName)]);
        if (cancelled) return;

        const savedState = treeRes.vaultSettings || {};
        const loadedTree = treeRes.treeData || {};
        setTreeData(loadedTree);
        if (Array.isArray(savedState.collapsedFolders)) setCollapsedFolders(savedState.collapsedFolders);
        if (treeRes.diskQuota) setDiskQuota(treeRes.diskQuota);

        const uid = treeRes.user?.id || null;
        setUserId(uid);

        const defaultFiles = buildDefaultActiveFiles(cfg);
        const savedCtx = savedState?.activeCtx;
        const firstRoot = Object.keys(cfg.modes || {}).find((k) => !cfg.modes[k].parent) || '';

        let baseCtx;
        if (savedCtx && cfg.modes?.[savedCtx.rootModeKey]) {
          baseCtx = {
            ...savedCtx,
            activeFiles: sanitizeActiveFiles(cfg, { ...defaultFiles, ...(savedCtx.activeFiles || {}) }, loadedTree),
          };
        } else {
          baseCtx = {
            rootModeKey: firstRoot,
            activeModeKey: firstRoot,
            activeFiles: sanitizeActiveFiles(cfg, defaultFiles, loadedTree),
          };
        }

        // При открытии прямой ссылки вида #/workspace/:vault/:section?file=... URL имеет приоритет
        const resolvedUrlRoot = resolveRootModeFromSection(cfg, urlSectionRef.current);
        if (resolvedUrlRoot) {
          const urlMode = cfg.modes[resolvedUrlRoot];
          const tf = urlMode?.target_folder || '';
          const structure = urlMode?.structure || 'sequence';
          const nextActiveFiles = { ...baseCtx.activeFiles };

          if (tf) {
            const candidateFile = urlFileRef.current;
            if (candidateFile) {
              const nodes = loadedTree[tf] || [];
              const exists = structure === 'chat'
                ? nodes.some((c) => c.id === candidateFile)
                : findNodeDeep(nodes, candidateFile)?.type === 'file';
              nextActiveFiles[tf] = exists ? candidateFile : (structure === 'chat' ? 'new' : null);
            } else {
              nextActiveFiles[tf] = structure === 'chat' ? 'new' : null;
            }
          }

          baseCtx = {
            rootModeKey: resolvedUrlRoot,
            activeModeKey: baseCtx.rootModeKey === resolvedUrlRoot ? baseCtx.activeModeKey : resolvedUrlRoot,
            activeFiles: nextActiveFiles,
          };
        }

        setActiveCtx(baseCtx);

        const baseModels = resolveOptionsList(cfg, 'model');
        baseModelsRef.current = baseModels;

        const storageKey = uid ? `stheno_key_u${uid}_${vaultName}` : null;
        const localKey = storageKey ? (localStorage.getItem(storageKey) || '') : '';
        const sessKey = storageKey ? (sessionStorage.getItem(storageKey) || '') : '';
        const storedKey = localKey || sessKey;
        setRememberKey(Boolean(localKey));

        const defaults = { apiKey: storedKey, agenda: '' };
        if (cfg.params) {
          Object.entries(cfg.params).forEach(([k, pCfg]) => {
            const val = pCfg?.default ?? '';
            defaults[k] = val === 'auto' ? (resolveOptionsList(cfg, k)[0] || '') : val;
          });
        }
        defaults.model = cfg.default_model || baseModels[0] || '';
        defaults.temperature = cfg.default_temperature ?? 1.0;
        defaults.thinking = (cfg.thinking_levels && cfg.thinking_levels[0]) || 'default';

        const mergedParams = { ...defaults, ...(savedState?.inputParams || {}), apiKey: storedKey };
        if (!storedKey && mergedParams.model && !baseModels.includes(mergedParams.model)) {
          mergedParams.model = defaults.model;
        }
        if (cfg.thinking_levels && !cfg.thinking_levels.includes(mergedParams.thinking)) {
          mergedParams.thinking = defaults.thinking;
        }

        lastCheckedKeyRef.current = '';
        setInputParams(mergedParams);
        setConfig(cfg);
        syncRouteForCtx(cfg, baseCtx, true);

        if (storedKey) await verifyAndSyncModels(storedKey);
        if (!cancelled) await syncStatusFromServer();
      } catch (err) {
        if (!cancelled) handleApiError(err);
      }
    };

    init();
    return () => {
      cancelled = true;
      clearTimeout(keyDebounceRef.current);
    };
  }, [vaultName, syncStatusFromServer, verifyAndSyncModels, syncRouteForCtx, handleApiError]);

  // Синхронизация activeCtx при переходе по истории браузера (Back / Forward)
  useEffect(() => {
    if (!config || !urlSection) return;
    const resolvedRoot = resolveRootModeFromSection(config, urlSection);
    if (!resolvedRoot) {
      syncRouteForCtx(config, activeCtxRef.current, true);
      return;
    }

    const curCtx = activeCtxRef.current;
    const modeObj = config.modes[resolvedRoot];
    const tf = modeObj?.target_folder || '';
    const structure = modeObj?.structure || 'sequence';

    const curUrlFile = curCtx.activeFiles[tf];
    const normalizedCurFile = structure === 'chat'
      ? (curUrlFile && curUrlFile !== 'new' ? curUrlFile : null)
      : (curUrlFile || null);
    const nextFile = urlFile || null;

    if (curCtx.rootModeKey === resolvedRoot && normalizedCurFile === nextFile) return;

    const nodes = treeRef.current[tf] || [];
    let resolvedFile = structure === 'chat' ? 'new' : null;
    if (nextFile) {
      const exists = structure === 'chat'
        ? nodes.some((c) => c.id === nextFile)
        : findNodeDeep(nodes, nextFile)?.type === 'file';
      if (exists) resolvedFile = nextFile;
    }

    const nextCtx = {
      rootModeKey: resolvedRoot,
      activeModeKey: curCtx.rootModeKey === resolvedRoot ? curCtx.activeModeKey : resolvedRoot,
      activeFiles: { ...curCtx.activeFiles, [tf]: resolvedFile },
    };
    setActiveCtx(nextCtx);
    if (resolvedFile && resolvedFile !== 'new') revealInFolders(resolvedFile);
  }, [config, urlSection, urlFile, revealInFolders, syncRouteForCtx]);

  const { apiKey: _ignoredKey, ...safeInputParams } = inputParams;
  const settingsPayloadStr = JSON.stringify({ activeCtx, inputParams: safeInputParams, collapsedFolders });

  // Сохранение выбранных параметров и открытых вкладок волта в SQLite
  useEffect(() => {
    if (!config || !userId) return undefined;
    if (lastSavedSettingsRef.current === '') {
      lastSavedSettingsRef.current = settingsPayloadStr;
      return undefined;
    }
    if (lastSavedSettingsRef.current === settingsPayloadStr) return undefined;

    clearTimeout(settingsSaveTimerRef.current);
    settingsSaveTimerRef.current = setTimeout(() => {
      lastSavedSettingsRef.current = settingsPayloadStr;
      saveVaultSettings(vaultName, JSON.parse(settingsPayloadStr)).catch(() => {});
    }, 500);

    return () => clearTimeout(settingsSaveTimerRef.current);
  }, [config, userId, settingsPayloadStr, vaultName]);

  useEffect(() => {
    if (!config || !userId) return undefined;
    const flushSettingsOnLeave = () => {
      if (lastSavedSettingsRef.current === settingsPayloadStr) return;
      clearTimeout(settingsSaveTimerRef.current);
      lastSavedSettingsRef.current = settingsPayloadStr;
      fetch('/api/vault/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vault: vaultName, settings: JSON.parse(settingsPayloadStr) }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flushSettingsOnLeave);
    return () => window.removeEventListener('pagehide', flushSettingsOnLeave);
  }, [config, userId, settingsPayloadStr, vaultName]);

  // Поллинг активных блокировок и фоновых задач раз в секунду
  const prevLocksCountRef = useRef(0);
  useEffect(() => {
    if (!config) return undefined;
    const locksCount = Object.values(activeGenerations).filter(Boolean).length;
    const jobsCount = Object.keys(pendingJobs).length;
    const shouldSkip = skipNextDropRefreshRef.current;
    skipNextDropRefreshRef.current = false;

    if (!shouldSkip && prevLocksCountRef.current > 0 && locksCount === 0 && jobsCount === 0) {
      refreshTreeFromServer();
    }
    prevLocksCountRef.current = locksCount;

    if (locksCount === 0 && jobsCount === 0) return undefined;
    const timer = setInterval(syncStatusFromServer, 1000);
    return () => clearInterval(timer);
  }, [config, activeGenerations, pendingJobs, syncStatusFromServer, refreshTreeFromServer]);

  const flushPendingSave = useCallback(async () => {
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;

    try {
      const res = await saveFileContent(pending.vaultName, pending.fileId, pending.content);
      setTreeData((prev) => ({
        ...prev,
        [pending.targetFolder]: updateNodeContentDeep(prev[pending.targetFolder] || [], pending.fileId, pending.content),
      }));
      setLiveFileDraft((cur) => (cur && cur.fileId === pending.fileId && cur.text === pending.content ? null : cur));
      if (res.diskQuota) setDiskQuota(res.diskQuota);
    } catch (err) {
      if (err?.errorId !== 1005 && !pendingSaveRef.current) pendingSaveRef.current = pending;
      handleApiError(err);
    }
  }, [handleApiError]);

  useEffect(() => {
    const flushOnLeave = () => {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;

      const payload = JSON.stringify({ vault: pending.vaultName, id: pending.fileId, content: pending.content });
      const useKeepalive = new Blob([payload]).size <= 60000;
      fetch('/api/vault/file', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: useKeepalive,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flushOnLeave);
    return () => window.removeEventListener('pagehide', flushOnLeave);
  }, []);

  const handleFileContentChange = useCallback((fileId, targetFolder, newContent) => {
    setLiveFileDraft({ fileId, text: newContent });
    if (pendingSaveRef.current && pendingSaveRef.current.fileId !== fileId) { flushPendingSave(); }
    clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = { vaultName, fileId, targetFolder, content: newContent };
    saveTimerRef.current = setTimeout(() => { flushPendingSave(); }, 500);
  }, [vaultName, flushPendingSave]);

  const activeFileForFlush = config ? resolveModeContext(config, activeCtx).activeFileId : null;
  useEffect(() => {
    if (pendingSaveRef.current && pendingSaveRef.current.fileId !== activeFileForFlush) { flushPendingSave(); }
  }, [activeFileForFlush, flushPendingSave]);

  const handleSelectFile = useCallback((targetFolder, fileId) => {
    const cfg = configRef.current;
    const curCtx = activeCtxRef.current;
    const nextCtx = {
      ...curCtx,
      activeFiles: { ...curCtx.activeFiles, [targetFolder]: fileId },
    };
    setActiveCtx(nextCtx);
    if (cfg) syncRouteForCtx(cfg, nextCtx, false);
  }, [syncRouteForCtx]);

  const handleSelectMode = useCallback((key, isRoot) => {
    const cfg = configRef.current;
    const curCtx = activeCtxRef.current;
    const nextCtx = {
      ...curCtx,
      activeModeKey: key,
      rootModeKey: isRoot ? key : curCtx.rootModeKey,
    };
    setActiveCtx(nextCtx);
    if (cfg && isRoot) syncRouteForCtx(cfg, nextCtx, false);
  }, [syncRouteForCtx]);

  const handleToggleFolder = useCallback((folderId) => {
    setCollapsedFolders((prev) =>
      (prev.includes(folderId) ? prev.filter((id) => id !== folderId) : [...prev, folderId])
    );
  }, []);

  const handleToggleAllFolders = useCallback((targetFolder) => {
    foldersCollapsedRef.current = !foldersCollapsedRef.current;
    const sectionIds = collectFolderIds(treeRef.current[targetFolder]);
    const sectionSet = new Set(sectionIds);
    setCollapsedFolders((prev) => {
      const rest = prev.filter((id) => !sectionSet.has(id));
      return foldersCollapsedRef.current ? [...rest, ...sectionIds] : rest;
    });
  }, []);

  const handleAddFile = useCallback(async (parentId, targetFolder, structure) => {
    try {
      const res = await createVaultFile({ vault: vaultName, parent_id: parentId, target_folder: targetFolder, structure });
      setTreeData(res.treeData || {});
      if (res.id) revealInFolders(res.id);
      if (res.diskQuota) setDiskQuota(res.diskQuota);
      const nextCtx = {
        ...activeCtxRef.current,
        activeFiles: { ...activeCtxRef.current.activeFiles, [targetFolder]: res.id },
      };
      setActiveCtx(nextCtx);
      if (configRef.current) syncRouteForCtx(configRef.current, nextCtx, false);
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, revealInFolders, syncRouteForCtx, handleApiError]);

  const handleCreateFolder = useCallback(async (targetFolder, name) => {
    try {
      const res = await createVaultFolder({
        vault: vaultName,
        parent_id: `${targetFolder}-root`,
        target_folder: targetFolder,
        name,
      });
      setTreeData(res.treeData || {});
      showToast('success', 'toast.success', 'toast.created');
      return true;
    } catch (err) {
      handleApiError(err);
      return false;
    }
  }, [vaultName, handleApiError]);

  const handleRenameItem = useCallback(async (targetId, newName) => {
    try {
      await flushPendingSave();
      const res = await renameVaultItem({ vault: vaultName, id: targetId, new_name: newName });
      setTreeData(res.treeData || {});

      const cfg = configRef.current;
      const curCtx = activeCtxRef.current;
      if (cfg && res.new_id) {
        const { targetFolder, activeFileId } = resolveModeContext(cfg, curCtx);
        let updatedId = null;
        if (activeFileId === targetId) updatedId = res.new_id;
        else if (activeFileId && activeFileId.startsWith(`${targetId}/`)) {
          updatedId = res.new_id + activeFileId.slice(targetId.length);
        }
        if (updatedId) {
          const nextCtx = { ...curCtx, activeFiles: { ...curCtx.activeFiles, [targetFolder]: updatedId } };
          setActiveCtx(nextCtx);
          syncRouteForCtx(cfg, nextCtx, true);
        }
      }
      showToast('success', 'toast.success', 'toast.renamed');
      return true;
    } catch (err) {
      handleApiError(err);
      return false;
    }
  }, [vaultName, flushPendingSave, syncRouteForCtx, handleApiError]);

  const handleCopyItem = useCallback(async (targetId) => {
    try {
      await flushPendingSave();
      const res = await copyVaultItem({ vault: vaultName, id: targetId });
      setTreeData(res.treeData || {});
      if (res.diskQuota) setDiskQuota(res.diskQuota);
      showToast('success', 'toast.success', 'toast.copied');
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, flushPendingSave, handleApiError]);

  const handleCanonizeItem = useCallback(async (targetId) => {
    try {
      await flushPendingSave();
      const res = await canonizeVaultItem({ vault: vaultName, id: targetId });
      setTreeData(res.treeData || {});
      if (res.diskQuota) setDiskQuota(res.diskQuota);
      const cfg = configRef.current;
      const curCtx = activeCtxRef.current;
      if (cfg && res.new_id) {
        const { targetFolder, activeFileId } = resolveModeContext(cfg, curCtx);
        if (activeFileId === targetId && res.new_id !== targetId) {
          const nextCtx = { ...curCtx, activeFiles: { ...curCtx.activeFiles, [targetFolder]: res.new_id } };
          setActiveCtx(nextCtx);
          syncRouteForCtx(cfg, nextCtx, true);
        }
      }
      showToast('success', 'toast.success', 'toast.canonized');
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, flushPendingSave, syncRouteForCtx, handleApiError]);

  const applyReindexedMap = useCallback((reindexedMap, removedId = null) => {
    const entries = Object.entries(reindexedMap || {});
    if (!entries.length && !removedId) return;

    const remapPath = (path) => {
      if (!path) return path;
      for (const [oldRel, newRel] of entries) {
        if (path === oldRel) return newRel;
        if (path.startsWith(`${oldRel}/`)) return newRel + path.slice(oldRel.length);
      }
      return path;
    };

    if (entries.length) {
      setCollapsedFolders((prev) => prev.map(remapPath));
    }

    const cfg = configRef.current;
    const curCtx = activeCtxRef.current;
    if (!cfg) return;

    const { targetFolder, structure, activeFileId } = resolveModeContext(cfg, curCtx);
    let nextActiveFile = activeFileId;
    if (removedId && activeFileId && (activeFileId === removedId || activeFileId.startsWith(`${removedId}/`))) {
      nextActiveFile = structure === 'chat' ? 'new' : null;
    } else if (activeFileId) {
      nextActiveFile = remapPath(activeFileId);
    }

    if (nextActiveFile !== activeFileId) {
      const nextCtx = { ...curCtx, activeFiles: { ...curCtx.activeFiles, [targetFolder]: nextActiveFile } };
      setActiveCtx(nextCtx);
      syncRouteForCtx(cfg, nextCtx, true);
    }
  }, [syncRouteForCtx]);

  const handleDeleteItem = useCallback(async (targetId) => {
    try {
      const pId = pendingSaveRef.current?.fileId;
      if (pId && (pId === targetId || pId.startsWith(`${targetId}/`))) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        pendingSaveRef.current = null;
      }
      await flushPendingSave();
      const res = await deleteVaultItem({ vault: vaultName, id: targetId });
      setTreeData(res.treeData || {});
      if (res.diskQuota) setDiskQuota(res.diskQuota);

      applyReindexedMap(res.reindexed_map, targetId);
      showToast('success', 'toast.success', 'toast.deleted');
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, flushPendingSave, applyReindexedMap, handleApiError]);

  const handleSaveChatMessages = useCallback(async (chatId, targetFolder, nextMessages) => {
    try {
      const res = await saveFileContent(vaultName, chatId, serializeChatMessages(nextMessages));
      setTreeData((prev) => ({
        ...prev,
        [targetFolder]: (prev[targetFolder] || []).map((c) => (c.id === chatId ? { ...c, messages: nextMessages } : c)),
      }));
      if (res.diskQuota) setDiskQuota(res.diskQuota);
    } catch (err) {
      handleApiError(err);
      throw err;
    }
  }, [vaultName, handleApiError]);

  const dispatchPrompt = useCallback(async (rawText, restoreInputOnError = true, extraOpts = {}) => {
    const prompt = rawText.trim();
    if (!prompt) return;
    if (!inputParams.model) {
      showErrorToast({ error_id: 1019 });
      return;
    }

    const cfg = configRef.current;
    const curCtx = activeCtxRef.current;
    const { targetFolder, structure, activeFileId } = resolveModeContext(cfg, curCtx);
    const currentParam = (structure === 'chat' && activeFileId === 'new') ? '' : (activeFileId || '');
    const truncateFrom = Number.isInteger(extraOpts.truncateFrom) ? extraOpts.truncateFrom : null;

    const dynamicParams = {};
    Object.keys(cfg.params || {}).forEach((k) => {
      if (inputParams[k] !== undefined) dynamicParams[k] = inputParams[k];
    });
    const supportsThinking = !Array.isArray(cfg.thinking_models) || cfg.thinking_models.includes(inputParams.model);

    try {
      await flushPendingSave();
      const res = await startGeneration({
        vault: vaultName,
        mode: curCtx.activeModeKey,
        prompt,
        current: currentParam,
        api_key: inputParams.apiKey || '',
        model: inputParams.model || '',
        agenda: inputParams.agenda || '',
        temperature: Number(inputParams.temperature ?? cfg.default_temperature ?? 1.0),
        thinking: supportsThinking ? (inputParams.thinking || 'default') : 'default',
        truncate_from: truncateFrom,
        params: dynamicParams,
      });

      const resolvedChatId = (structure === 'chat' && res.chat_id) ? res.chat_id : activeFileId;
      const wasNewChat = structure === 'chat' && !currentParam && Boolean(res.chat_id);

      if (restoreInputOnError) setPromptText('');
      if (wasNewChat) {
        const nextCtx = { ...curCtx, activeFiles: { ...curCtx.activeFiles, [targetFolder]: resolvedChatId } };
        setActiveCtx(nextCtx);
        syncRouteForCtx(cfg, nextCtx, true);
        refreshTreeFromServer();
      }
      if (structure === 'chat') {
        setOptimisticChats((prev) => ({
          ...prev,
          [resolvedChatId]: {
            truncateFrom,
            messages: [
              { id: 'opt-u', role: 'user', text: prompt },
              { id: 'opt-ai', role: 'model', isLoading: true },
            ],
          },
        }));
      } else {
        setGeneratingFileId(currentParam || '');
      }
      if (res.lock_key) {
        setActiveGenerations((prev) => ({ ...prev, [res.lock_key]: res.job_id || true }));
      }
      updatePendingJobs((prev) => ({
        ...prev,
        [res.job_id]: {
          targetFolder,
          structure,
          chatId: resolvedChatId,
          wasNewChat,
          hadCurrent: Boolean(currentParam),
          prompt: restoreInputOnError ? rawText : '',
        },
      }));
    } catch (err) {
      if (err.errorType === 'ApiKeyMissingError' || err.errorType === 'ApiKeyInvalidError') {
        setIsApiKeyError(true);
        document.getElementById('ws-apikey-input')?.focus();
      }
      handleApiError(err);
    }
  }, [vaultName, inputParams, flushPendingSave, updatePendingJobs, refreshTreeFromServer, syncRouteForCtx, handleApiError]);

  const handleSendPrompt = useCallback(() => dispatchPrompt(promptText, true), [dispatchPrompt, promptText]);

  const handleStopGeneration = useCallback(async ({ jobId, lockKey, structure, chatId }) => {
    if (!jobId && !lockKey) return;
    try {
      const res = await cancelGeneration({ vault: vaultName, job_id: jobId || '', lock_key: lockKey || '' });
      if (res.status === 'success') {
        await syncStatusFromServer();
        return;
      }
      const jobInfo = jobId ? pendingJobsRef.current[jobId] : null;
      skipNextDropRefreshRef.current = true;
      if (lockKey) {
        setActiveGenerations((prev) => {
          const next = { ...prev };
          delete next[lockKey];
          return next;
        });
        if (lockKey === 'workspace') setGeneratingFileId('');
      }
      if (jobId) {
        const savedPrompt = jobInfo?.prompt;
        if (savedPrompt && (!jobInfo || isUserViewingJobTarget(jobInfo))) {
          setPromptText((cur) => (cur.trim() ? cur : savedPrompt));
        }
        updatePendingJobs((prev) => {
          if (!prev[jobId]) return prev;
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
      }
      if (structure === 'chat') {
        clearOptimisticChat(chatId);
        // При отмене из другой вкладки jobInfo отсутствует в локальном sessionStorage, поэтому обновляем дерево
        if (!jobInfo || jobInfo.wasNewChat) { await refreshTreeFromServer(); }
      }
      showToast('info', 'toast.info', 'toast.gen_stopped');
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, updatePendingJobs, syncStatusFromServer, refreshTreeFromServer, clearOptimisticChat, isUserViewingJobTarget, handleApiError]);

  const handleRegenerateMessage = useCallback(async (_chatId, _targetFolder, messages, promptIdx) => {
    const userPrompt = messages[promptIdx]?.text;
    if (!userPrompt) return;
    await dispatchPrompt(userPrompt, false, { truncateFrom: promptIdx });
  }, [dispatchPrompt]);

  const handleMoveItem = useCallback(async (sourceId, targetParentId) => {
    try {
      await flushPendingSave();
      const res = await moveVaultItem({ vault: vaultName, id: sourceId, target_parent_id: targetParentId });
      setTreeData(res.treeData || {});
      if (res.new_id) revealInFolders(res.new_id);

      const cfg = configRef.current;
      const curCtx = activeCtxRef.current;
      if (cfg && res.new_id) {
        const { targetFolder, activeFileId } = resolveModeContext(cfg, curCtx);
        let updatedId = null;
        if (activeFileId === sourceId) updatedId = res.new_id;
        else if (activeFileId && activeFileId.startsWith(`${sourceId}/`)) {
          updatedId = res.new_id + activeFileId.slice(sourceId.length);
        }
        if (updatedId) {
          const nextCtx = { ...curCtx, activeFiles: { ...curCtx.activeFiles, [targetFolder]: updatedId } };
          setActiveCtx(nextCtx);
          syncRouteForCtx(cfg, nextCtx, true);
        }
      }
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, flushPendingSave, revealInFolders, syncRouteForCtx, handleApiError]);

  const handleReorderChapter = useCallback(async (sourceId, targetIndex) => {
    try {
      await flushPendingSave();
      const res = await moveVaultItem({ vault: vaultName, id: sourceId, target_index: targetIndex });
      setTreeData(res.treeData || {});
      applyReindexedMap(res.reindexed_map);
    } catch (err) {
      handleApiError(err);
    }
  }, [vaultName, flushPendingSave, applyReindexedMap, handleApiError]);

  // Ключ параметров промпта, влияющих на системную инструкцию и медиаоценку
  const dynamicParamsObj = {};
  if (config?.params) {
    Object.keys(config.params).forEach((k) => {
      if (inputParams[k] !== undefined) dynamicParamsObj[k] = inputParams[k];
    });
  }
  const tokenParamsKey = JSON.stringify({ model: inputParams.model || '', params: dynamicParamsObj });
  const activeModeObj = config ? resolveModeContext(config, activeCtx) : null;
  const activeFileForTokens = activeModeObj
    ? (activeModeObj.structure === 'chat' && activeModeObj.activeFileId === 'new' ? '' : (activeModeObj.activeFileId || ''))
    : '';
  const activeOptimisticTruncate = (
    activeModeObj?.structure === 'chat' && activeModeObj.activeFileId
      ? (optimisticChats?.[activeModeObj.activeFileId]?.truncateFrom ?? null)
      : null
  );

  // Запрос серверной базы токенов при изменении режима, активного файла, параметров или дерева
  useEffect(() => {
    if (!config || !activeCtx.activeModeKey) return undefined;
    const reqId = ++contextReqIdRef.current;
    const parsedParams = JSON.parse(tokenParamsKey);

    fetchContextTokens({
      vault: vaultName,
      mode: activeCtx.activeModeKey,
      current: activeFileForTokens,
      model: parsedParams.model,
      truncate_from: activeOptimisticTruncate,
      params: parsedParams.params,
    })
      .then((res) => {
        if (reqId !== contextReqIdRef.current || !res) return;
        setContextBase({
          staticTokens: res.static_tokens ?? 0,
          currentFileTokens: res.current_file_tokens ?? 0,
          currentRawTokens: res.current_raw_tokens ?? 0,
          hasActiveContext: Boolean(res.has_active_context),
          usesCurrent: Boolean(res.uses_current),
          usesFocus: Boolean(res.uses_focus),
        });
      })
      .catch(() => {});

    return undefined;
  }, [config, vaultName, activeCtx.activeModeKey, activeFileForTokens, tokenParamsKey, treeData, activeOptimisticTruncate]);

  // Тихое обновление дерева и статусов при возврате фокуса на вкладку (кросс-вкладочная/кросс-устройственная подтяжка)
  useEffect(() => {
    if (!config) return undefined;
    let lastVisSyncAt = 0;

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisSyncAt < 2000) return;
      lastVisSyncAt = now;
      if (!pendingSaveRef.current) {
        refreshTreeFromServer();
      }
      syncStatusFromServer();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [config, refreshTreeFromServer, syncStatusFromServer]);

  // Мгновенный пересчёт токенов при печати в редакторе, agenda или поле промпта поверх серверной базы
  const contextTokens = useMemo(() => {
    const curFileId = activeModeObj?.activeFileId || '';
    const targetFolder = activeModeObj?.targetFolder || '';
    const structure = activeModeObj?.structure || 'sequence';
    const activeNode = (structure !== 'chat' && curFileId && targetFolder)
      ? findNodeDeep(treeData[targetFolder] || [], curFileId)
      : null;
    const activeText = (liveFileDraft && liveFileDraft.fileId === curFileId)
      ? liveFileDraft.text
      : (activeNode?.content || '');

    let liveCurrentTokens = contextBase.currentFileTokens;
    if (structure !== 'chat' && curFileId && contextBase.usesCurrent) {
      if (!contextBase.usesFocus) {
        const cleanBody = activeText.replace(/^\n+|\n+$/g, '');
        liveCurrentTokens = cleanBody
          ? estimateTextTokens(`<current_scene path="${curFileId}">\n${cleanBody}\n</current_scene>`)
          : 0;
      } else {
        const delta = estimateTextTokens(activeText) - contextBase.currentRawTokens;
        liveCurrentTokens = Math.max(0, contextBase.currentFileTokens + delta);
      }
    }

    const cleanAgenda = (inputParams.agenda || '').trim();
    const liveAgendaTokens = cleanAgenda ? estimateTextTokens(`<agenda>\n${cleanAgenda}\n</agenda>`) : 0;

    const hasActiveCtx = Boolean(liveCurrentTokens > 0 || liveAgendaTokens > 0 || contextBase.hasActiveContext);
    let cleanPrompt = (promptText || '').trim();
    if (!cleanPrompt && structure === 'chat' && curFileId && optimisticChats?.[curFileId]) {
      const optUserMsg = optimisticChats[curFileId].messages?.find((m) => m.role === 'user');
      cleanPrompt = (optUserMsg?.text || '').trim();
    }
    const livePromptTokens = cleanPrompt
      ? estimateTextTokens(hasActiveCtx ? `<task>\n${cleanPrompt}\n</task>` : cleanPrompt)
      : 0;

    return contextBase.staticTokens + liveCurrentTokens + liveAgendaTokens + livePromptTokens;
  }, [contextBase, liveFileDraft, treeData, activeModeObj, inputParams.agenda, promptText, optimisticChats]);

  return {
    config,
    treeData,
    collapsedSet,
    diskQuota,
    inputParams,
    setInputParams,
    promptText,
    setPromptText,
    activeCtx,
    activeGenerations,
    generatingFileId,
    pendingJobs,
    optimisticChats,
    rememberKey,
    isApiKeyError,
    contextTokens,
    flushPendingSave,
    handleApiKeyChange,
    handleToggleRememberKey,
    handleApiKeyCommit,
    handleSelectFile,
    handleSelectMode,
    handleToggleFolder,
    handleToggleAllFolders,
    handleFileContentChange,
    handleAddFile,
    handleCreateFolder,
    handleRenameItem,
    handleCopyItem,
    handleCanonizeItem,
    handleDeleteItem,
    handleSaveChatMessages,
    handleSendPrompt,
    handleStopGeneration,
    handleRegenerateMessage,
    handleMoveItem,
    handleReorderChapter,
  };
};