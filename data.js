"use strict";

/* =========================================================================
   STUDYHUB — CẤU HÌNH, ĐỊNH DẠNG NGÀY (DD/MM/YYYY · ASIA/HO_CHI_MINH),
   DỮ LIỆU MẶC ĐỊNH, MIGRATION & LƯU TRỮ CỤC BỘ
   ========================================================================= */
const APP_CONFIG = Object.freeze({
  STORAGE_KEY: "focus_workspace_v2",
  LEGACY_KEY: "focus_workspace_imsocrush_v1",
  BACKUP_KEY: "focus_backup_pre_v2",
  SCHEMA_VERSION: 3,
  TIMEZONE: "Asia/Ho_Chi_Minh",
  IDLE_SLEEP_MS: 10 * 60 * 1000,
  AUTOSAVE_DEBOUNCE_MS: 400,
  MAX_AVATAR_BYTES: 5 * 1024 * 1024,
  MAX_AVATAR_DIM: 160,
  MAX_PDF_BYTES: 15 * 1024 * 1024,
  MEDIA_DB_NAME: "focus_media_db",
  MEDIA_DB_VERSION: 1,
  PAGE_BATCH: 20
});

const ICON_SVG = Object.freeze({
  dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
  planner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"/></svg>`,
  subjects: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  code: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg>`,
  library: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5a2 2 0 0 1 2-2h6l2 2h4a2 2 0 0 1 2 2v12"/><path d="M2 19h20"/></svg>`,
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  cards: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="16" height="13" rx="2"/><path d="M6 6V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-2"/></svg>`,
  bug: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="6" width="8" height="14" rx="4"/><path d="m19 7-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4M10 4l1 2M14 4l-1 2"/></svg>`,
  analytics: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-6"/></svg>`,
  goals: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>`,
  focus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3"/></svg>`,
  countdown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/></svg>`,
  profile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  panel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>`,
  up: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m18 15-6-6-6 6"/></svg>`,
  down: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>`
});

const NAV_GROUPS = Object.freeze([
  {
    label: "Không gian làm việc",
    items: [
      { id: "dashboard", label: "Tổng quan", icon: "dashboard" },
      { id: "planner", label: "Kế hoạch học tập", icon: "planner" }
    ]
  },
  {
    label: "Học tập",
    items: [
      { id: "subjects", label: "Môn học", icon: "subjects" },
      { id: "library", label: "Thư viện kiến thức", icon: "library" },
      { id: "links", label: "Link & Tài liệu web", icon: "link" },
      { id: "flashcards", label: "Flashcard", icon: "cards" },
      { id: "cpp", label: "Theo dõi C++", icon: "code" },
      { id: "errors", label: "Nhật ký lỗi sai", icon: "bug" }
    ]
  },
  {
    label: "Phân tích & Mục tiêu",
    items: [
      { id: "analytics", label: "Thống kê", icon: "analytics" },
      { id: "goals", label: "Mục tiêu & Thói quen", icon: "goals" }
    ]
  },
  {
    label: "Công cụ & Tài khoản",
    items: [
      { id: "focus", label: "Trung tâm tập trung", icon: "focus" },
      { id: "countdown", label: "Đếm ngược kỳ thi", icon: "countdown" },
      { id: "profile", label: "Hồ sơ cá nhân", icon: "profile" },
      { id: "settings", label: "Cài đặt", icon: "settings" }
    ]
  }
]);

const DAYS_VN = Object.freeze(["T2", "T3", "T4", "T5", "T6", "T7", "CN"]);

const DEFAULT_HOME_WIDGETS = Object.freeze([
  { id: "hero", label: "Lời chào, hồ sơ & mục tiêu chính", span: 2, visible: true },
  { id: "kpis", label: "Tiến độ hôm nay, đếm ngược & chuỗi ngày", span: 2, visible: true },
  { id: "tasks", label: "Nhiệm vụ cần hoàn thành", span: 1, visible: true },
  { id: "schedule", label: "Lịch học hôm nay", span: 1, visible: true },
  { id: "subjects", label: "Môn học đang theo đuổi", span: 1, visible: true },
  { id: "weeklyGoals", label: "Mục tiêu tuần & thói quen", span: 1, visible: true },
  { id: "weeklyChart", label: "Thống kê thời gian học 7 ngày", span: 2, visible: true },
  { id: "pomodoro", label: "Pomodoro nhanh", span: 1, visible: false },
  { id: "quickNote", label: "Ghi chú nhanh", span: 1, visible: false },
  { id: "recentActivity", label: "Hoạt động gần đây", span: 2, visible: false }
]);

function localDateKey(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: APP_CONFIG.TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch { /* fallback */ }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysKey(offset, fromIso = null) {
  const base = fromIso ? new Date(`${fromIso}T12:00:00+07:00`) : new Date();
  base.setDate(base.getDate() + offset);
  return localDateKey(base);
}

function formatDateVN(isoDate) {
  if (!isoDate || typeof isoDate !== "string") return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function formatDateTimeVN(date = new Date()) {
  try {
    const d = date instanceof Date ? date : new Date(date);
    const time = new Intl.DateTimeFormat("vi-VN", {
      timeZone: APP_CONFIG.TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(d);
    return `${time} · ${formatDateVN(localDateKey(d))}`;
  } catch {
    return formatDateVN(localDateKey());
  }
}

function createDefaultHomeLayout() {
  return {
    density: "balanced",
    showAvatarInHero: true,
    widgets: DEFAULT_HOME_WIDGETS.map((w) => ({ ...w }))
  };
}

function createDefaultState() {
  const today = localDateKey();
  return {
    schemaVersion: APP_CONFIG.SCHEMA_VERSION,
    ui: {
      theme: "dark",
      sidebarCollapsed: false,
      reducedMotion: false
    },
    homeLayout: createDefaultHomeLayout(),
    profile: {
      name: "Đức Hợp",
      handle: "Im_SoCrush",
      bio: "Học sinh lớp 9A4 — tập trung ôn luyện Toán, Tin học chuyên và Tiếng Anh.",
      grade: "Lớp 9 · Ôn thi Chuyên Tin",
      mainGoal: "Đậu Chuyên Tin Bảo Lộc & PTNK năm 2027",
      hasAvatar: false,
      avatarFallback: "",
      avatarUpdatedAt: null,
      streak: 1,
      examTitle: "Kỳ thi tuyển sinh lớp 10 Chuyên Tin",
      examDate: "2027-06-05"
    },
    subjects: [
      {
        id: "tin",
        name: "Tin học (Chuyên)",
        color: "#4F46E5",
        hours: 4,
        note: "OLP, Codeforces, khóa CTDL & GT 13",
        topics: [
          { id: "tin-1", title: "Mảng cộng dồn & Mảng hiệu", level: "Cơ bản", done: true },
          { id: "tin-2", title: "Tham lam & Lập luận đổi chỗ", level: "Trung bình", done: false },
          { id: "tin-3", title: "Tìm kiếm nhị phân trên đáp án", level: "Trung bình", done: false },
          { id: "tin-4", title: "Quy hoạch động căn bản", level: "Nâng cao", done: false }
        ]
      },
      {
        id: "toan",
        name: "Toán học",
        color: "#22C55E",
        hours: 3,
        note: "T2/4/6: Toán chuyên · T3/5/7: Toán thường",
        topics: [
          { id: "toan-1", title: "Bất đẳng thức Cauchy / Bunyakovsky", level: "Nâng cao", done: false },
          { id: "toan-2", title: "Hình học đường tròn lớp 9", level: "Trung bình", done: false }
        ]
      },
      {
        id: "ly",
        name: "Vật lý",
        color: "#F59E0B",
        hours: 1,
        note: "Học xen kẽ ngày với Tiếng Anh",
        topics: [
          { id: "ly-1", title: "Điện học & Định luật Ôm", level: "Cơ bản", done: false }
        ]
      },
      {
        id: "anh",
        name: "Tiếng Anh",
        color: "#9333EA",
        hours: 1,
        note: "Khóa THE ANH ENGLISH & sách tổng ôn Moon",
        topics: [
          { id: "anh-1", title: "Trả bài từ vựng & cấu trúc viết", level: "Trung bình", done: false }
        ]
      }
    ],
    tasks: [
      { id: "t-1", text: "Giải 2 bài tham lam (1200–1400) trên Codeforces", subjectId: "tin", priority: "high", deadline: today, repeat: "daily", done: false, createdAt: today },
      { id: "t-2", text: "Ôn lại chuyên đề Mảng cộng dồn & Mảng hiệu", subjectId: "tin", priority: "medium", deadline: today, repeat: "none", done: false, createdAt: today },
      { id: "t-3", text: "Làm 1 bài hình học đường tròn", subjectId: "toan", priority: "medium", deadline: addDaysKey(1), repeat: "none", done: false, createdAt: today },
      { id: "t-4", text: "Trả bài Tiếng Anh định kỳ", subjectId: "anh", priority: "low", deadline: addDaysKey(2), repeat: "weekly", done: false, createdAt: today }
    ],
    taskHistory: [],
    schedule: [
      { id: "sc-1", day: 0, time: "19:00", title: "Toán chuyên (Bất đẳng thức / Số học)", subjectId: "toan" },
      { id: "sc-2", day: 1, time: "19:00", title: "Toán thường & luyện bài tập", subjectId: "toan" },
      { id: "sc-3", day: 2, time: "19:00", title: "Toán chuyên (Hình học)", subjectId: "toan" },
      { id: "sc-4", day: 3, time: "19:00", title: "Toán thường + Tiếng Anh", subjectId: "anh" },
      { id: "sc-5", day: 4, time: "19:00", title: "Toán chuyên & luyện đề", subjectId: "toan" },
      { id: "sc-6", day: 5, time: "08:00", title: "Tin học chuyên (OLP / Codeforces)", subjectId: "tin" },
      { id: "sc-7", day: 6, time: "09:00", title: "Tổng kết tuần & ôn Vật lý", subjectId: "ly" }
    ],
    cppTopics: [
      { id: "fund", name: "C++ căn bản & STL", solved: 18, total: 20, level: "Cơ bản" },
      { id: "comp", name: "Độ phức tạp & Sắp xếp", solved: 12, total: 15, level: "Cơ bản" },
      { id: "pref", name: "Mảng cộng dồn & Mảng hiệu", solved: 8, total: 12, level: "Cơ bản" },
      { id: "greedy", name: "Thuật toán Tham lam", solved: 5, total: 15, level: "Trung bình" },
      { id: "bs", name: "Tìm kiếm nhị phân trên đáp án", solved: 4, total: 12, level: "Trung bình" },
      { id: "nt", name: "Số học (Sàng nguyên tố, Đồng dư, ƯCLN)", solved: 6, total: 14, level: "Trung bình" },
      { id: "dp", name: "Quy hoạch động (Cơ bản → Trung bình)", solved: 3, total: 20, level: "Nâng cao" },
      { id: "tree", name: "Cây & Đồ thị (DFS / BFS)", solved: 2, total: 16, level: "Nâng cao" },
      { id: "seg", name: "Cây phân đoạn & Fenwick", solved: 0, total: 10, level: "Nâng cao" }
    ],
    library: [
      { id: "n-1", type: "note", title: "Chiến lược ôn thi 2027", category: "Chung", tags: ["kế-hoạch", "quan-trọng"], content: "- Mục tiêu 2027: Đậu Chuyên Tin Bảo Lộc & PTNK.\n- Luôn thử phản ví dụ nhỏ trước khi cài đặt thuật toán Tham lam.\n- Giữ thói quen ngủ trưa và tập thể dục 15 phút.", pinned: true, updatedAt: today },
      { id: "f-1", type: "formula", title: "Chia lấy dư không âm trong C++", category: "Tin học (Chuyên)", tags: ["c++", "số-học"], content: "((a - b) % MOD + MOD) % MOD", pinned: true, updatedAt: today },
      { id: "f-2", type: "formula", title: "Bất đẳng thức Cô-si (AM-GM)", category: "Toán học", tags: ["bất-đẳng-thức", "toán"], content: "(a + b) / 2 >= sqrt(a * b)  (với a, b >= 0; dấu '=' khi a = b)", pinned: false, updatedAt: today },
      { id: "b-1", type: "bookmark", title: "VNOI Wiki — Tham lam", category: "Tin học (Chuyên)", tags: ["thuật-toán", "vnoi"], url: "https://s.vnoi.info/tham-lam", pinned: false, updatedAt: today },
      { id: "b-2", type: "bookmark", title: "CSES Problem Set", category: "Tin học (Chuyên)", tags: ["luyện-đề"], url: "https://cses.fi/problemset/", pinned: false, updatedAt: today },
      { id: "b-3", type: "bookmark", title: "Codeforces", category: "Tin học (Chuyên)", tags: ["luyện-đề"], url: "https://codeforces.com/problemset", pinned: false, updatedAt: today },
      { id: "b-4", type: "bookmark", title: "MarisaOJ", category: "Tin học (Chuyên)", tags: ["việt-nam"], url: "https://marisaoj.com/", pinned: false, updatedAt: today },
      { id: "b-5", type: "bookmark", title: "USACO Guide", category: "Tin học (Chuyên)", tags: ["tài-liệu"], url: "https://usaco.guide/", pinned: false, updatedAt: today },
      { id: "b-6", type: "bookmark", title: "ToanMath", category: "Toán học", tags: ["toán"], url: "https://toanmath.com/", pinned: false, updatedAt: today },
      { id: "b-7", type: "bookmark", title: "GeoGebra", category: "Toán học", tags: ["hình-học"], url: "https://www.geogebra.org/", pinned: false, updatedAt: today }
    ],
    flashcards: [
      {
        id: "deck-cpp",
        title: "C++ & Thuật toán cốt lõi",
        subjectId: "tin",
        cards: [
          { id: "fc-1", front: "Khi dùng #define int long long, hàm main() nên khai báo thế nào?", back: "Dùng signed main() hoặc int32_t main() để tránh lỗi biên dịch.", reps: 0, intervalDays: 0, ease: 2.5, nextReview: today },
          { id: "fc-2", front: "Độ phức tạp thời gian của std::sort() trong C++ là bao nhiêu?", back: "O(N log N) trong trường hợp trung bình và xấu nhất (Introsort).", reps: 0, intervalDays: 0, ease: 2.5, nextReview: today },
          { id: "fc-3", front: "Điều kiện để áp dụng Tìm kiếm nhị phân trên đáp án?", back: "Hàm kiểm tra check(x) phải có tính đơn điệu (từ Sai chuyển sang Đúng hoặc ngược lại).", reps: 0, intervalDays: 0, ease: 2.5, nextReview: today }
        ]
      },
      {
        id: "deck-eng",
        title: "Từ vựng Tiếng Anh trọng tâm",
        subjectId: "anh",
        cards: [
          { id: "fc-4", front: "perseverance (n)", back: "Sự kiên trì, bền bỉ dù gặp khó khăn.", reps: 0, intervalDays: 0, ease: 2.5, nextReview: today },
          { id: "fc-5", front: "take something into account", back: "Xem xét, cân nhắc yếu tố nào đó.", reps: 0, intervalDays: 0, ease: 2.5, nextReview: today }
        ]
      }
    ],
    flashcardStats: {
      totalReviews: 0,
      reviewedToday: 0,
      lastReviewDate: today
    },
    errors: [
      { id: "e-1", title: "Dùng #define int long long làm lỗi hàm int main()", tag: "C++", fix: "Khai báo signed main() hoặc dùng vector<long long> trực tiếp.", createdAt: today },
      { id: "e-2", title: "Chia lấy dư bị âm khi trừ hai số lớn", tag: "Số học", fix: "Luôn viết ((a - b) % MOD + MOD) % MOD.", createdAt: today }
    ],
    goals: [
      { id: "g-1", text: "Hoàn thành khóa CTDL & GT 13 (FullHouseDev)", horizon: "month", progress: 40, done: false },
      { id: "g-2", text: "Quay lại khóa luyện đề YugiHacker vào tháng 03/2027", horizon: "year", progress: 0, done: false },
      { id: "g-3", text: "Duy trì tự code tối thiểu 2 giờ mỗi ngày", horizon: "week", progress: 75, done: false },
      { id: "g-4", text: "Hoàn thành hết nhiệm vụ ưu tiên cao trong ngày", horizon: "day", progress: 50, done: false }
    ],
    habits: [
      { id: "hb-1", title: "Không cầm điện thoại từ lúc thức dậy tới khi đi học", subjectId: "tin", completedDates: [today] },
      { id: "hb-2", title: "Tập thể dục 15 phút sau giấc ngủ trưa", subjectId: "toan", completedDates: [] },
      { id: "hb-3", title: "Giải ít nhất 1 bài C++ mới", subjectId: "tin", completedDates: [] }
    ],
    countdowns: [
      { id: "cd-1", title: "Quay lại khóa luyện đề tháng 3", date: "2027-03-01" }
    ],
    focus: {
      preset: "pomodoro",
      mode: "focus",
      focusMin: 25,
      shortMin: 5,
      longMin: 15,
      soundEnabled: true,
      currentSubjectId: "tin",
      currentTaskId: "",
      running: false,
      endAt: null,
      remainingMs: 25 * 60 * 1000,
      sessionId: null,
      loggedSessionId: null,
      sessionsToday: 0,
      sessionsTotal: 0,
      lastSessionDate: today
    },
    focusHistory: [],
    recentActivity: [
      { id: "act-init", type: "system", text: "Khởi tạo không gian học tập StudyHub", at: formatDateTimeVN() }
    ],
    activityLog: {
      [today]: 60,
      [addDaysKey(-1)]: 120,
      [addDaysKey(-2)]: 95
    },
    diagnostics: {
      sleepCycles: 0,
      lastSleepReason: "Chưa có",
      lastSleepAt: "Chưa có"
    }
  };
}

const VALIDATORS = {
  safeUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const parsed = new URL(raw.trim());
      return (parsed.protocol === "https:" || parsed.protocol === "http:") ? parsed.href : "";
    } catch {
      return "";
    }
  },
  cleanText(raw, maxLen = 400) {
    return String(raw ?? "").trim().slice(0, maxLen);
  },
  cleanNum(raw, min, max, fallback) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  },
  cleanTags(raw) {
    if (Array.isArray(raw)) {
      return raw.map((t) => this.cleanText(t, 30).toLowerCase()).filter(Boolean).slice(0, 8);
    }
    return String(raw ?? "")
      .split(",")
      .map((t) => this.cleanText(t, 30).toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
  },
  sanitizeHomeLayout(layout) {
    const def = createDefaultHomeLayout();
    if (!layout || typeof layout !== "object") return def;
    const byId = new Map();
    if (Array.isArray(layout.widgets)) {
      layout.widgets.forEach((w) => {
        if (w && typeof w.id === "string") byId.set(w.id, w);
      });
    }
    const ordered = [];
    if (Array.isArray(layout.widgets)) {
      layout.widgets.forEach((w) => {
        const ref = DEFAULT_HOME_WIDGETS.find((d) => d.id === w?.id);
        if (ref && !ordered.some((x) => x.id === ref.id)) {
          ordered.push({ ...ref, visible: Boolean(w.visible) });
        }
      });
    }
    DEFAULT_HOME_WIDGETS.forEach((ref) => {
      if (!ordered.some((x) => x.id === ref.id)) ordered.push({ ...ref });
    });
    return {
      density: ["balanced", "compact", "single"].includes(layout.density) ? layout.density : "balanced",
      showAvatarInHero: layout.showAvatarInHero !== false,
      widgets: ordered
    };
  },
  sanitizeState(input) {
    const base = createDefaultState();
    if (!input || typeof input !== "object") return base;
    const merged = {
      ...base,
      ...input,
      schemaVersion: APP_CONFIG.SCHEMA_VERSION,
      ui: { ...base.ui, ...(input.ui || {}) },
      homeLayout: this.sanitizeHomeLayout(input.homeLayout),
      profile: { ...base.profile, ...(input.profile || {}) },
      focus: { ...base.focus, ...(input.focus || {}) },
      flashcardStats: { ...base.flashcardStats, ...(input.flashcardStats || {}) },
      diagnostics: { ...base.diagnostics, ...(input.diagnostics || {}) },
      activityLog: (input.activityLog && typeof input.activityLog === "object") ? { ...input.activityLog } : base.activityLog
    };

    if (!Array.isArray(merged.subjects) || !merged.subjects.length) merged.subjects = base.subjects;
    merged.subjects = merged.subjects.map((s, idx) => ({
      id: String(s.id || `sub-${idx}`),
      name: this.cleanText(s.name, 80) || "Môn học",
      color: /^#[0-9a-fA-F]{6}$/.test(s.color || "") ? s.color : "#4F46E5",
      hours: this.cleanNum(s.hours, 0.5, 16, 1),
      note: this.cleanText(s.note, 200),
      topics: Array.isArray(s.topics) ? s.topics : []
    }));

    merged.tasks = Array.isArray(merged.tasks)
      ? merged.tasks.map((t, i) => ({
          id: String(t.id || `task-${i}`),
          text: this.cleanText(t.text, 240),
          subjectId: String(t.subjectId || merged.subjects[0].id),
          priority: ["high", "medium", "low"].includes(t.priority) ? t.priority : "medium",
          deadline: typeof t.deadline === "string" ? t.deadline : "",
          repeat: ["none", "daily", "weekly"].includes(t.repeat) ? t.repeat : "none",
          done: Boolean(t.done),
          createdAt: typeof t.createdAt === "string" ? t.createdAt : localDateKey()
        }))
      : [];

    if (!Array.isArray(merged.taskHistory)) merged.taskHistory = [];
    if (!Array.isArray(merged.schedule)) merged.schedule = base.schedule;
    if (!Array.isArray(merged.cppTopics)) merged.cppTopics = base.cppTopics;
    if (!Array.isArray(merged.library)) merged.library = base.library;
    merged.library = merged.library.map((item, i) => ({
      ...item,
      id: String(item.id || `lib-${i}`),
      tags: this.cleanTags(item.tags),
      pinned: Boolean(item.pinned)
    }));

    if (!Array.isArray(merged.flashcards)) merged.flashcards = base.flashcards;
    if (!Array.isArray(merged.errors)) merged.errors = [];
    if (!Array.isArray(merged.goals)) merged.goals = [];
    merged.goals = merged.goals.map((g, i) => {
      let h = g.horizon;
      if (h === "short") h = "week";
      if (h === "long") h = "year";
      if (!["day", "week", "month", "year"].includes(h)) h = "week";
      const progress = this.cleanNum(g.progress, 0, 100, 0);
      return {
        id: String(g.id || `g-${i}`),
        text: this.cleanText(g.text, 200),
        horizon: h,
        progress,
        done: Boolean(g.done) || progress >= 100
      };
    });

    if (!Array.isArray(merged.habits)) merged.habits = base.habits;
    if (!Array.isArray(merged.countdowns)) merged.countdowns = [];
    if (!Array.isArray(merged.focusHistory)) merged.focusHistory = [];
    if (!Array.isArray(merged.recentActivity)) merged.recentActivity = base.recentActivity;

    return merged;
  }
};

const DATA_MIGRATION = {
  fromLegacy(rawLegacy) {
    const next = createDefaultState();
    if (!rawLegacy || typeof rawLegacy !== "object") return next;
    try {
      if (rawLegacy.profile) {
        next.profile.name = VALIDATORS.cleanText(rawLegacy.profile.name, 60) || next.profile.name;
        next.profile.handle = VALIDATORS.cleanText(rawLegacy.profile.handle, 40) || next.profile.handle;
        next.profile.streak = VALIDATORS.cleanNum(rawLegacy.profile.streak, 0, 9999, 1);
        next.profile.examTitle = VALIDATORS.cleanText(rawLegacy.profile.examTitle, 120) || next.profile.examTitle;
        if (rawLegacy.profile.examDate) next.profile.examDate = rawLegacy.profile.examDate;
      }
      if (Array.isArray(rawLegacy.subjects) && rawLegacy.subjects.length) {
        next.subjects = rawLegacy.subjects.map((s, idx) => ({
          id: String(s.id || `sub-${idx}`),
          name: VALIDATORS.cleanText(s.name, 80),
          color: /^#[0-9a-fA-F]{6}$/.test(s.color || "") ? s.color : "#4F46E5",
          hours: VALIDATORS.cleanNum(s.hours, 0.5, 16, 1),
          note: VALIDATORS.cleanText(s.note, 200),
          topics: []
        }));
      }
      if (Array.isArray(rawLegacy.tasks)) {
        const today = localDateKey();
        next.tasks = rawLegacy.tasks.map((t, i) => ({
          id: "t-mig-" + (t.id ?? i),
          text: VALIDATORS.cleanText(t.text, 240),
          subjectId: (next.subjects.find((s) => s.name === t.subject || s.id === t.subject)?.id) || next.subjects[0].id,
          priority: "medium",
          deadline: today,
          repeat: "none",
          done: Boolean(t.done),
          createdAt: today
        }));
      }
      if (Array.isArray(rawLegacy.cppTopics)) {
        next.cppTopics = rawLegacy.cppTopics.map((c, i) => ({
          id: String(c.id || "cpp-" + i),
          name: VALIDATORS.cleanText(c.name, 100),
          solved: VALIDATORS.cleanNum(c.solved, 0, 5000, 0),
          total: VALIDATORS.cleanNum(c.total, 1, 5000, 10),
          level: "Trung bình"
        }));
      }
      if (Array.isArray(rawLegacy.errors)) {
        next.errors = rawLegacy.errors.map((e, i) => ({
          id: "e-mig-" + (e.id ?? i),
          title: VALIDATORS.cleanText(e.title, 200),
          tag: VALIDATORS.cleanText(e.tag, 30) || "Ghi chú",
          fix: VALIDATORS.cleanText(e.fix, 300),
          createdAt: localDateKey()
        }));
      }
      const lib = [];
      if (typeof rawLegacy.notes === "string" && rawLegacy.notes.trim()) {
        lib.push({ id: "n-mig", type: "note", title: "Ghi chú từ bản trước", category: "Chung", tags: ["sao-lưu"], content: rawLegacy.notes, pinned: true, updatedAt: localDateKey() });
      }
      if (Array.isArray(rawLegacy.resources)) {
        rawLegacy.resources.forEach((r, i) => {
          const url = VALIDATORS.safeUrl(r.url);
          if (url) lib.push({ id: "b-mig-" + (r.id ?? i), type: "bookmark", title: VALIDATORS.cleanText(r.name, 100), category: VALIDATORS.cleanText(r.cat, 40) || "Chung", tags: [], url, pinned: false, updatedAt: localDateKey() });
        });
      }
      if (lib.length) next.library = lib;
      if (Array.isArray(rawLegacy.goals)) {
        next.goals = rawLegacy.goals.map((g, i) => ({
          id: "g-mig-" + (g.id ?? i),
          text: VALIDATORS.cleanText(g.text, 200),
          horizon: "week",
          progress: VALIDATORS.cleanNum(g.progress, 0, 100, 0),
          done: Number(g.progress) >= 100
        }));
      }
      if (Number.isFinite(rawLegacy.pomodoroSessions)) {
        next.focus.sessionsTotal = Math.max(0, Math.floor(rawLegacy.pomodoroSessions));
      }
    } catch {
      return createDefaultState();
    }
    return next;
  }
};

/* IndexedDB cho ảnh đại diện & PDF nội bộ (tránh phình localStorage) */
const MediaDB = {
  _db: null,
  async open() {
    if (this._db) return this._db;
    if (typeof indexedDB === "undefined") return null;
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(APP_CONFIG.MEDIA_DB_NAME, APP_CONFIG.MEDIA_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("avatars")) db.createObjectStore("avatars");
          if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
        };
        req.onsuccess = () => { this._db = req.result; resolve(this._db); };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },
  async put(storeName, key, blob) {
    const db = await this.open();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(blob, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
  async get(storeName, key) {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },
  async del(storeName, key) {
    const db = await this.open();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
  close() {
    if (this._db) {
      this._db.close();
      this._db = null;
    }
  }
};

/* Bộ lưu trữ cục bộ an toàn (bảo toàn dữ liệu v1 & v2) */
const StorageAdapter = {
  load() {
    try {
      const rawV2 = localStorage.getItem(APP_CONFIG.STORAGE_KEY);
      if (rawV2) return VALIDATORS.sanitizeState(JSON.parse(rawV2));
      const rawLegacy = localStorage.getItem(APP_CONFIG.LEGACY_KEY);
      if (rawLegacy) {
        if (!localStorage.getItem(APP_CONFIG.BACKUP_KEY)) {
          localStorage.setItem(APP_CONFIG.BACKUP_KEY, rawLegacy);
        }
        const migrated = DATA_MIGRATION.fromLegacy(JSON.parse(rawLegacy));
        this.save(migrated);
        return migrated;
      }
    } catch { /* khôi phục mặc định bên dưới */ }
    return createDefaultState();
  },
  save(stateObj) {
    try {
      const serialized = JSON.stringify(stateObj);
      localStorage.setItem(APP_CONFIG.STORAGE_KEY, serialized);
      return { ok: true, bytes: serialized.length };
    } catch (err) {
      return { ok: false, error: err && err.name ? err.name : "Lỗi lưu trữ" };
    }
  },
  usageBytes() {
    try {
      return (localStorage.getItem(APP_CONFIG.STORAGE_KEY) || "").length;
    } catch {
      return 0;
    }
  }
};
