import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { VaultsPage } from './pages/VaultsPage';
import { WorkspacePage } from './pages/WorkspacePage';

export const App = () => (
  <HashRouter>
    <Routes>
      <Route path="/" element={<Navigate to="/vaults" replace />} />
      <Route path="/vaults" element={<VaultsPage />} />
      <Route path="/workspace/:vaultName" element={<WorkspacePage />} />
      <Route path="/workspace/:vaultName/:section" element={<WorkspacePage />} />
      <Route path="*" element={<Navigate to="/vaults" replace />} />
    </Routes>
  </HashRouter>
);

export default App;