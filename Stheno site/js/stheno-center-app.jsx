/**
 * STHENO ULTRA-COMPACT WORKSPACE REACT CORE
 * Чат-баббли з екшен-тулбаром (карандаш, зірка регенерації, корзина)
 */
const { useState, useEffect, useRef } = React;

function SthenoCenterApp() {
  const [modeKey, setModeKey] = useState('new');
  const [folderMode, setFolderMode] = useState('chapters');
  const [activeFile, setActiveFile] = useState(null);
  const [chatId, setChatId] = useState('new');
  const [docText, setDocText] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');

  const [messages, setMessages] = useState([]);
  const [currentLang, setCurrentLang] = useState(localStorage.getItem('stheno_lang') || 'en');

  const scrollRef = useRef(null);
  const t = (k) => window.t ? window.t(k) : k;

  const modesCfg = window.STHENO_CONFIG?.modes || {};
  const currentUi = modesCfg[modeKey]?.ui || {};
  const accentColor = currentUi.accent_color || 'var(--heading-3)';
  const accentBg = currentUi.accent_bg || 'var(--callout-orange-bg)';
  const hasFile = folderMode === 'stheno' ? chatId !== null : activeFile !== null;

  // Динамічне ім'я асистента: береться з prompts.yaml (ui.label або assistant_name)
  const aiSenderName = currentUi.assistant_name || (currentUi.label ? currentUi.label.charAt(0).toUpperCase() + currentUi.label.slice(1) : 'Stheno');
  const userSenderName = 'You';

  // Знаходження останніх повідомлень для надання права регенерації
  const lastAiIdx = messages.map(m => m.sender).lastIndexOf('stheno');
  const lastUserIdx = messages.map(m => m.sender).lastIndexOf('user');

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy, folderMode]);

  useEffect(() => {
    const onMode = (e) => { setFolderMode(e.detail?.mode || 'chapters'); setModeKey(e.detail?.modeKey || 'new'); };
    const onFile = (e) => {
      if (e.detail?.mode === 'stheno') setChatId(e.detail.fileId || 'new');
      else { setActiveFile(e.detail.fileId); setDocText(`# ${e.detail.fileName || 'Document'}\n\n`); }
    };
    const onDefocus = () => { setActiveFile(null); if (folderMode === 'stheno') setChatId('new'); };
    const onOutside = (e) => { if (!e.target.closest('#mode-selector-wrap')) setMenuOpen(false); };

    const onLang = (e) => setCurrentLang(e.detail?.code || 'en');

    window.addEventListener('stheno:mode-changed', onMode);
    window.addEventListener('stheno:file-selected', onFile);
    window.addEventListener('stheno:defocus', onDefocus);
    document.addEventListener('click', onOutside);
    document.addEventListener('stheno:lang-changed', onLang);

    return () => {
      window.removeEventListener('stheno:mode-changed', onMode);
      window.removeEventListener('stheno:file-selected', onFile);
      window.removeEventListener('stheno:defocus', onDefocus);
      document.removeEventListener('click', onOutside);
      document.removeEventListener('stheno:lang-changed', onLang);
    };
  }, [folderMode]);

  // Ядро генерації: приймає явний текст промпту або бере з інпуту
  const executeGeneration = async (promptToUse, historyOverride = null) => {
    const clean = (promptToUse || prompt).trim();
    if (!clean || busy) return;

    setBusy(true);
    try {
      const model = document.querySelector('#dropdown-model .ws-select-value')?.textContent?.trim() || 'gemini-1.5-flash';
      const historySource = historyOverride || messages;
      const res = await window.SthenoGemini.generate({
        model,
        prompt: clean,
        history: folderMode === 'stheno' ? historySource.filter(m => !m.isError).map(m => ({ role: m.sender, text: m.text })) : []
      });

      if (folderMode === 'stheno') {
        setMessages(prev => [...prev.filter(m => !m.isError), { id: Date.now(), sender: 'stheno', text: res }]);
      } else {
        setDocText(prev => `${prev.trim()}\n\n${res.trim()}\n`);
      }
    } catch (err) {
      // Визначення локалізованого тексту помилки за її кодом
      let errorMsg = err.message;
      if (err.code === 'NO_API_KEY') errorMsg = t('val.api_key_missing');
      else if (err.code === 'INVALID_KEY') errorMsg = t('val.api_key_invalid');

      if (folderMode === 'stheno') {
        // Додаємо плашку помилки як чистий текст репліки Сфено
        setMessages(prev => [...prev, { id: Date.now(), sender: 'stheno', text: errorMsg, isError: true, retryPrompt: clean }]);
      }
      if (err.code === 'INVALID_KEY' || err.code === 'NO_API_KEY') {
        document.getElementById('ws-apikey-input')?.classList.add('stheno-input-danger');
      }
      window.showToast?.('error', 'toast.error', errorMsg);
    } finally {
      setBusy(false);
    }
  };

  // Відправка з основного інпуту
  const handleSend = () => {
    const clean = prompt.trim();
    if (!clean) return;
    setMessages(prev => [...prev.filter(m => !m.isError), { id: Date.now(), sender: 'user', text: clean }]);
    setPrompt('');
    executeGeneration(clean);
  };

  // Регенерація відповіді Сфено
  const handleRegenerateAi = (idx) => {
    const userMsg = [...messages.slice(0, idx)].reverse().find(m => m.sender === 'user');
    if (!userMsg) return;
    // Видаляємо це повідомлення Сфено і перезапускаємо генерацію
    const newHistory = messages.filter((_, i) => i !== idx);
    setMessages(newHistory);
    executeGeneration(userMsg.text, newHistory);
  };

  // Регенерація від повідомлення користувача
  const handleRegenerateUser = (idx) => {
    const userMsg = messages[idx];
    // Обрізаємо все, що було після цього повідомлення користувача
    const trimmedHistory = messages.slice(0, idx + 1);
    setMessages(trimmedHistory);
    executeGeneration(userMsg.text, trimmedHistory.slice(0, -1));
  };

  // Видалення повідомлення
  const handleDelete = (id) => {
    setMessages(prev => prev.filter(m => m.id !== id));
  };

  // Збереження відредагованого повідомлення
  const handleSaveEdit = (id) => {
    setMessages(prev => prev.map(m => m.id === id ? { ...m, text: editText } : m));
    setEditingId(null);
  };

  return (
    <React.Fragment>
      <div className={`ws-editor-viewport ${hasFile ? 'has-file-open' : ''}`}>
        {!hasFile ? (
          <div className="ws-empty-state-view">
            {folderMode === 'chapters' ? (
              <div className="ws-empty-state-card hatched-card">
                <span className="ws-empty-state-title">{t('empty.chapters_title')}</span>
                <button type="button" className="ws-empty-add-btn" title={t('empty.chapters_btn')} onClick={() => { setActiveFile('draft-new'); setDocText('# Chapter\n\n'); }}>
                  <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
              </div>
            ) : folderMode === 'lore' ? (
              <div className="ws-lore-manual-row">
                <button type="button" className="ws-lore-pencil-btn" title={t('empty.lore_btn')} onClick={() => { setActiveFile('lore-new'); setDocText('# Lore Entry\n\n'); }}>
                  <svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>
                </button>
                <span className="ws-lore-manual-text">{t('empty.lore_text')}</span>
              </div>
            ) : null}
          </div>
        ) : folderMode === 'stheno' ? (
          <div className="ws-chat-thread-card hatched-card" ref={scrollRef}>
            {messages.map((m, idx) => {
              const isAi = m.sender === 'stheno';
              const canRegen = !busy && (isAi ? idx === lastAiIdx : idx === lastUserIdx);

              return (
                <div key={m.id} className={`chat-bubble ${isAi ? 'chat-bubble-stheno' : 'chat-bubble-user'} ${m.isError ? 'is-bubble-error' : ''}`}>
                  {/* Тулбар дій при ховері з локалізацією тултіпів */}
                  {editingId !== m.id && (
                    <div className="chat-bubble-actions">
                      {/* 1. Олівчик (редагувати) */}
                      <button type="button" className="bubble-tool-btn" title={t('ctx.edit')} onClick={() => { setEditingId(m.id); setEditText(m.text); }}>
                        <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                      </button>

                      {/* 2. Чотирикутна зірка (регенерувати) */}
                      {canRegen && (
                        <button type="button" className="bubble-tool-btn" title={t('ctx.regenerate')} onClick={() => isAi ? handleRegenerateAi(idx) : handleRegenerateUser(idx)}>
                          <svg viewBox="0 0 24 24" style={{ width: '17px', height: '17px', fill: 'currentColor', stroke: 'none' }}>
                            <path d="M12 2C12 7.5 7.5 12 2 12C7.5 12 12 16.5 12 22C12 16.5 16.5 12 22 12C16.5 12 12 7.5 12 2Z" />
                          </svg>
                        </button>
                      )}

                      {/* 3. Смітник (видалити) */}
                      <button type="button" className="bubble-tool-btn btn-trash" title={t('common.delete')} onClick={() => handleDelete(m.id)}>
                        <svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                      </button>
                    </div>
                  )}

                  <span className="bubble-sender-name">{isAi ? aiSenderName : userSenderName}</span>

                  {/* Тіло репліки або форма інлайн-редагування */}
                  {editingId === m.id ? (
                    <div>
                      <textarea className="bubble-edit-area" value={editText} onChange={e => setEditText(e.target.value)} />
                      <div className="bubble-edit-actions">
                        <button type="button" className="ws-send-pill-btn" onClick={() => setEditingId(null)} style={{ height: '24px', padding: '0 8px' }}>{t('common.cancel')}</button>
                        <button type="button" className="ws-send-pill-btn" onClick={() => handleSaveEdit(m.id)} style={{ height: '24px', padding: '0 8px' }}>{t('common.save')}</button>
                      </div>
                    </div>
                  ) : (
                    <div>{m.text}</div>
                  )}
                </div>
              );
            })}

            {busy && (
              <div className="chat-bubble chat-bubble-stheno">
                <span className="bubble-sender-name">{aiSenderName}</span>
                <div className="chat-bubble-loader">{t('chat.thinking')}<span className="loader-dot"/><span className="loader-dot"/><span className="loader-dot"/></div>
              </div>
            )}
          </div>
        ) : (
          <div className="ws-active-document-view" style={{ display: 'flex' }}>
            <div className="ws-md-editor-card">
              <textarea className="ws-md-textarea" value={docText} onChange={e => setDocText(e.target.value)} disabled={busy}/>
            </div>
          </div>
        )}
      </div>

      <div className="ws-prompt-dock">
        <div className={`ws-prompt-bar ${hasFile ? 'has-file' : ''} ${busy ? 'is-locked' : ''}`} style={{ '--bar-accent': accentColor, '--bar-accent-bg': accentBg }}>
          <div className="ws-prompt-top-row">
            <div className={`ws-mode-selector-wrap ${menuOpen ? 'is-open' : ''}`} id="mode-selector-wrap">
              <button type="button" className="ws-mode-pill-btn" onClick={e => { e.stopPropagation(); setMenuOpen(p => !p); }}>
                <span>{currentUi.label || modeKey}</span>
              </button>
              <div className="ws-mode-menu-up" role="listbox">
                {['new', 'lore', 'stheno'].map((rootKey) => {
                  const rootCfg = modesCfg[rootKey];
                  if (!rootCfg) return null;

                  const isParentOfCurrent = (rootKey === 'new' && folderMode === 'chapters') || (rootKey === 'lore' && folderMode === 'lore') || (rootKey === 'stheno' && folderMode === 'stheno');
                  const isExactlyActive = modeKey === rootKey;

                  return (
                    <React.Fragment key={rootKey}>
                      {/* Головний батьківський режим */}
                      <button
                        type="button"
                        className={`ws-mode-menu-item ${isExactlyActive ? 'is-active' : ''}`}
                        onClick={() => { setMenuOpen(false); window.setPromptMode?.(rootKey); }}
                      >
                        {rootCfg.ui?.label || rootKey}
                      </button>

                      {/* Дочірня гілка з направляючою лінією під активним батьком */}
                      {isParentOfCurrent && rootKey !== 'stheno' && (
                        <div className="ws-mode-tree-branch">
                          {Object.entries(modesCfg).map(([subKey, subCfg]) => {
                            const availableIn = subCfg.ui?.available_in;
                            if (!Array.isArray(availableIn) || !availableIn.includes(folderMode)) return null;
                            const isSubActive = modeKey === subKey;

                            return (
                              <button
                                key={subKey}
                                type="button"
                                className={`ws-mode-menu-item ${isSubActive ? 'is-active' : ''}`}
                                onClick={() => { setMenuOpen(false); window.setPromptMode?.(subKey); }}
                              >
                                {subCfg.ui?.label || subKey}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {hasFile && (
            <div className="ws-prompt-input-box">
              <textarea
                className="ws-prompt-textarea"
                placeholder={busy ? t('chat.thinking') + '...' : t('prompt.placeholder')}
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') handleSend(); }}
                disabled={busy}
              />
            </div>
          )}

          {hasFile && (
            <div className="ws-prompt-bottom-row">
              <button
                type="button"
                className={`ws-send-pill-btn ${(!prompt.trim() || busy) ? 'is-disabled' : ''}`}
                onClick={handleSend}
                disabled={!prompt.trim() || busy}
              >
                {busy ? t('chat.thinking') + '...' : t('chat.send')}
              </button>
            </div>
          )}
        </div>
      </div>
    </React.Fragment>
  );
}

const mountApp = () => {
  const rootEl = document.getElementById('ws-center-mount');
  if (rootEl && !rootEl._root) {
    rootEl._root = ReactDOM.createRoot(rootEl);
    rootEl._root.render(<SthenoCenterApp />);
  }
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountApp);
else mountApp();