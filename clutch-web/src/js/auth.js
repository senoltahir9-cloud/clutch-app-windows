import db from "./database";
import { setCurrentUser } from "./session";

const PBKDF2_ITERATIONS = 310000;
const SALT_BYTES = 16;

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function legacyHashPassword(password) {
  const data = new TextEncoder().encode(`${password}CLUTCH_SALT_2026`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function hashPassword(
  password,
  saltBase64,
  iterations = PBKDF2_ITERATIONS,
) {
  if (!crypto?.subtle || !window.isSecureContext) {
    throw new Error("Güvenli parola işlemi bu ortamda kullanılamıyor.");
  }
  const salt = saltBase64
    ? base64ToBytes(saltBase64)
    : crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return {
    hash: bytesToBase64(new Uint8Array(bits)),
    salt: bytesToBase64(salt),
    iterations,
    algorithm: "PBKDF2-SHA256",
  };
}

async function verifyPassword(user, password) {
  if (user.passwordAlgorithm === "PBKDF2-SHA256" && user.passwordSalt) {
    const derived = await hashPassword(
      password,
      user.passwordSalt,
      user.passwordIterations,
    );
    return derived.hash === user.passwordHash;
  }
  return (await legacyHashPassword(password)) === user.passwordHash;
}

async function migrateLegacyPassword(user, password) {
  if (user.passwordAlgorithm === "PBKDF2-SHA256") return;
  const credentials = await hashPassword(password);
  await db.users.update(user.id, {
    passwordHash: credentials.hash,
    passwordSalt: credentials.salt,
    passwordIterations: credentials.iterations,
    passwordAlgorithm: credentials.algorithm,
    passwordMigratedAt: new Date().toISOString(),
  });
}

export function switchAuthTab(tab) {
  document
    .querySelectorAll(".auth-form")
    .forEach((form) => form.classList.remove("active"));
  document
    .querySelectorAll(".auth-tab")
    .forEach((button) => button.classList.remove("active"));
  document.querySelectorAll(".auth-error, .auth-success").forEach((element) => {
    element.style.display = "none";
  });
  if (tab === "login") {
    document.getElementById("authLoginForm")?.classList.add("active");
    document.querySelectorAll(".auth-tab")[0]?.classList.add("active");
  } else if (tab === "register") {
    document.getElementById("authRegisterForm")?.classList.add("active");
    document.querySelectorAll(".auth-tab")[1]?.classList.add("active");
  } else if (tab === "forgot") {
    document.getElementById("authForgotForm")?.classList.add("active");
  }
}

export function checkPasswordStrength(value) {
  const bar = document.getElementById("passStrengthBar");
  if (!bar) return;
  bar.className = "password-strength";
  if (!value) return;
  if (value.length < 10) bar.classList.add("weak");
  else if (
    !/[A-Z]/.test(value) ||
    !/[a-z]/.test(value) ||
    !/[0-9]/.test(value)
  ) {
    bar.classList.add("medium");
  } else {
    bar.classList.add("strong");
  }
}

export function showAuthError(id, message) {
  const element = document.getElementById(id);
  if (element) {
    element.innerText = message;
    element.style.display = "block";
  }
}

export function showAuthSuccess(id, message) {
  const element = document.getElementById(id);
  if (element) {
    element.innerText = message;
    element.style.display = "block";
  }
}

export async function doLogin(email, password, onEnterApp) {
  document.querySelectorAll(".auth-error").forEach((element) => {
    element.style.display = "none";
  });
  email = String(email || "")
    .trim()
    .toLowerCase();
  password = String(password || "");
  if (!email || !password) {
    showAuthError("loginError", "Lütfen e-posta ve şifre alanlarını doldurun.");
    return;
  }
  try {
    if (!db.isOpen()) await db.open();
    const user = await db.users.where("email").equals(email).first();
    if (!user || !(await verifyPassword(user, password))) {
      showAuthError("loginError", "E-posta veya şifre hatalı.");
      return;
    }
    await migrateLegacyPassword(user, password);
    setCurrentUser(user);
    await onEnterApp?.(user);
  } catch (error) {
    console.error("[Auth] Login error:", error);
    showAuthError(
      "loginError",
      "Giriş sırasında güvenli oturum oluşturulamadı.",
    );
  }
}

export async function doRegister(name, email, password, confirmation) {
  name = String(name || "").trim();
  email = String(email || "")
    .trim()
    .toLowerCase();
  password = String(password || "");
  if (!name) return showAuthError("registerError", "Ad ve soyad gereklidir.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showAuthError("registerError", "Geçerli bir e-posta adresi girin.");
  }
  if (password.length < 10) {
    return showAuthError("registerError", "Şifre en az 10 karakter olmalıdır.");
  }
  if (password !== confirmation)
    return showAuthError("registerError", "Şifreler eşleşmiyor.");

  try {
    if (await db.users.where("email").equals(email).first()) {
      return showAuthError("registerError", "Bu e-posta adresi zaten kayıtlı.");
    }
    const credentials = await hashPassword(password);
    await db.users.add({
      name,
      email,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      passwordIterations: credentials.iterations,
      passwordAlgorithm: credentials.algorithm,
      createdAt: new Date().toISOString(),
    });
    showAuthSuccess(
      "registerSuccess",
      "Hesap oluşturuldu. Şimdi giriş yapabilirsiniz.",
    );
    setTimeout(() => switchAuthTab("login"), 1200);
  } catch (error) {
    console.error("[Auth] Register error:", error);
    showAuthError("registerError", "Hesap oluşturulamadı.");
  }
}
