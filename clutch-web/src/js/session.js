const SESSION_KEY = "clutchCurrentUserId";

export function getCurrentUserId() {
  const value = Number(sessionStorage.getItem(SESSION_KEY));
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function setCurrentUser(user) {
  if (!user?.id) throw new Error("Geçersiz kullanıcı oturumu.");
  sessionStorage.setItem(SESSION_KEY, String(user.id));
  window.currentUserId = Number(user.id);
}

export function clearCurrentUser() {
  sessionStorage.removeItem(SESSION_KEY);
  delete window.currentUserId;
}
