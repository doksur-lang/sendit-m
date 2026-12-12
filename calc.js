// 마진 계산 (PC app/services/margin_calc.py 와 똑같은 식, 원 단위 정수로 정확히 계산)
// 정산 = 판매가 × (1 − 수수료율 × 1.1 / 100) 원 단위 버림
import { CATEGORIES, GUESS, SHADE } from "./fees.js";

export const BY_NAME = Object.fromEntries(CATEGORIES.map(([n, r]) => [n, r]));

const r10 = (rate) => Math.round(Number(rate) * 10);          // 9.6 → 96
const keep = (rate) => 10000 - r10(rate) * 11;                  // 남는 몫 (1/10000 단위)

export function realRate(rate) { return (r10(rate) * 11) / 100; }   // 9.6 → 10.56

export function settleOf(price, rate) {
  price = Math.max(0, Math.round(Number(price) || 0));
  return Math.floor((price * keep(rate)) / 10000);
}

// 정산이 need 이상 되는 가장 낮은 판매가
export function breakeven(need, rate) {
  const k = keep(rate);
  if (k <= 0) return null;
  need = Math.round(Number(need) || 0);
  let p = Math.ceil((need * 10000) / k);
  while (p > 0 && settleOf(p - 1, rate) >= need) p -= 1;
  while (settleOf(p, rate) < need) p += 1;
  return p;
}

export function minPrice(cost, ship, rate, minMargin) {
  return breakeven(Number(cost || 0) + Number(ship || 0) + Number(minMargin || 0), rate);
}

export function calc(price, cost, ship, rate) {
  price = Math.round(Number(price) || 0);
  const settle = settleOf(price, rate);
  const margin = settle - Number(cost || 0) - Number(ship || 0);
  return { price, settle, fee: price - settle, margin,
           marginRate: price ? Math.round((margin / price) * 10000) / 100 : null };
}

// 상품명으로 카테고리 추측 (띄어쓰기·대소문자 무시)
export function guessCategory(name) {
  const t = String(name || "").replace(/\s+/g, "").toLowerCase();
  if (!t) return null;
  for (const [cat, words] of GUESS) if (words.some((w) => t.includes(w.toLowerCase()))) return cat;
  if (SHADE.test(String(name))) return "뷰티 (기본)";
  return null;
}

// 마진 칸 글자색 (PC 16차와 같음): 1,000 넘음 굵은 빨강 · 0~1,000 연보라 · 마이너스 굵은 파랑
export function marginClass(m) {
  if (m == null) return "";
  if (m > 1000) return "m-high";
  if (m >= 0) return "m-low";
  return "m-minus";
}
