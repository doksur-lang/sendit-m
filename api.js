// Supabase 로그인 + DB 함수(m_*) 부르기. 공개 키만 씀 (DB 비밀번호·쿠팡 키는 이 앱에 없음)
// 데이터는 로그인한 허용 이메일만 읽을 수 있음 (DB 쪽 m_check)
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const STORE = "sendit.session";
let session = load();

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch { return null; }
}
function save(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token,
                  expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
                  email: s.user?.email || session?.email || "" } : null;
  if (session) localStorage.setItem(STORE, JSON.stringify(session)); else localStorage.removeItem(STORE);
}

export const configured = () => !!(SUPABASE_URL && SUPABASE_KEY && !SUPABASE_KEY.startsWith("여기"));
export const loggedIn = () => !!session?.refresh_token;
export const email = () => session?.email || "";

async function auth(path, body, token) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: path === "user" ? "PUT" : "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json",
               ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(koAuth(data.error_description || data.msg || data.message || data.error || res.status));
  return data;
}

function koAuth(m) {
  const s = String(m);
  if (/invalid login credentials/i.test(s)) return "이메일 또는 비밀번호가 맞지 않습니다.";
  if (/email not confirmed/i.test(s)) return "메일의 확인 링크를 먼저 눌러 주세요.";
  if (/password should be at least/i.test(s)) return "비밀번호는 6자 이상이어야 합니다.";
  if (/rate limit|too many/i.test(s)) return "요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.";
  if (/refresh token/i.test(s)) return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
  return s;
}

export async function login(mail, password) {
  save(await auth("token?grant_type=password", { email: mail.trim(), password }));
}

export async function logout() {
  const t = session?.access_token;
  save(null);
  if (t) await auth("logout", {}, t).catch(() => {});
}

export async function sendReset(mail) {
  const back = location.origin + location.pathname;
  await auth(`recover?redirect_to=${encodeURIComponent(back)}`, { email: mail.trim() });
}

// 초대·비밀번호 재설정 메일 링크로 들어오면 주소 #뒤에 임시 로그인 정보가 붙어 옴
export function takeLinkSession() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("error_description")) {
    history.replaceState(null, "", location.pathname);
    throw new Error(decodeURIComponent(h.get("error_description").replace(/\+/g, " ")));
  }
  const type = h.get("type");
  if (!h.get("access_token")) return null;
  save({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"),
         expires_in: Number(h.get("expires_in") || 3600) });
  history.replaceState(null, "", location.pathname);
  return type;      // 'invite' · 'recovery' · 'signup' · 'magiclink'
}

export async function setPassword(password) {
  await fresh();
  await auth("user", { password }, session.access_token);
}

async function fresh() {
  if (!session) throw new Error("로그인이 필요합니다.");
  if (session.expires_at - 60 > Date.now() / 1000) return;
  try {
    save(await auth("token?grant_type=refresh_token", { refresh_token: session.refresh_token }));
  } catch (e) {
    save(null);
    throw new Error("로그인이 만료되었습니다. 다시 로그인해 주세요.");
  }
}

export async function rpc(name, args = {}) {
  await fresh();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`,
                 "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch {
    throw new Error("인터넷 연결을 확인해 주세요.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.message || `오류 ${res.status}`;
    if (res.status === 401) { save(null); throw new Error("로그인이 만료되었습니다. 다시 로그인해 주세요."); }
    throw new Error(msg);
  }
  return data;
}
