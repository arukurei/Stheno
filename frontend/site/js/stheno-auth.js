// ==========================================
// STHENO AUTH & ACCOUNT FORMS
// ==========================================
(() => {
  const apiPost = (url, payload) => window.SthenoNav.apiRequest(url, {
    method: 'POST',
    body: JSON.stringify(payload)
  });

  const bindPasswordMatch = (pwd1, pwd2) => {
    const clear = () => {
      pwd1.classList.remove('stheno-input-danger');
      pwd2.classList.remove('stheno-input-danger');
    };
    const validate = () => {
      const mismatch = Boolean(pwd2.value && pwd1.value !== pwd2.value);
      pwd1.classList.toggle('stheno-input-danger', mismatch);
      pwd2.classList.toggle('stheno-input-danger', mismatch);
      return !mismatch;
    };

    pwd1.addEventListener('input', clear);
    pwd2.addEventListener('input', clear);
    pwd2.addEventListener('blur', () => {
      if (!validate()) window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
    });
    return validate;
  };

  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.querySelector('.auth-form');
    if (!form) return;

    const action = form.getAttribute('action') || '';

    // 1. LOGIN
    if (action === '/api/login') {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiPost('/api/login', {
            identity: form.identity.value,
            password: form.password.value
          });
          location.href = 'app.html#/vaults';
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
        }
      });
      return;
    }

    // 2. REGISTER
    if (action === '/api/register') {
      const usernameInput = form.username;
      const pwd1 = form.password;
      const pwd2 = form.password_repeat;
      usernameInput.addEventListener('input', () => usernameInput.classList.remove('stheno-input-danger'));
      bindPasswordMatch(pwd1, pwd2);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (usernameInput.value.includes('@')) {
          usernameInput.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'err.1028');
          return;
        }
        if (pwd1.value !== pwd2.value) {
          pwd1.classList.add('stheno-input-danger');
          pwd2.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
          return;
        }
        try {
          await apiPost('/api/register', {
            username: usernameInput.value,
            email: form.email.value,
            password: pwd1.value
          });
          location.href = 'app.html#/vaults';
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
        }
      });
      return;
    }

    // 3. SETTINGS
    if (action === '/api/settings') {
      try {
        const { user } = await window.SthenoNav.apiRequest('/api/me');
        if (user) {
          form.username.placeholder = user.username || '';
          form.email.placeholder = user.email || '';
        }
      } catch (_) {
        location.href = 'login.html';
        return;
      }

      const usernameInput = form.username;
      const pwd1 = form.password;
      const pwd2 = form.password_repeat;
      usernameInput.addEventListener('input', () => usernameInput.classList.remove('stheno-input-danger'));
      bindPasswordMatch(pwd1, pwd2);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nextUser = usernameInput.value.trim();
        const nextEmail = form.email.value.trim();
        const nextPwd = pwd1.value;
        const repeatPwd = pwd2.value;

        if (!nextUser && !nextEmail && !nextPwd && !repeatPwd) return;

        if (nextUser.includes('@')) {
          usernameInput.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'err.1028');
          return;
        }

        if (nextPwd !== repeatPwd) {
          pwd1.classList.add('stheno-input-danger');
          pwd2.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
          return;
        }

        try {
          const data = await apiPost('/api/settings', {
            username: nextUser,
            email: nextEmail,
            password: nextPwd
          });
          if (data.user) {
            form.username.placeholder = data.user.username;
            form.email.placeholder = data.user.email;
          }
          form.username.value = '';
          form.email.value = '';
          pwd1.value = '';
          pwd2.value = '';
          window.showToast?.('success', 'toast.success', 'toast.settings_saved');
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
        }
      });
      return;
    }

    // 4. DELETE ACCOUNT
    if (action === '/api/account/delete') {
      try {
        await window.SthenoNav.apiRequest('/api/me');
      } catch (_) {
        location.href = 'login.html';
        return;
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiPost('/api/account/delete', { confirm_delete: form.confirm_delete.value });
          window.SthenoNav.clearSavedApiKeys();
          location.href = 'index.html';
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
        }
      });
    }
  });
})();