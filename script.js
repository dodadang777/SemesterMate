(() => {
"use strict";

const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const warning = document.querySelector("#storage-warning");
const announcement = document.querySelector("#announcement");
const storageKey = "semestermate.v1";
const views = ["dashboard", "grades", "planner"];
const colors = { "청록": "#157367", "파랑": "#315d99", "보라": "#76519a", "갈색": "#93532e", "회색": "#576568" };
const scoreFormat = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 4 });
const longDate = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" });
const shortDate = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" });
let state = loadState();
let selectedCourse = "";
let filters = { course: "", status: "" };
let previousView = "";
let plannerDraft = null;

function loadState() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { courses: [], events: [], grades: {} };
    const data = JSON.parse(raw);
    if (Array.isArray(data.courses) && Array.isArray(data.events) && data.grades && typeof data.grades === "object") return data;
    throw new Error("Invalid data");
  } catch {
    warn("저장된 데이터를 불러올 수 없습니다. 이전 데이터가 필요한 경우 새 정보를 저장하기 전에 브라우저의 저장 상태를 확인해 주세요.");
    return { courses: [], events: [], grades: {} };
  }
}

function warn(message) {
  warning.textContent = message;
  warning.hidden = false;
}

function save(message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    warning.hidden = true;
    announcement.textContent = message;
  } catch {
    warn("이 브라우저에서 저장할 수 없습니다. 현재 화면에는 반영되지만 새로고침하면 변경 사항이 사라질 수 있습니다.");
  }
}

function makeId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join("-");
}

function escape(value) {
  const chars = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, char => chars[char]);
}

function dateInput(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

function dateObject(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(12, 0, 0, 0);
  return date;
}

function addDays(days) {
  const date = dateObject(dateInput());
  date.setDate(date.getDate() + days);
  return dateInput(date);
}

function calendarNumber(iso) {
  // Compare calendar components in UTC to avoid 23- or 25-hour local days.
  const utc = new Date(0);
  const [year, month, day] = iso.split("-").map(Number);
  utc.setUTCFullYear(year, month - 1, day);
  return utc.getTime() / 86400000;
}

function dueStatus(event) {
  if (event.done) return { label: "완료", tone: "done" };
  const days = calendarNumber(event.date) - calendarNumber(dateInput());
  if (days < 0) return { label: `D+${-days} · 기한 지남`, tone: "late" };
  return { label: days === 0 ? "D-day" : `D-${days}`, tone: "" };
}

function sortEvents(events) {
  return [...events].sort((a, b) => Number(a.done) - Number(b.done) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "ko"));
}

function getCourse(id) {
  return state.courses.find(course => course.id === id);
}

function number(value) {
  return scoreFormat.format(value);
}

function gradeResult(grade) {
  // Inputs have at most two decimals. Work in integers until the final division.
  const units = value => Math.round(Number(value) * 100);
  const accumulated = grade.rows.reduce((sum, row) => sum + units(row.score) * units(row.weight), 0);
  const numerator = units(grade.target) * 10000 - accumulated;
  const remaining = units(grade.remaining);
  const status = numerator <= 0 ? "secure" : numerator > remaining * 10000 ? "unreachable" : "possible";
  return { earned: accumulated / 1000000, required: Math.max(0, numerator / (remaining * 100)), status };
}

function gradeTag(result) {
  if (result.status === "unreachable") return "달성 불가";
  if (result.status === "secure") return "최소 0점";
  return `${number(result.required)}점 필요`;
}

function courseLabel(course) {
  const color = colors[course.color] || colors["청록"];
  return `<span class="dot" style="--dot:${color}" aria-hidden="true"></span>${escape(course.name)}`;
}

function option(value, label, current) {
  return `<option value="${escape(value)}"${value === current ? " selected" : ""}>${escape(label)}</option>`;
}

function courseOptions(current, placeholder) {
  return option("", placeholder, current) + state.courses.map(course => option(course.id, course.name, current)).join("");
}

function field(label, name, control, value = "", extra = "") {
  const props = `id="${name}" name="${name}" aria-describedby="${name}-error"`;
  const input = control.startsWith("<") ? `<select ${props}>${control}</select>` :
    `<input ${props} type="${control}" value="${escape(value)}" ${extra}>`;
  return `<label class="field" for="${name}"><span>${label}</span>${input}<span id="${name}-error" class="field-error"></span></label>`;
}

function textField(label, name, value) {
  return field(label, name, "text", value, 'maxlength="70"');
}

function numericField(label, name, value) {
  return field(label, name, "number", value, 'step="0.01" inputmode="decimal"');
}

function button(label, action, id = "", variant = "") {
  return `<button type="button" class="btn ${variant}" data-action="${action}" data-id="${escape(id)}">${label}</button>`;
}

function empty(message, action = "") {
  return `<div class="empty"><p>${message}</p>${action}</div>`;
}

function route() {
  const hash = location.hash.slice(1);
  return views.includes(hash) ? hash : "dashboard";
}

function render({ focusHeading = false } = {}) {
  const current = route();
  if (current !== previousView) {
    plannerDraft = null;
    previousView = current;
  }
  document.querySelectorAll("nav a").forEach(link => {
    if (link.hash === `#${current}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (!getCourse(selectedCourse)) selectedCourse = state.courses[0]?.id || "";
  app.innerHTML = { dashboard: dashboardView, grades: gradesView, planner: plannerView }[current]();
  if (focusHeading) document.querySelector("h1").focus();
}

function heading(title, subtitle, action = "") {
  return `<div class="page-head"><div><h1 tabindex="-1">${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}

function eventCard(event, editable = false) {
  const course = getCourse(event.courseId);
  const due = dueStatus(event);
  const grade = state.grades[event.courseId];
  const linked = event.type === "exam" && grade?.examId === event.id ? gradeResult(grade) : null;
  const controls = editable ? `<div class="actions">
    ${button(event.done ? "완료 취소" : "완료", "toggle-event", event.id, "small")}
    ${button("수정", "edit-event", event.id, "small")}
    ${button("삭제", "remove-event", event.id, "small text-danger")}
  </div>` : "";
  return `<div class="item ${editable ? "planner-item" : ""}">
    <div class="item-main"><p class="item-title">${escape(event.title)}</p>
    <p class="item-meta">${course ? courseLabel(course) : ""} · ${event.type === "exam" ? "시험" : "과제"} · <time datetime="${escape(event.date)}">${shortDate.format(dateObject(event.date))}</time></p>
    ${linked ? `<p class="item-result ${linked.status === "unreachable" ? "late" : ""}">목표 ${number(grade.target)}점 · <strong>${gradeTag(linked)}</strong></p>` : ""}
    </div><span class="badge ${due.tone}">${due.label}</span>${controls}</div>`;
}

function dashboardView() {
  const today = dateInput();
  const pending = sortEvents(state.events.filter(event => !event.done));
  const late = pending.filter(event => event.date < today);
  const upcoming = pending.filter(event => event.date >= today);
  const complete = state.events.length - pending.length;
  const percent = state.events.length ? Math.round(100 * complete / state.events.length) : 0;
  const items = (events, message, action) => events.length ? events.map(event => eventCard(event)).join("") : empty(message, action);
  const next = upcoming[0];
  const stats = [
    ["미완료 일정", pending.length, "건", ""],
    ["가장 가까운 일정", next ? dueStatus(next).label : "—", "", ""],
    ["기한 지난 일정", late.length, "건", late.length ? "late" : ""],
    ["전체 완료율", percent, "%", ""]
  ];
  const courses = state.courses.map(course => {
    const grade = state.grades[course.id];
    return `<div class="course-tile"><h3>${courseLabel(course)}</h3><p class="item-meta">${grade ? `목표 ${number(grade.target)}점 · ${gradeTag(gradeResult(grade))}` : "저장된 계산 결과 없음"}</p>${button("성적 보기", "view-grade", course.id, "small")}</div>`;
  }).join("");
  return `<section aria-label="대시보드">
  <div class="hero"><div><p class="date">${longDate.format(new Date())}</p><h1 tabindex="-1">대시보드</h1><p class="intro">과제 마감일과 시험 목표 점수를 한곳에서 확인하세요.</p></div>
  <div class="actions">${!state.courses.length ? button("예시 데이터 불러오기", "load-demo", "", "ghost-light") : ""}
  ${state.courses.length ? '<a href="#planner" class="btn light">+ 일정 추가</a>' : button("+ 과목 추가", "add-course", "", "light")}</div></div>
  <dl class="stats">${stats.map(([label, value, unit, tone]) => `<div class="stat ${tone}"><dt>${label}</dt><dd>${value}<small>${unit}</small></dd></div>`).join("")}</dl>
  <div class="work-grid">
    <div class="card"><div class="card-head"><h2>과제·시험 일정</h2><a class="link" href="#planner">플래너 열기</a></div>
    <div class="stack"><h3 class="group-title">다가오는 일정</h3>${items(upcoming, "다가오는 일정이 없습니다.", state.courses.length ? '<a class="btn small" href="#planner">일정 추가</a>' : "")}
    <h3 class="group-title">기한 지난 일정</h3>${items(late, "기한이 지난 미완료 일정이 없습니다.", "")}</div></div>
    <div class="card"><div class="card-head"><h2>과목별 성적</h2><a class="link" href="#grades">계산기 열기</a></div>
    ${courses || empty("과목을 등록하면 목표 점수를 계산할 수 있습니다.", button("과목 추가", "add-course", "", "small"))}</div>
  </div></section>`;
}

function assessment(row = {}, key = makeId()) {
  return `<div class="assessment" data-row="${key}">
    ${textField("평가 이름", `${key}-label`, row.label)}
    ${numericField("점수 (점)", `${key}-score`, row.score)}
    ${numericField("반영 비율 (%)", `${key}-weight`, row.weight)}
    ${button("삭제", "remove-row", key, "small text-danger")}
  </div>`;
}

function resultCard(grade) {
  if (!grade) return empty("평가 비율과 점수를 입력하고 계산을 누르세요.");
  const result = gradeResult(grade);
  const label = { secure: "현재까지 반영한 점수로 목표 달성", possible: "목표 달성 가능", unreachable: "100점 만점 기준으로 달성 불가" }[result.status];
  return `<div class="result"><p class="hint">${escape(grade.remainingName)} 필요 점수</p>
  <p class="result-value ${result.status === "unreachable" ? "late" : ""}">${number(result.required)}점</p>
  <p>${label}</p></div><div class="math">
  <p>현재 확보한 점수 = ${grade.rows.length ? grade.rows.map(row => `${number(row.score)} × ${number(row.weight / 100)}`).join(" + ") : "0"} = ${number(result.earned)}점</p>
  <p>(${number(grade.target)} − ${number(result.earned)}) ÷ ${number(grade.remaining / 100)}${result.status === "secure" ? " → 최소 0점" : ` ≈ ${number(result.required)}점`}</p>
  </div>`;
}

function gradesView() {
  const course = getCourse(selectedCourse);
  const addCourse = button("+ 과목 추가", "add-course", "", "primary");
  const title = heading("성적 계산기", "목표 총점을 받으려면 남은 평가에서 몇 점이 필요한지 계산하세요.", addCourse);
  if (!course) return `<section aria-label="성적 계산기">${title}${empty("성적을 계산할 과목을 먼저 등록하세요.", addCourse)}</section>`;
  const grade = state.grades[course.id];
  const exams = sortEvents(state.events.filter(event => event.courseId === course.id && event.type === "exam"));
  return `<section aria-label="성적 계산기">${title}
  <div class="work-grid"><article class="card stack"><div class="card-head"><h2>과목과 평가 항목</h2>
    <div class="actions">${button("과목 수정", "edit-course", course.id, "small")}${button("과목 삭제", "remove-course", course.id, "small text-danger")}</div></div>
  ${field("과목", "grade-course", courseOptions(course.id, "과목 선택"))}
  <form id="grade-form" novalidate>
    ${numericField("목표 총점 (점)", "target", grade?.target)}
    <div class="subhead"><h3>점수가 나온 평가</h3>${button("+ 평가 추가", "add-row", "", "small")}</div>
    <p class="hint">점수는 100점 만점으로 환산해 입력하세요. 평가 여러 개를 평균으로 묶을 때는 반영 비율을 적용한 평균을 쓰세요.</p>
    <div id="assessment-rows" class="stack">${(grade?.rows ?? [{}]).map(row => assessment(row)).join("")}</div>
    <div class="row rule">${textField("남은 평가 이름", "remaining-name", grade?.remainingName)}${numericField("남은 평가 반영 비율 (%)", "remaining", grade?.remaining)}</div>
    <p id="weight-total" class="hint" aria-live="polite"></p>
    ${field("계산 결과를 연결할 시험 (선택)", "exam-id", option("", "연결하지 않음", grade?.examId || "") + exams.map(event => option(event.id, `${event.title} (${shortDate.format(dateObject(event.date))})`, grade?.examId)).join(""))}
    <p class="hint">시험 일정은 <a class="link" href="#planner">플래너</a>에서 추가할 수 있습니다.</p>
    <div class="actions"><button class="btn primary" type="submit">계산하고 저장</button></div>
  </form></article><article class="card"><div class="card-head"><h2>계산 결과</h2></div><div id="grade-output" aria-live="polite">${resultCard(grade)}</div></article></div></section>`;
}

function plannerView() {
  const title = heading("과제·시험 플래너", "과목별 일정을 정리하고 제출하거나 치른 시험을 완료로 표시하세요.", button("+ 과목 추가", "add-course"));
  if (!state.courses.length) return `<section aria-label="과제·시험 플래너">${title}${empty("일정을 추가하려면 과목을 먼저 등록하세요.", button("과목 추가", "add-course", "", "primary"))}</section>`;
  const draft = plannerDraft;
  return `<section aria-label="과제·시험 플래너">${title}<div class="work-grid">
  <article class="card"><div class="card-head"><h2>일정 목록</h2></div>
  <div class="row filters">${field("과목 필터", "filter-course", courseOptions(filters.course, "전체 과목"))}
  ${field("상태 필터", "filter-status", option("", "전체 상태", filters.status) + option("active", "미완료", filters.status) + option("done", "완료", filters.status))}</div>
  <div class="stack" id="planner-list" aria-live="polite">${plannerItems()}</div></article>
  <article class="card"><div class="card-head"><h2>${draft?.id ? "일정 수정" : "일정 추가"}</h2></div><form id="planner-form" novalidate>
  ${field("과목", "event-course", courseOptions(draft?.courseId || selectedCourse, "과목 선택"))}
  ${textField("제목", "event-title", draft?.title)}
  <div class="row">${field("종류", "event-type", option("assignment", "과제", draft?.type) + option("exam", "시험", draft?.type))}
  ${field("날짜", "event-date", "date", draft?.date || dateInput(), 'min="1900-01-01" max="9999-12-31"')}</div>
  <div class="actions"><button class="btn primary" type="submit">${draft?.id ? "수정 저장" : "일정 추가"}</button>${draft?.id ? button("취소", "cancel-edit") : ""}</div>
  </form></article></div></section>`;
}

function plannerItems() {
  const events = sortEvents(state.events.filter(event => {
    const rightCourse = !filters.course || event.courseId === filters.course;
    const rightStatus = !filters.status || event.done === (filters.status === "done");
    return rightCourse && rightStatus;
  }));
  const count = `<span class="sr">${events.length}개 일정</span>`;
  return count + (events.length ? events.map(event => eventCard(event, true)).join("") : empty(state.events.length ? "필터에 맞는 일정이 없습니다." : "등록된 일정이 없습니다."));
}

function error(form, name, message) {
  const control = form.elements.namedItem(name);
  control.setAttribute("aria-invalid", "true");
  document.getElementById(`${name}-error`).textContent = message;
}

function clearErrors(form) {
  form.querySelectorAll("[aria-invalid]").forEach(input => input.removeAttribute("aria-invalid"));
  form.querySelectorAll(".field-error").forEach(element => { element.textContent = ""; });
}

function clearFieldError(control) {
  if (!control.hasAttribute("aria-invalid")) return;
  control.removeAttribute("aria-invalid");
  document.getElementById(`${control.name}-error`).textContent = "";
}

function isInvalid(form) {
  const invalid = form.querySelector("[aria-invalid]");
  invalid?.focus();
  return Boolean(invalid);
}

function readText(form, name, message) {
  const value = form.elements.namedItem(name).value.trim();
  if (!value) error(form, name, message);
  return value;
}

function readNumber(form, name, min, label) {
  const input = form.elements.namedItem(name);
  const raw = input.value;
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < min || value > 100 || input.validity.stepMismatch) {
    error(form, name, `${label}은 ${min === 0 ? "0~100" : "0 초과 100 이하의"} 값을 소수 둘째 자리까지 입력해 주세요.`);
  }
  return value;
}

function updateWeightTotal() {
  const form = document.querySelector("#grade-form");
  if (!form) return;
  const weights = [...form.querySelectorAll('[name$="-weight"], #remaining')];
  const total = weights.reduce((sum, input) => sum + Number(input.value || 0), 0);
  document.querySelector("#weight-total").textContent = `입력한 반영 비율 합계 ${number(total)}% / 100%`;
}

function submitGrade(form) {
  const course = getCourse(selectedCourse);
  if (!course) return;
  clearErrors(form);
  const target = readNumber(form, "target", 0, "목표 총점");
  const remainingName = readText(form, "remaining-name", "남은 평가 이름을 입력해 주세요.");
  const remaining = readNumber(form, "remaining", 0.01, "반영 비율");
  const examId = form.elements["exam-id"].value;
  const rows = [...form.querySelectorAll("[data-row]")].map(element => {
    const key = element.dataset.row;
    return {
      label: readText(form, `${key}-label`, "평가 이름을 입력해 주세요."),
      score: readNumber(form, `${key}-score`, 0, "점수"),
      weight: readNumber(form, `${key}-weight`, 0.01, "반영 비율")
    };
  });
  const total = rows.reduce((sum, row) => sum + Math.round(row.weight * 100), Math.round(remaining * 100));
  if (total !== 10000 && !form.elements.remaining.hasAttribute("aria-invalid")) {
    error(form, "remaining", `확정 평가와 남은 평가의 비율 합계가 100%여야 합니다. 현재 합계는 ${number(total / 100)}%입니다.`);
  }
  if (isInvalid(form)) return;
  const grade = { target, remainingName, remaining, examId, rows };
  state.grades[course.id] = grade;
  save("계산 결과를 저장했습니다.");
  document.querySelector("#grade-output").innerHTML = resultCard(grade);
}

function submitEvent(form) {
  clearErrors(form);
  const courseId = form.elements["event-course"].value;
  const title = readText(form, "event-title", "일정 제목을 입력해 주세요.");
  const type = form.elements["event-type"].value;
  const dateControl = form.elements["event-date"];
  const date = dateControl.value;
  if (!getCourse(courseId)) error(form, "event-course", "과목을 선택해 주세요.");
  if (!date || !dateControl.validity.valid) error(form, "event-date", "1900년부터 9999년 사이의 날짜를 선택해 주세요.");
  if (isInvalid(form)) return;
  const old = state.events.find(event => event.id === plannerDraft?.id);
  const event = { id: old?.id || makeId(), courseId, title, type, date, done: old?.done || false };
  if (old) {
    state.events = state.events.map(item => item.id === old.id ? event : item);
    if (event.type !== "exam" || event.courseId !== old.courseId) unlinkExam(event.id);
  } else {
    state.events.push(event);
  }
  plannerDraft = { courseId, type };
  save(old ? "일정을 수정했습니다." : "일정을 추가했습니다.");
  rerender();
  document.querySelector("#event-title")?.focus();
}

function unlinkExam(eventId) {
  for (const grade of Object.values(state.grades)) {
    if (grade.examId === eventId) grade.examId = "";
  }
}

function showDialog(title, content) {
  dialog.innerHTML = `<h2 id="dialog-title">${title}</h2>${content}`;
  dialog.showModal();
}

function courseDialog(course) {
  showDialog(course ? "과목 수정" : "과목 추가", `<form id="course-form" data-id="${escape(course?.id)}" novalidate>
    ${textField("과목 이름", "course-name", course?.name)}
    ${field("과목 색상", "course-color", Object.keys(colors).map(name => option(name, name, course?.color || "청록")).join(""))}
    <div class="actions">${button("취소", "close-dialog")}<button class="btn primary" type="submit">저장</button></div>
    </form>`);
}

function submitCourse(form) {
  clearErrors(form);
  const name = readText(form, "course-name", "과목 이름을 입력해 주세요.");
  if (name && state.courses.some(course => course.id !== form.dataset.id && course.name.toLowerCase() === name.toLowerCase())) {
    error(form, "course-name", "이미 등록된 과목 이름입니다.");
  }
  if (isInvalid(form)) return;
  const color = form.elements["course-color"].value;
  const old = getCourse(form.dataset.id);
  if (old) Object.assign(old, { name, color });
  else state.courses.push({ id: makeId(), name, color });
  selectedCourse = old?.id || state.courses.at(-1).id;
  dialog.close();
  save(old ? "과목을 수정했습니다." : "과목을 등록했습니다.");
  rerender({ focusHeading: true });
}

function confirmAction(title, message, label, onConfirm) {
  showDialog(title, `<form method="dialog"><p>${message}</p><div class="actions">
    <button class="btn" value="cancel" autofocus>취소</button>
    <button class="btn ${label === "삭제" ? "danger" : "primary"}" value="confirm">${label}</button></div></form>`);
  dialog.returnValue = "";
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "confirm") onConfirm();
  }, { once: true });
}

function addDemo() {
  if (state.courses.length) return;
  const chemistry = { id: makeId(), name: "일반화학", color: "청록" };
  const data = { id: makeId(), name: "정보과학", color: "파랑" };
  const exam = { id: makeId(), courseId: chemistry.id, title: "일반화학 기말시험", type: "exam", date: addDays(4), done: false };
  state.courses.push(chemistry, data);
  state.events.push(
    { id: makeId(), courseId: chemistry.id, title: "화학 과제 제출", type: "assignment", date: addDays(2), done: false },
    exam,
    { id: makeId(), courseId: data.id, title: "실습 문제 정리", type: "assignment", date: addDays(-1), done: false },
    { id: makeId(), courseId: data.id, title: "프로젝트 기획안", type: "assignment", date: dateInput(), done: true }
  );
  state.grades[chemistry.id] = {
    target: 93, remainingName: "기말시험", remaining: 20, examId: exam.id,
    rows: [{ label: "기말 제외 평가", score: 97.9, weight: 80 }]
  };
  selectedCourse = chemistry.id;
  save("예시 과목과 일정을 불러왔습니다.");
  rerender({ focusHeading: true });
}

function rerender(options) {
  render(options);
  updateWeightTotal();
}

document.addEventListener("click", event => {
  const control = event.target.closest("button[data-action]");
  if (!control) return;
  const { action, id } = control.dataset;

  if (action === "add-course") courseDialog();
  if (action === "edit-course") courseDialog(getCourse(id));
  if (action === "close-dialog") dialog.close();
  if (action === "load-demo") confirmAction("예시 데이터 불러오기", "예시 과목 2개와 일정 4개를 추가합니다. 일반화학의 목표 점수 계산 결과도 확인할 수 있습니다.", "불러오기", addDemo);
  if (action === "view-grade") {
    selectedCourse = id;
    location.hash = "grades";
  }
  if (action === "add-row") {
    const key = makeId();
    document.querySelector("#assessment-rows").insertAdjacentHTML("beforeend", assessment({}, key));
    document.getElementById(`${key}-label`).focus();
  }
  if (action === "remove-row") {
    control.closest("[data-row]").remove();
    document.querySelector('[data-action="add-row"]').focus();
    updateWeightTotal();
  }
  if (action === "remove-course") {
    const course = getCourse(id);
    if (!course) return;
    confirmAction("과목 삭제", `‘${escape(course.name)}’ 과목과 연결된 성적·일정이 함께 삭제됩니다.`, "삭제", () => {
      state.courses = state.courses.filter(item => item.id !== id);
      state.events = state.events.filter(item => item.courseId !== id);
      delete state.grades[id];
      if (filters.course === id) filters.course = "";
      if (plannerDraft?.courseId === id) plannerDraft = null;
      save("과목과 연결된 데이터를 삭제했습니다.");
      rerender({ focusHeading: true });
    });
  }
  if (action === "cancel-edit") {
    plannerDraft = null;
    rerender();
    document.querySelector("#event-title")?.focus();
  }

  const item = state.events.find(event => event.id === id);
  if (!item) return;
  if (action === "edit-event") {
    plannerDraft = { ...item };
    rerender();
    document.querySelector("#event-title")?.focus();
  }
  if (action === "toggle-event") {
    item.done = !item.done;
    save(item.done ? "일정을 완료했습니다." : "일정의 완료 상태를 취소했습니다.");
    const list = document.querySelector("#planner-list");
    list.innerHTML = plannerItems();
    (list.querySelector(`[data-action="toggle-event"][data-id="${CSS.escape(id)}"]`) || document.querySelector("#filter-status")).focus();
  }
  if (action === "remove-event") {
    confirmAction("일정 삭제", `‘${escape(item.title)}’ 일정을 삭제하시겠습니까?`, "삭제", () => {
      state.events = state.events.filter(event => event.id !== id);
      unlinkExam(id);
      if (plannerDraft?.id === id) {
        plannerDraft = null;
        rerender();
      } else {
        document.querySelector("#planner-list").innerHTML = plannerItems();
      }
      document.querySelector("#filter-status")?.focus();
      save("일정을 삭제했습니다.");
    });
  }
});

document.addEventListener("submit", event => {
  const handlers = { "grade-form": submitGrade, "planner-form": submitEvent, "course-form": submitCourse };
  const handler = handlers[event.target.id];
  if (handler) {
    event.preventDefault();
    handler(event.target);
  }
});

document.addEventListener("input", event => {
  clearFieldError(event.target);
  if (event.target.closest("#grade-form")) {
    if (event.target.name.endsWith("-weight")) clearFieldError(document.querySelector("#remaining"));
    updateWeightTotal();
  }
});

document.addEventListener("change", event => {
  const { id, value } = event.target;
  if (id === "grade-course" && getCourse(value)) {
    selectedCourse = value;
    rerender();
    document.querySelector("#grade-course").focus();
  }
  if (id === "filter-course" || id === "filter-status") {
    filters[id === "filter-course" ? "course" : "status"] = value;
    document.querySelector("#planner-list").innerHTML = plannerItems();
  }
});

window.addEventListener("hashchange", () => rerender({ focusHeading: true }));
rerender();
})();
