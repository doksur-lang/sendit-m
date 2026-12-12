// sendit 휴대폰 웹앱 (2026-12-13): 홈(마진·장부) · 재고 · 입고 등록 · 마진계산기 · 쿠팡 주문 보기
import * as api from "./api.js";
import { CATEGORIES } from "./fees.js";
import { BY_NAME, calc, guessCategory, marginClass, minPrice, realRate } from "./calc.js";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => Number(v || 0);
const won = (v) => Math.round(n(v)).toLocaleString("ko-KR");
const pct = (a, b) => (n(b) ? (Math.round((n(a) / n(b)) * 10000) / 100).toFixed(2) + "%" : "-");
const pad = (x) => String(x).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const kday = (s) => { const d = new Date(s + "T00:00:00"); return `${d.getMonth() + 1}/${d.getDate()} (${"일월화수목금토"[d.getDay()]})`; };
const store = { get: (k, d) => localStorage.getItem("sendit." + k) ?? d, set: (k, v) => localStorage.setItem("sendit." + k, v) };

// '25,000' · '2만5천' · '1.5만' → 25000
function parseWon(s) {
  let t = String(s ?? "").replace(/[,\s원]/g, "");
  if (!t) return null;
  let total = 0;
  const m = t.match(/^(?:([\d.]+)만)?(?:([\d.]+)천)?([\d.]*)$/);
  if (!m) return null;
  if (m[1]) total += parseFloat(m[1]) * 10000;
  if (m[2]) total += parseFloat(m[2]) * 1000;
  if (m[3]) total += parseFloat(m[3]);
  return isNaN(total) ? null : Math.round(total);
}

function toast(msg, ms = 2200) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}

function openSheet(title, html) {
  $("#sheet-title").textContent = title;
  $("#sheet-body").innerHTML = html;
  $("#sheet").hidden = false;
  return $("#sheet-body");
}
function closeSheet() { $("#sheet").hidden = true; $("#sheet-body").innerHTML = ""; }
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeSheet));

const spin = (msg = "불러오는 중…") => `<div class="spin">${esc(msg)}</div>`;
function fail(e) {
  const msg = e?.message || String(e);
  if (!api.loggedIn()) return showLogin(msg);
  view.innerHTML = `<div class="card"><b>불러오지 못했습니다</b><p class="muted">${esc(msg)}</p>
    <button class="btn ghost" id="retry">다시 시도</button></div>`;
  $("#retry").onclick = () => go(state.tab);
}

// ------------------------------------------------------------------ 화면 전환
const TABS = { home: ["홈 · 마진", home], stock: ["재고 현황", stock], buy: ["입고 등록", buy], calc: ["마진계산기 (쿠팡)", calcTab], orders: ["쿠팡 주문", orders] };
const state = { tab: store.get("tab", "home"), month: null, options: null };

function go(tab) {
  if (!TABS[tab]) tab = "home";
  state.tab = tab; store.set("tab", tab);
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $("#title").textContent = TABS[tab][0];
  window.scrollTo(0, 0);
  view.innerHTML = spin();
  TABS[tab][1]().catch(fail);
}
document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
$("#refresh").onclick = () => { state.options = null; go(state.tab); };

// ------------------------------------------------------------------ 로그인
function showLogin(msg = "") {
  $("#tabs").hidden = true; $("#refresh").hidden = true; $("#title").textContent = "";
  if (!api.configured()) {
    view.innerHTML = `<div class="card login"><h2>설정 필요</h2><p class="muted">config.js 에 Supabase 주소·공개 키가 아직 없습니다.</p></div>`;
    return;
  }
  view.innerHTML = `<form class="login card" id="lf" autocomplete="on">
    <img class="logo" src="icon-192.png" alt="">
    <h2>sendit</h2><p class="muted" style="text-align:center;margin-top:0">재고·마진·쿠팡 주문 (휴대폰)</p>
    <label class="f"><span>이메일</span><input class="in" type="email" name="email" autocomplete="username" required value="${esc(api.email() || store.get("email", ""))}"></label>
    <label class="f"><span>비밀번호</span><input class="in" type="password" name="pw" autocomplete="current-password" required></label>
    <div class="err" id="lerr">${esc(msg)}</div>
    <button class="btn">로그인</button>
    <button class="btn ghost" type="button" id="forgot" style="margin-top:8px">비밀번호를 잊었어요</button>
  </form>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target; const b = f.querySelector(".btn"); b.disabled = true; $("#lerr").textContent = "";
    try { await api.login(f.email.value, f.pw.value); store.set("email", f.email.value.trim()); start(); }
    catch (err) { $("#lerr").textContent = err.message; b.disabled = false; }
  };
  $("#forgot").onclick = async () => {
    const mail = $("#lf").email.value.trim();
    if (!mail) return ($("#lerr").textContent = "이메일을 먼저 넣어 주세요.");
    try { await api.sendReset(mail); toast("비밀번호 재설정 메일을 보냈습니다. 메일의 링크를 눌러 주세요.", 4000); }
    catch (err) { $("#lerr").textContent = err.message; }
  };
}

function showSetPassword(type) {
  $("#tabs").hidden = true; $("#refresh").hidden = true;
  view.innerHTML = `<form class="login card" id="pf">
    <img class="logo" src="icon-192.png" alt="">
    <h2>${type === "recovery" ? "새 비밀번호" : "비밀번호 정하기"}</h2>
    <p class="muted" style="text-align:center;margin-top:0">${esc(api.email() || "")} 휴대폰 로그인에 쓸 비밀번호 (6자 이상)</p>
    <label class="f"><span>비밀번호</span><input class="in" type="password" name="pw" autocomplete="new-password" minlength="6" required></label>
    <label class="f"><span>한 번 더</span><input class="in" type="password" name="pw2" autocomplete="new-password" minlength="6" required></label>
    <div class="err" id="perr"></div><button class="btn">저장하고 시작</button></form>`;
  $("#pf").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.pw.value !== f.pw2.value) return ($("#perr").textContent = "두 비밀번호가 다릅니다.");
    try { await api.setPassword(f.pw.value); toast("비밀번호를 저장했습니다."); start(); }
    catch (err) { $("#perr").textContent = err.message; }
  };
}

function start() {
  $("#tabs").hidden = false; $("#refresh").hidden = false;
  go(state.tab);
}

// ------------------------------------------------------------------ 홈: 오늘·이번 달 마진, 일별, 최근 6개월
async function home() {
  const d = await api.rpc("m_home", { p_month: state.month });
  const t = d.today_row || {};
  const days = d.days || [];
  const sum = (k) => days.reduce((a, x) => a + n(x[k]), 0);
  const mDate = new Date(d.month + "T00:00:00");
  const isThis = d.month.slice(0, 7) === d.today.slice(0, 7);
  const list = days.filter((x) => n(x.lines) || n(x.canceled)).sort((a, b) => (a.d < b.d ? 1 : -1));
  view.innerHTML = `
    <div class="card hero">
      <div class="label">오늘 마진 · ${kday(d.today)}</div>
      <div class="big num">${won(t.margin)}원</div>
      <div class="sub">판매 ${n(t.lines)}건 · 상품 ${n(t.qty)}개 · 실결제 ${won(t.paid)}원</div>
    </div>
    <div class="monthbar">
      <button class="pill" id="prev">◀</button><b>${mDate.getFullYear()}년 ${mDate.getMonth() + 1}월</b>
      <button class="pill" id="next" ${isThis ? "disabled" : ""}>▶</button>
    </div>
    <div class="card">
      <div class="row between"><span class="muted">${isThis ? "이번 달" : "이 달"} 마진</span>
        <span class="b num" style="font-size:22px">${won(sum("margin"))}원</span></div>
      <div class="grid3" style="margin-top:8px">
        <div class="stat"><div class="k">판매</div><div class="v num">${sum("lines")}건</div></div>
        <div class="stat"><div class="k">실결제</div><div class="v num">${won(sum("paid"))}</div></div>
        <div class="stat"><div class="k">정산</div><div class="v num">${won(sum("settle"))}</div></div>
        <div class="stat"><div class="k">구매가</div><div class="v num">${won(sum("cost"))}</div></div>
        <div class="stat"><div class="k">마진율</div><div class="v num">${pct(sum("margin"), sum("paid"))}</div></div>
        <div class="stat"><div class="k">상품 수</div><div class="v num">${sum("qty")}개</div></div>
      </div>
      <button class="btn ghost" id="mbook" style="margin-top:10px">📒 이 달 장부 보기</button>
    </div>
    <h3 style="margin:14px 4px 6px;font-size:15px">일별 (누르면 그날 장부)</h3>
    <div class="list">${list.length ? list.map((x) => `
      <button class="item ${x.d === d.today ? "today" : ""}" data-day="${x.d}">
        <span class="grow">${kday(x.d)}${x.d === d.today ? ' <span class="badge blue">오늘</span>' : ""}<br>
          <span class="muted small">${n(x.lines)}건 · ${n(x.qty)}개 · 실결제 ${won(x.paid)}${n(x.canceled) ? ` · 취소 ${n(x.canceled)}` : ""}</span></span>
        <span class="num b ${n(x.margin) < 0 ? "neg" : ""}">${won(x.margin)}</span><span class="chev">›</span>
      </button>`).join("") : `<div class="empty">이 달 판매가 없습니다.<br><span class="small">매출 = 쿠팡에 송장을 넣은 주문만</span></div>`}
    </div>
    <h3 style="margin:14px 4px 6px;font-size:15px">최근 6개월</h3>
    <div class="list">${(d.months || []).map((m) => `
      <button class="item" data-month="${m.m}">
        <span class="grow">${m.m.slice(0, 4)}년 ${Number(m.m.slice(5, 7))}월<br><span class="muted small">${n(m.lines)}건 · 실결제 ${won(m.paid)} · 마진율 ${pct(m.margin, m.paid)}</span></span>
        <span class="num b ${n(m.margin) < 0 ? "neg" : ""}">${won(m.margin)}</span><span class="chev">›</span>
      </button>`).join("")}
    </div>
    <div class="card"><div class="row between"><span class="muted">남은 재고</span>
      <span class="num"><b>${n(d.stock?.products)}</b>종 · <b>${n(d.stock?.qty)}</b>개 · 실매입가 ${won(d.stock?.value)}원</span></div></div>
    <div class="row between muted small" style="padding:6px 4px">
      <span>${esc(api.email())} · 택배비 ${won(d.ship_fee)}원</span><button class="pill" id="logout">로그아웃</button></div>`;
  const shift = (k) => { const x = new Date(mDate); x.setMonth(x.getMonth() + k); state.month = ymd(x); go("home"); };
  $("#prev").onclick = () => shift(-1);
  $("#next").onclick = () => !isThis && shift(1);
  view.querySelectorAll("[data-day]").forEach((b) => (b.onclick = () => bookSheet(b.dataset.day, b.dataset.day)));
  view.querySelectorAll("[data-month]").forEach((b) => (b.onclick = () => { state.month = b.dataset.month; go("home"); }));
  const last = new Date(mDate.getFullYear(), mDate.getMonth() + 1, 0);
  $("#mbook").onclick = () => bookSheet(d.month, ymd(last));
  $("#logout").onclick = async () => { if (confirm("로그아웃할까요?")) { await api.logout(); showLogin(); } };
}

async function bookSheet(from, to) {
  const title = from === to ? `${kday(from)} 장부` : `${from.slice(0, 7).replace("-", "년 ")}월 장부`;
  const body = openSheet(title, spin());
  try {
    const rows = await api.rpc("m_book", { p_from: from, p_to: to, p_search: "" });
    const ok = rows.filter((r) => !r.canceled);
    const s = (k) => ok.reduce((a, r) => a + n(r[k]), 0);
    body.innerHTML = `
      <div class="card"><div class="grid2">
        <div class="stat"><div class="k">${ok.length}건${rows.length > ok.length ? ` (취소 ${rows.length - ok.length} 제외)` : ""}</div><div class="v num">판매 ${won(s("price"))}</div></div>
        <div class="stat"><div class="k">마진 · ${pct(s("margin"), s("price"))}</div><div class="v num">${won(s("margin"))}</div></div>
      </div></div>
      <div class="list">${rows.length ? rows.map((r) => `
        <div class="item ${r.canceled ? "cancel" : ""}">
          <span class="grow"><span class="ellipsis" style="display:block">${r.canceled ? "[취소] " : ""}${esc(r.product)}</span>
            <span class="muted small">${esc(r.at.slice(5))} · ${esc(r.name)} · ${n(r.qty)}개 · 구매 ${won(r.cost)} · 수수료 ${won(r.fee)}</span></span>
          <span class="right"><span class="num">${won(r.price)}</span><br><span class="num ${r.canceled ? "" : marginClass(n(r.margin))}">${won(r.margin)}</span></span>
        </div>`).join("") : `<div class="empty">판매가 없습니다.</div>`}</div>
      <p class="muted small">휴대폰에는 구매자 연락처·주소를 보내지 않습니다. 전체 장부·엑셀은 PC에서.</p>`;
  } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ 재고
async function stock() {
  const q = store.get("stock_q", ""); const zero = store.get("stock_zero", "0") === "1";
  view.innerHTML = `
    <div class="row" style="margin-bottom:10px">
      <input class="in grow" id="sq" type="search" placeholder="상품명·옵션 검색" value="${esc(q)}">
      <label class="pill row small"><input type="checkbox" id="sz" ${zero ? "checked" : ""}> 재고 0</label>
    </div><div id="slist">${spin()}</div>`;
  const load = async () => {
    store.set("stock_q", $("#sq").value); store.set("stock_zero", $("#sz").checked ? "1" : "0");
    const rows = await api.rpc("m_inventory", { p_search: $("#sq").value, p_zero: $("#sz").checked });
    const tot = rows.reduce((a, r) => a + n(r.stock), 0);
    $("#slist").innerHTML = `<p class="muted small" style="margin:0 4px 6px">${rows.length}종 · ${tot}개 (실매입가 = 입고 때 택배비 포함)</p>
      <div class="list">${rows.length ? rows.map((r) => `
        <button class="item" data-id="${r.id}" data-name="${esc(r.name)}">
          <span class="grow"><span class="ellipsis b" style="display:block">${esc(r.name)}</span>
            <span class="muted small">실매입가 ${won(r.real)} · 30일 판매 ${n(r.sold30)}${n(r.pending) ? ` · <span class="badge">미도착 ${n(r.pending)}</span>` : ""}</span></span>
          <span class="num b" style="font-size:17px">${n(r.stock)}<span class="small muted">개</span></span><span class="chev">›</span>
        </button>`).join("") : `<div class="empty">상품이 없습니다.</div>`}</div>`;
    $("#slist").querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => lotsSheet(b.dataset.id, b.dataset.name)));
  };
  let t; $("#sq").oninput = () => { clearTimeout(t); t = setTimeout(() => load().catch(fail), 350); };
  $("#sz").onchange = () => load().catch(fail);
  await load();
}

async function lotsSheet(id, name) {
  const body = openSheet(name, spin());
  try {
    const lots = await api.rpc("m_lots", { p_product: Number(id) });
    body.innerHTML = `<div class="list">${lots.map((l) => `
      <div class="item"><span class="grow">${esc(l.date)} · ${esc(l.location || "배송처 없음")}${l.buyer ? " · " + esc(l.buyer) : ""}<br>
        <span class="muted small">${n(l.qty)}개 중 남음 ${n(l.remaining)} · 총 ${won(l.total)} · 실매입가 ${won(l.real)}${l.supplier ? " · " + esc(l.supplier) : ""}${l.memo ? " · " + esc(l.memo) : ""}</span></span>
        <span class="badge ${l.delivered ? "green" : "gray"}">${l.delivered ? "도착" : "미도착"}</span></div>`).join("")}</div>`;
  } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ 입고 등록
async function options() {
  if (!state.options) state.options = await api.rpc("m_options");
  return state.options;
}

async function buy() {
  const o = await options();
  const keep = JSON.parse(store.get("buy_keep", "{}"));
  const names = [...new Set(o.products.map((p) => p.name))];
  view.innerHTML = `
    <form class="card" id="bf" autocomplete="off">
      <label class="f"><span>입고일자</span><input class="in" type="date" name="date" value="${ymd(new Date())}" required></label>
      <label class="f"><span>상품명</span><input class="in" name="name" list="dl-names" required placeholder="예: 토리든 다이브인 세럼"></label>
      <label class="f"><span>옵션</span><input class="in" name="option" list="dl-opts" placeholder="예: 50ml (없으면 비움)"></label>
      <div class="grid2">
        <label class="f"><span>매입금액 (총액)</span><input class="in" name="total" inputmode="numeric" required placeholder="예: 2만5천"></label>
        <label class="f"><span>개수</span><input class="in" name="qty" type="number" inputmode="numeric" min="1" value="1" required></label>
      </div>
      <div class="preview" id="bprev"></div>
      <div class="f"><span class="muted small">배송처</span>
        <div class="chips" id="locs">${o.locations.map((l) => `<button type="button" class="chip ${keep.location === l ? "on" : ""}" data-v="${esc(l)}">${esc(l)}</button>`).join("")}
          <button type="button" class="chip dream ${keep.dream ? "on" : ""}" id="dream">🚚 오늘드림</button></div>
        <p class="muted small" style="margin:4px 0 10px">오늘드림 끔 = 일반 택배 · 켬 = 올리브영 배송</p></div>
      <label class="f"><span>구매아이디</span><select class="in" name="buyer"><option value="">(없음)</option>
        ${o.buyers.map((b) => `<option ${keep.buyer === b ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
      <label class="f"><span>매입처</span><input class="in" name="supplier" list="dl-sup" value="${esc(keep.supplier || "")}"></label>
      <label class="f"><span>메모</span><input class="in" name="memo"></label>
      <label class="switch"><span>도착함 (재고 동기화에 들어감)</span><input type="checkbox" name="delivered"></label>
      <div class="err" id="berr"></div>
      <button class="btn" id="bsave">입고 등록</button>
      <datalist id="dl-names">${names.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
      <datalist id="dl-opts"></datalist>
      <datalist id="dl-sup">${o.suppliers.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    </form>
    <h3 style="margin:14px 4px 6px;font-size:15px">최근 입고</h3><div id="recent">${spin()}</div>`;
  const f = $("#bf");
  let loc = keep.location || ""; let dream = !!keep.dream;
  $("#locs").querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => {
    loc = loc === b.dataset.v ? "" : b.dataset.v;
    $("#locs").querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x.dataset.v === loc));
  }));
  $("#dream").onclick = () => { dream = !dream; $("#dream").classList.toggle("on", dream); };
  const prev = () => {
    const tot = parseWon(f.total.value); const q = Number(f.qty.value);
    $("#bprev").innerHTML = tot != null && q > 0
      ? `개당 매입가 <b class="num">${won(tot / q)}</b> + 택배비 ${won(o.ship_fee)} = 실매입가 <b class="num">${won(Math.round((tot / q) * 100) / 100 + n(o.ship_fee))}</b>원`
      : `<span class="muted">매입금액·개수를 넣으면 개당 실매입가(택배비 ${won(o.ship_fee)}원 포함)가 보입니다.</span>`;
  };
  f.total.oninput = prev; f.qty.oninput = prev; prev();
  f.name.oninput = () => {
    const opts = o.products.filter((p) => p.name === f.name.value.trim() && p.option).map((p) => p.option);
    $("#dl-opts").innerHTML = opts.map((x) => `<option value="${esc(x)}">`).join("");
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const tot = parseWon(f.total.value); const q = Number(f.qty.value);
    if (!f.name.value.trim()) return ($("#berr").textContent = "상품명을 입력해 주세요.");
    if (tot == null) return ($("#berr").textContent = "매입금액을 숫자로 넣어 주세요. (예: 25000, 2만5천)");
    if (!(q > 0)) return ($("#berr").textContent = "개수는 1 이상이어야 합니다.");
    const label = `${f.name.value.trim()}${f.option.value.trim() ? " / " + f.option.value.trim() : ""}`;
    if (!confirm(`입고 등록할까요?\n\n${label}\n${q}개 · 총 ${won(tot)}원\n${loc || "배송처 없음"}${dream ? " + 오늘드림" : ""}`)) return;
    $("#bsave").disabled = true; $("#berr").textContent = "";
    try {
      await api.rpc("m_add_purchase", { p: {
        purchase_date: f.date.value, name: f.name.value, option: f.option.value, total_amount: tot, quantity: q,
        location: loc, today_dream: dream, buyer: f.buyer.value, supplier: f.supplier.value, memo: f.memo.value,
        delivered: f.delivered.checked } });
      store.set("buy_keep", JSON.stringify({ location: loc, dream, buyer: f.buyer.value, supplier: f.supplier.value }));
      toast(`등록했습니다: ${label} ${q}개`);
      state.options = null;
      f.name.value = ""; f.option.value = ""; f.total.value = ""; f.qty.value = "1"; f.memo.value = ""; f.delivered.checked = false; prev();
      recent();
    } catch (err) { $("#berr").textContent = err.message; }
    $("#bsave").disabled = false;
  };
  const recent = async () => {
    const rows = await api.rpc("m_recent_purchases", { p_limit: 20 });
    $("#recent").innerHTML = `<div class="list">${rows.length ? rows.map((r) => `
      <div class="item"><span class="grow"><span class="ellipsis b" style="display:block">${esc(r.name)}${r.option ? " / " + esc(r.option) : ""}</span>
        <span class="muted small">${esc(r.date)} · ${n(r.qty)}개 · ${won(r.total)}원 · ${esc(r.location || "-")}${r.buyer ? " · " + esc(r.buyer) : ""}</span></span>
        <button class="chip ${r.delivered ? "on" : ""}" data-id="${r.id}" data-d="${r.delivered ? 1 : 0}">${r.delivered ? "도착" : "미도착"}</button></div>`).join("")
      : `<div class="empty">입고가 없습니다.</div>`}</div>`;
    $("#recent").querySelectorAll("[data-id]").forEach((b) => (b.onclick = async () => {
      const to = b.dataset.d !== "1";
      try { await api.rpc("m_set_delivered", { p_id: Number(b.dataset.id), p_delivered: to }); toast(to ? "도착으로 바꿨습니다." : "미도착으로 바꿨습니다."); recent(); }
      catch (err) { toast(err.message); }
    }));
  };
  recent().catch(fail);
}

// ------------------------------------------------------------------ 마진계산기 (PC 마진계산기와 같은 표 calc_rows)
const catOptions = (sel) => `<option value="">카테고리 고르기 ▾</option>` +
  CATEGORIES.map(([name, rate]) => `<option value="${esc(name)}" ${name === sel ? "selected" : ""}>${esc(name)} ${rate}%</option>`).join("");

async function calcTab() {
  const o = await options();
  let ship = n(store.get("calc_ship", o.ship_fee));
  let minM = n(store.get("calc_min", 1000));
  let byCost = store.get("calc_cost_basis", "0") === "1";
  const rows = await api.rpc("m_calc_rows");
  for (const r of rows) {
    if (r.category && BY_NAME[r.category] != null) r.rate = BY_NAME[r.category];
    r.auto = false;
    if (!r.category) { const g = guessCategory(r.name); if (g) { r.category = g; r.rate = BY_NAME[g]; r.auto = true; } }
  }
  // (매입가, 택배비) — 기본 = 실매입가(택배비 포함), [매입가 기준] = 매입가 + 위 택배비
  const costShip = (r) => byCost ? [n(r.cost), ship] : [r.product_id ? n(r.real ?? r.cost) : n(r.cost) + ship, 0];
  view.innerHTML = `
    <div class="card"><div class="calc-head">
      <label class="f" style="margin:0"><span>택배비 (모든 줄)</span><input class="in edit" id="cship" inputmode="numeric" value="${won(ship)}"></label>
      <label class="f" style="margin:0"><span>최소 마진</span><input class="in edit" id="cmin" inputmode="numeric" value="${won(minM)}"></label></div>
      <label class="switch" style="margin-top:6px"><span>매입가 기준 <span class="muted small">(끄면 실매입가 = 택배비 포함)</span></span><input type="checkbox" id="cbasis" ${byCost ? "checked" : ""}></label>
      <div class="muted small" id="csum"></div></div>
    <div id="crows"></div>
    <div class="btns"><button class="btn" id="cadd">📦 내 상품에서 추가</button><button class="btn ghost" id="cfree">＋ 직접 입력 줄</button></div>
    <p class="muted small">수수료 = 쿠팡 수수료표 % × 1.1 (부가세 포함) · 정산 = 판매가 × (1 − 율) 원 단위 버림 · 줄·판매가는 PC 마진계산기와 같이 저장</p>`;

  const card = (r) => {
    const [c, s] = costShip(r);
    const res = r.rate != null && n(r.price) ? calc(r.price, c, s, r.rate) : null;
    const floor = r.rate != null ? minPrice(c, s, r.rate, minM) : null;
    const room = floor != null && n(r.price) ? n(r.price) - floor : null;
    const costLabel = byCost ? "매입가" : "실매입가";
    return `<div class="card calc-card" data-id="${r.id}">
      <div class="row between"><span class="name grow ellipsis">${r.product_id ? "📦 " : ""}${r.product_id ? esc(r.name) : ""}</span>
        <button class="icon-btn dark" data-del title="줄 삭제">🗑</button></div>
      ${r.product_id ? "" : `<input class="in edit" data-k="name" placeholder="상품명 (직접 입력)" value="${esc(r.name)}" style="margin-bottom:6px">`}
      <select class="in ${r.auto ? "auto" : ""}" data-k="cat">${catOptions(r.category)}</select>
      ${r.auto ? `<div class="auto small">· 자동 (상품명으로 추측 — 맞으면 그대로 골라 주세요)</div>` : ""}
      <div class="grid2" style="margin-top:6px">
        <label class="f" style="margin:0"><span>${costLabel}${r.product_id ? ` <span class="small">(${r.stock ? "재고 " + n(r.stock) + "개 평균" : "최근 입고"})</span>` : ""}</span>
          ${r.product_id ? `<div class="in num">${won(c)}</div>` : `<input class="in edit num" data-k="cost" inputmode="numeric" value="${won(c)}">`}</label>
        <label class="f" style="margin:0"><span>판매가</span><input class="in edit num" data-k="price" inputmode="numeric" value="${n(r.price) ? won(r.price) : ""}" placeholder="판매가"></label>
      </div>
      <div class="res">
        <div class="stat"><div class="k">수수료 ${r.rate != null ? realRate(r.rate) + "%" : ""}</div><div class="v num">${res ? won(res.fee) : "-"}</div></div>
        <div class="stat"><div class="k">정산</div><div class="v num">${res ? won(res.settle) : "-"}</div></div>
        <div class="stat"><div class="k">마진 · ${res && res.marginRate != null ? res.marginRate.toFixed(2) + "%" : ""}</div><div class="v num ${res ? marginClass(res.margin) : ""}">${res ? won(res.margin) : "-"}</div></div>
      </div>
      <div class="row between" style="margin-top:8px">
        <span>🎯 최저 판매가 <span class="floor num">${floor != null ? won(floor) + "원" : r.rate == null ? '<span class="muted small">카테고리 필요</span>' : "-"}</span></span>
        <span class="num ${room != null && room < 0 ? "neg b" : "muted"}">${room == null ? "" : room < 0 ? `⚠ ${won(room)}` : `${won(room)} 더 내릴 수 있음`}</span>
      </div></div>`;
  };
  const draw = () => {
    $("#crows").innerHTML = rows.length ? rows.map(card).join("") : `<div class="card empty">표가 비어 있습니다.<br>아래 버튼으로 상품을 추가하세요.</div>`;
    const low = rows.filter((r) => { if (r.rate == null || !n(r.price)) return false; const [c, s] = costShip(r); return n(r.price) < minPrice(c, s, r.rate, minM); }).length;
    const need = rows.filter((r) => r.rate == null).length;
    const auto = rows.filter((r) => r.auto).length;
    $("#csum").innerHTML = `${rows.length}줄${need ? ` · 카테고리 필요 ${need}` : ""}${auto ? ` · <span class="auto">자동 매칭 ${auto}</span>` : ""}${low ? ` · <span class="neg b">⚠ 최저 판매가보다 낮은 줄 ${low}</span>` : ""}`;
    $("#crows").querySelectorAll(".calc-card").forEach(bind);
  };
  const save = async (r, p) => { try { await api.rpc("m_calc_update", { p_id: r.id, p }); } catch (e) { toast(e.message); } };
  const bind = (el) => {
    const r = rows.find((x) => String(x.id) === el.dataset.id);
    el.querySelector("[data-del]").onclick = async () => {
      if (!confirm(`이 줄을 지울까요?\n${r.name || "(이름 없음)"}\n(입고·카테고리 기억은 그대로)`)) return;
      await api.rpc("m_calc_delete", { p_id: r.id }); rows.splice(rows.indexOf(r), 1); draw();
    };
    el.querySelector("[data-k=cat]").onchange = async (e) => {
      const v = e.target.value; if (!v) return;
      r.category = v; r.rate = BY_NAME[v]; r.auto = false; draw(); await save(r, { category: v, rate: r.rate });
    };
    const price = el.querySelector("[data-k=price]");
    price.onchange = async () => { const v = parseWon(price.value) ?? 0; r.price = v; draw(); await save(r, { price: v }); };
    const nm = el.querySelector("[data-k=name]");
    if (nm) nm.onchange = async () => {
      r.name = nm.value.trim();
      if (!r.category || r.auto) { const g = guessCategory(r.name); r.category = g; r.rate = g ? BY_NAME[g] : null; r.auto = !!g; }
      draw(); await save(r, { name: r.name });
    };
    const cost = el.querySelector("[data-k=cost]");
    if (cost) cost.onchange = async () => {
      const v = parseWon(cost.value) ?? 0; r.cost = Math.max(0, byCost ? v : v - ship); draw(); await save(r, { cost: r.cost });
    };
  };
  $("#cship").onchange = (e) => { ship = parseWon(e.target.value) ?? 0; store.set("calc_ship", ship); e.target.value = won(ship); draw(); };
  $("#cmin").onchange = (e) => { minM = parseWon(e.target.value) ?? 0; store.set("calc_min", minM); e.target.value = won(minM); draw(); };
  $("#cbasis").onchange = (e) => { byCost = e.target.checked; store.set("calc_cost_basis", byCost ? "1" : "0"); draw(); };
  $("#cfree").onclick = async () => { await api.rpc("m_calc_add_free", { p_name: "", p_cost: 0 }); go("calc"); };
  $("#cadd").onclick = () => pickProducts(new Set(rows.filter((r) => r.product_id).map((r) => r.product_id)));
  draw();
}

async function pickProducts(have) {
  const body = openSheet("내 상품에서 추가", spin());
  try {
    const all = await api.rpc("m_inventory", { p_search: "", p_zero: true });
    body.innerHTML = `<input class="in" id="pq" type="search" placeholder="검색" style="margin-bottom:8px">
      <label class="switch"><span class="small">재고 0 상품도 보기</span><input type="checkbox" id="pz"></label>
      <div class="list" id="pl"></div><button class="btn" id="padd">고른 상품 추가</button>`;
    const chosen = new Set();
    const draw = () => {
      const q = $("#pq").value.trim().toLowerCase(); const z = $("#pz").checked;
      const rows = all.filter((r) => (z || n(r.stock) > 0) && (!q || r.name.toLowerCase().includes(q)));
      $("#pl").innerHTML = rows.map((r) => `<label class="item"><input type="checkbox" data-id="${r.id}" ${have.has(r.id) ? "disabled checked" : chosen.has(r.id) ? "checked" : ""}>
        <span class="grow"><span class="ellipsis" style="display:block">${esc(r.name)}</span><span class="muted small">재고 ${n(r.stock)} · 실매입가 ${won(r.real)}${have.has(r.id) ? " · (이미 표에 있음)" : ""}</span></span></label>`).join("") || `<div class="empty">상품이 없습니다.</div>`;
      $("#pl").querySelectorAll("input[data-id]").forEach((c) => (c.onchange = () => { const id = Number(c.dataset.id); c.checked ? chosen.add(id) : chosen.delete(id); $("#padd").textContent = `고른 상품 ${chosen.size}개 추가`; }));
    };
    $("#pq").oninput = draw; $("#pz").onchange = draw; draw();
    $("#padd").onclick = async () => {
      if (!chosen.size) return toast("추가할 상품을 골라 주세요.");
      const k = await api.rpc("m_calc_add_products", { p_ids: [...chosen] });
      closeSheet(); toast(`${k}줄 추가했습니다.`); go("calc");
    };
  } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ 쿠팡 주문 (PC가 저장한 사본)
async function orders() {
  const d = await api.rpc("m_orders");
  const rows = d.rows || [];
  const s = (k) => rows.reduce((a, r) => a + n(r[k]), 0);
  const known = rows.filter((r) => r.margin != null);
  view.innerHTML = `
    <div class="card">
      <div class="b">총 ${s("boxes")}건 | 송장:${rows.length}장 | 상품:${s("qty")}개</div>
      <div class="muted small" style="margin-top:4px">실결제 ${won(s("paid"))} · 정산예정 ${won(s("settle"))} · 예상마진 ${won(known.reduce((a, r) => a + n(r.margin), 0))}${known.length < rows.length ? ` (계산 못 한 ${rows.length - known.length}줄 빼고)` : ""}</div>
      <div class="muted small" style="margin-top:6px">⏱ PC에서 마지막으로 불러온 시각: <b>${esc(d.at || "아직 없음")}</b><br>
        쿠팡 연결된 PC에서 sendit 이 켜져 있으면 10분마다 바뀝니다. 송장 전 주문이라 매출 아님 (참고용)</div>
    </div>
    <div class="list">${rows.length ? rows.map((r) => `
      <div class="item ${n(r.qty) > 1 ? "hl" : ""}">
        <span class="grow"><span class="b">${esc(r.name)}</span> <span class="badge ${/준비/.test(r.status) ? "blue" : ""}">${esc(r.status)}</span>${r.booked_before ? ' <span class="badge gray">전에 접수</span>' : ""}<br>
          <span class="small" style="display:block;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${esc(r.product)}</span>
          <span class="muted small">${esc(r.ordered_at)} · 실결제 ${won(r.paid)} · 정산 ${won(r.settle)}</span></span>
        <span class="right"><span class="${n(r.qty) > 1 ? "qty2" : "b"} num">${n(r.qty)}개</span><br>
          ${r.margin == null ? `<span class="muted small">${esc(r.margin_note || "-")}</span>` : `<span class="num b ${n(r.margin) < 0 ? "neg" : "pos"}">${won(r.margin)}</span>`}</span>
      </div>`).join("") : `<div class="empty">발송 대기 중인 쿠팡 주문이 없습니다.</div>`}</div>
    <p class="muted small">택배 접수 파일·송장 전송은 쿠팡에 등록된 PC에서만 할 수 있습니다.</p>`;
}

// ------------------------------------------------------------------ 시작
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
try {
  const type = api.takeLinkSession();
  if (type === "invite" || type === "recovery") showSetPassword(type);
  else if (api.loggedIn()) start();
  else showLogin();
} catch (e) { showLogin(e.message); }
