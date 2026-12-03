import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchVaults,
  createVault,
  renameVault,
  deleteVault,
  importVault,
  logoutAccount,
  showErrorToast,
  showToast,
} from '../api/client';
import { useI18n } from '../hooks/useI18n';
import { useLogoParallax } from '../hooks/useLogoParallax';
import { VaultList } from '../components/vaults/VaultList';
import { VaultProfileCard } from '../components/vaults/VaultProfileCard';
import { VaultActionsCard } from '../components/vaults/VaultActionsCard';
import { ContextMenu } from '../components/common/ContextMenu';
import { NameModal } from '../components/common/NameModal';
import { ConfirmModal } from '../components/common/ConfirmModal';

const toBase64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) { binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); }
  return btoa(binary);
};

/**
 * Страница выбора, создания, импорта и управления волтами пользователя.
 */
export const VaultsPage = () => {
  const { t } = useI18n();
  const logoRef = useRef(null);
  useLogoParallax(logoRef);

  const [vaults, setVaults] = useState([]);
  const [diskQuota, setDiskQuota] = useState({ usedMB: 0, totalMB: 10 });
  const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, vaultName: '' });
  const [nameModal, setNameModal] = useState({ isOpen: false, mode: 'create', targetName: '' });
  const [confirmDeleteName, setConfirmDeleteName] = useState('');

  useEffect(() => {
    document.body.classList.add('page-vaults');
    return () => document.body.classList.remove('page-vaults');
  }, []);

  const loadVaults = useCallback(async () => {
    try {
      const data = await fetchVaults();
      setVaults(data.vaults || []);
      if (data.diskQuota) setDiskQuota(data.diskQuota);
    } catch (err) {
      showErrorToast(err);
    }
  }, []);

  useEffect(() => { loadVaults(); }, [loadVaults]);

  const handleOpenContextMenu = useCallback((e, vaultName) => {
    e.stopPropagation();
    const pos = window.SthenoUI?.computeContextMenuPos(e, 170, 130) || { x: e.clientX, y: e.clientY };
    setCtxMenu({ visible: true, x: pos.x, y: pos.y, vaultName });
  }, []);

  const handleCloseContextMenu = useCallback(() => {
    setCtxMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
  }, []);

  const handleNameSubmit = async (val) => {
    try {
      if (nameModal.mode === 'create') {
        await createVault(val);
        showToast('success', 'toast.success', 'toast.vault_created');
      } else {
        await renameVault(nameModal.targetName, val);
        showToast('success', 'toast.success', 'toast.vault_renamed');
      }
      await loadVaults();
      return true;
    } catch (err) {
      showErrorToast(err);
      return false;
    }
  };

  const handleDeleteConfirm = async () => {
    const targetName = confirmDeleteName;
    if (!targetName) return;
    try {
      await deleteVault(targetName);
      showToast('success', 'toast.success', 'toast.vault_deleted');
      await loadVaults();
    } catch (err) {
      showErrorToast(err);
    }
  };

  const handleImportFiles = async (fileList) => {
    const firstRel = fileList[0].webkitRelativePath || fileList[0].name;
    const folderName = firstRel.split('/')[0] || 'Imported_Vault';

    let totalBytes = 0;
    const filesToSend = [];
    for (const f of fileList) {
      const parts = (f.webkitRelativePath || f.name).split('/');
      const relParts = parts.length > 1 ? parts.slice(1) : parts;
      if (relParts[0] === 'logs') continue;
      totalBytes += f.size;
      filesToSend.push({ file: f, relPath: relParts.join('/') });
    }

    const freeBytes = (diskQuota.totalMB - diskQuota.usedMB) * 1024 * 1024;
    if (totalBytes > freeBytes) {
      showToast('error', 'toast.error', 'err.1008');
      return;
    }

    try {
      const payloadFiles = await Promise.all(
        filesToSend.map(async ({ file, relPath }) => ({
          path: relPath,
          content_b64: toBase64(await file.arrayBuffer()),
        }))
      );
      await importVault(folderName, payloadFiles);
      showToast('success', 'toast.success', 'toast.vault_imported');
      await loadVaults();
    } catch (err) {
      showErrorToast(err);
    }
  };

  const handleLogout = async () => {
    await logoutAccount();
    location.href = 'index.html';
  };

  const ctxItems = [
    {
      key: 'rename',
      icon: 'edit',
      label: t('ctx.rename'),
      onClick: () => setNameModal({ isOpen: true, mode: 'rename', targetName: ctxMenu.vaultName }),
    },
    {
      key: 'export',
      icon: 'export',
      label: t('nav.export'),
      onClick: () => {
        if (!ctxMenu.vaultName) return;
        location.href = `/api/vaults/export?vault_name=${encodeURIComponent(ctxMenu.vaultName)}`;
      },
    },
    {
      key: 'delete',
      icon: 'trash',
      label: t('ctx.delete'),
      danger: true,
      onClick: () => setConfirmDeleteName(ctxMenu.vaultName),
    },
  ];

  return (
    <>
      <div className="vault-app-layout">
        <aside className="vault-left-col">
          <VaultList vaults={vaults} onOpenContextMenu={handleOpenContextMenu} />
          <VaultProfileCard diskQuota={diskQuota} vaults={vaults} onLogout={handleLogout} />
        </aside>

        <main className="vault-right-col">
          <div ref={logoRef} className="brand-section vault-logo-box" style={{ marginBottom: 0 }}>
            <img src="/resources/logo_dark.png" alt="Stheno" className="brand-logo-img vault-logo-img theme-img-dark" />
            <img src="/resources/logo_light.png" alt="Stheno" className="brand-logo-img vault-logo-img theme-img-light" />
          </div>
          <VaultActionsCard
            onCreateClick={() => setNameModal({ isOpen: true, mode: 'create', targetName: '' })}
            onImportFiles={handleImportFiles}
          />
        </main>
      </div>

      <ContextMenu
        id="vault-context-menu"
        visible={ctxMenu.visible}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxItems}
        onClose={handleCloseContextMenu}
      />

      <NameModal
        isOpen={nameModal.isOpen}
        title={t(nameModal.mode === 'rename' ? 'modal.rename_title' : 'modal.new_vault_title')}
        placeholder={t('modal.name_placeholder')}
        initialValue={nameModal.mode === 'rename' ? nameModal.targetName : ''}
        cancelLabel={t('common.cancel')}
        saveLabel={t('common.save')}
        onClose={() => setNameModal((prev) => ({ ...prev, isOpen: false }))}
        onSubmit={handleNameSubmit}
      />

      <ConfirmModal
        isOpen={Boolean(confirmDeleteName)}
        title={t('modal.sure')}
        cancelLabel={t('nav.back')}
        confirmLabel={t('common.delete')}
        onClose={() => setConfirmDeleteName('')}
        onConfirm={handleDeleteConfirm}
      />
    </>
  );
};

export default VaultsPage;