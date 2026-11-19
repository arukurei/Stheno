// ==========================================
// STHENO AUTH & ACCOUNT FORMS
// ==========================================
(() => {
  const errText = (data) => {
    if (data?.error_id != null && window.t) {
      const key = `err.${data.error_id}`;
      const tr = window.t(key);
      if (tr !== key) return tr;
    }
    return data?.message || 'err.generation_failed';
  };

  const postJson = async (url, payload) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    const duration = Number(res.headers.get('X-Toast-Duration')) || undefined;
    if (!res.ok) throw { data, duration };
    return { data, duration };
  };

  const clearSavedApiKeys = () => {
    try {
      [localStorage, sessionStorage].forEach(store => {
        Object.keys(store).forEach(k => {
          if (k === 'stheno_gemini_api_key' || k.startsWith('stheno_key_')) store.removeItem(k);
        });
      });
    } catch (_) {}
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
          await postJson('/api/login', {
            identity: form.identity.value,
            password: form.password.value
          });
          location.href = 'vaults.html';
        } catch (err) {
          window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
        }
      });
      return;
    }

    // 2. REGISTER (включая проверку паролей на submit и blur для Лабы №3)
    if (action === '/api/register') {
      const pwd1 = form.password;
      const pwd2 = form.password_repeat;

      const checkMatch = () => {
        const mismatch = Boolean(pwd2.value && pwd1.value !== pwd2.value);
        pwd1.classList.toggle('stheno-input-danger', mismatch);
        pwd2.classList.toggle('stheno-input-danger', mismatch);
        return !mismatch;
      };

      pwd1.addEventListener('input', () => {
        pwd1.classList.remove('stheno-input-danger');
        pwd2.classList.remove('stheno-input-danger');
      });
      pwd2.addEventListener('input', () => {
        pwd1.classList.remove('stheno-input-danger');
        pwd2.classList.remove('stheno-input-danger');
      });
      pwd2.addEventListener('blur', () => {
        if (!checkMatch()) window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (pwd1.value !== pwd2.value) {
          pwd1.classList.add('stheno-input-danger');
          pwd2.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
          return;
        }
        try {
          await postJson('/api/register', {
            username: form.username.value,
            email: form.email.value,
            password: pwd1.value
          });
          location.href = 'vaults.html';
        } catch (err) {
          window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
        }
      });
      return;
    }

    // 3. SETTINGS
    if (action === '/api/settings') {
      try {
        const res = await fetch('/api/me');
        if (!res.ok) { location.href = 'login.html'; return; }
        const { user } = await res.json();
        if (user) {
          form.username.placeholder = user.username || '';
          form.email.placeholder = user.email || '';
        }
      } catch (_) {
        location.href = 'login.html';
        return;
      }

      const pwd1 = form.password;
      const pwd2 = form.password_repeat;

      const clearPwdError = () => {
        pwd1.classList.remove('stheno-input-danger');
        pwd2.classList.remove('stheno-input-danger');
      };
      pwd1.addEventListener('input', clearPwdError);
      pwd2.addEventListener('input', clearPwdError);
      pwd2.addEventListener('blur', () => {
        if (pwd2.value && pwd1.value !== pwd2.value) {
          pwd1.classList.add('stheno-input-danger');
          pwd2.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
        }
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nextUser = form.username.value.trim();
        const nextEmail = form.email.value.trim();
        const nextPwd = pwd1.value;
        const repeatPwd = pwd2.value;

        if (!nextUser && !nextEmail && !nextPwd && !repeatPwd) return;

        if (nextPwd !== repeatPwd) {
          pwd1.classList.add('stheno-input-danger');
          pwd2.classList.add('stheno-input-danger');
          window.showToast?.('error', 'toast.error', 'val.pwd_mismatch');
          return;
        }

        try {
          const { data, duration } = await postJson('/api/settings', {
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
          window.showToast?.('success', 'toast.success', 'toast.settings_saved', duration);
        } catch (err) {
          window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
        }
      });
      return;
    }

    // 4. DELETE ACCOUNT
    if (action === '/api/account/delete') {
      try {
        const res = await fetch('/api/me');
        if (!res.ok) { location.href = 'login.html'; return; }
      } catch (_) {
        location.href = 'login.html';
        return;
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await postJson('/api/account/delete', { confirm_delete: form.confirm_delete.value });
          clearSavedApiKeys();
          location.href = 'index.html';
        } catch (err) {
          window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
        }
      });
    }
  });
})();