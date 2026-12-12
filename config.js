// Supabase 주소와 공개(anon/publishable) 키 — 공개돼도 되는 값 (휴대폰 브라우저에 그대로 보임).
// 이 키로는 표를 직접 못 읽고, 로그인한 허용 이메일만 m_* 함수로 데이터를 봄 (sql/014_mobile_api.sql).
// ⚠ 여기에 DB 비밀번호·비밀(secret) 키·쿠팡 키를 절대 넣지 말 것.
export const SUPABASE_URL = "https://szeebxzecoaajzfjpjsg.supabase.co";
export const SUPABASE_KEY = "sb_publishable__KdRXOOelAxB18R4BzHpWQ_TvBYjAnS";
