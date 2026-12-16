export const isAdminAuthenticated = () => {
  return localStorage.getItem('admin_auth') === 'true';
};

export const getAdminToken = (): string => localStorage.getItem('admin_session') || '';

export const loginAdmin = async (password: string): Promise<boolean> => {
  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) return false;
    const { token } = await res.json();
    if (typeof token !== 'string' || !token) return false;
    localStorage.setItem('admin_session', token);
    localStorage.setItem('admin_auth', 'true');
    return true;
  } catch {
    return false;
  }
};

export const logoutAdmin = () => {
  localStorage.removeItem('admin_auth');
  localStorage.removeItem('admin_session');
};
