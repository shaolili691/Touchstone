// src/authProvider.js
const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5180/api';
const LOGIN_API_URL = `${API_URL}/auth/login`;

const authProvider = {
  // 页面加载时验证是否登录
  checkAuth: () => {
    const token = localStorage.getItem('token');
    if (!token) return Promise.reject();

    // Validate JWT expiry so expired tokens are caught immediately
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload.exp && payload.exp * 1000 < Date.now()) {
        localStorage.removeItem('token');
        localStorage.removeItem('userId');
        localStorage.removeItem('username');
        localStorage.removeItem('mustChangePassword');
        return Promise.reject();
      }
    } catch {
      // Not a standard JWT — accept based on existence alone
    }

    return Promise.resolve();
  },

  // 处理请求错误
  checkError: (error) => {
    const status = error.status;
    // v1 接口的 403 带业务错误码（如 project.forbidden），表示"无权限"而不是"未登录"，不应退出登录
    if (status === 401 || (status === 403 && !error.code)) {
      localStorage.removeItem('token'); // 清除 token
      localStorage.removeItem('userId');
      localStorage.removeItem('username');
        localStorage.removeItem('mustChangePassword');
      return Promise.reject(error); // RA 会自动跳转到 /login
    }
    return Promise.resolve();
  },

  login: async ({ username, password }) => {
    // 使用 Web Crypto 做 SHA-256 哈希（前提：后端接受并验证该哈希）
    const enc = new TextEncoder();
    const pwBuf = enc.encode(password);
    const hashBuf = await crypto.subtle.digest('SHA-256', pwBuf);
    const hashArray = Array.from(new Uint8Array(hashBuf));
    const passwordHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

    // 立即清除明文密码引用
    password = undefined;

    return fetch(LOGIN_API_URL, {
      method: 'POST',
      body: JSON.stringify({ username, password: passwordHash }), // 注意字段名与后端约定
      headers: { 'Content-Type': 'application/json' },
    })
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        
        if (!res.ok) {
          // 根据状态码和后端返回的错误信息判断错误类型
          if (res.status === 401) {
            // 检查后端返回的具体错误信息
            const errorMsg = data.message || data.error || '';
            if (errorMsg.toLowerCase().includes('disabled') || errorMsg.toLowerCase().includes('inactive')) {
              throw new Error('ACCOUNT_DISABLED');
            } else if (errorMsg.toLowerCase().includes('password') || errorMsg.toLowerCase().includes('credentials')) {
              throw new Error('INVALID_CREDENTIALS');
            } else {
              throw new Error('INVALID_CREDENTIALS');
            }
          } else if (res.status === 403) {
            throw new Error('ACCOUNT_DISABLED');
          } else if (res.status >= 500) {
            throw new Error('SERVER_ERROR');
          } else {
            throw new Error('LOGIN_FAILED');
          }
        }
        
        return data;
      })
      .then((data) => {
        const { token, userId, id, user, username: returnedUsername, mustChangePassword } = data;
        // eslint-disable-next-line no-console
        localStorage.setItem('token', token);
        localStorage.setItem('mustChangePassword', mustChangePassword ? 'true' : 'false');

        // 存储用户名（优先使用登录时输入的，其次使用后端返回的）
        localStorage.setItem('username', username || returnedUsername || '');
        
        // 兼容后端返回 userId、id 或 user.id
        if (userId) {
          localStorage.setItem('userId', String(userId));
        } else if (id) {
          localStorage.setItem('userId', String(id));
        } else if (user && user.id) {
          localStorage.setItem('userId', String(user.id));
        }

        // Always decode JWT to extract custom claims (userId fallback + roleId)
        try {
          const decoded = JSON.parse(atob(token.split('.')[1]));

          // userId fallback when it was not present in the response body
          if (!localStorage.getItem('userId')) {
            const extractedId =
              decoded.id ||
              decoded.userId ||
              decoded.sub ||
              decoded['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
            if (extractedId) localStorage.setItem('userId', String(extractedId));
          }
        } catch (e) {
          // eslint-disable-next-line no-console
          console.error('Failed to decode JWT for claims:', e);
        }

        return Promise.resolve();
      });
  },

  logout: () => {
    // Best-effort audit log of the logout — fire-and-forget so a slow/failed
    // request never blocks the actual client-side logout.
    const token = localStorage.getItem('token');
    if (token) {
      fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }

    localStorage.removeItem('token');
    localStorage.removeItem('userId');
    localStorage.removeItem('username');
    localStorage.removeItem('mustChangePassword');
    return Promise.resolve();
  },

  getPermissions: () => Promise.resolve(),
};

export default authProvider;
