const express = require('express');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const db      = require('./db/database');
// express-session : 로그인 상태를 서버 메모리에 기억하는 라이브러리입니다.
// 안드로이드의 SharedPreferences처럼 "이 사람은 로그인됐음"을 저장합니다.
const session = require('express-session');
// bcryptjs : 비밀번호를 단방향 암호화(해시)하는 라이브러리입니다.
// 해시된 값으로 원래 비밀번호를 역으로 알아낼 수 없습니다.
const bcrypt  = require('bcryptjs');
// todo.js : 게시판과 별도로 동작하는 개인용 할 일 앱의 서버 코드입니다. (/todo 화면, /todo-api, /todo-ws)
const { registerTodoRoutes, attachTodoWebSocket } = require('./todo');

const app  = express();
const PORT = 3000;
// 같은 내부망의 다른 PC도 접속할 수 있도록 모든 네트워크 주소에서 요청을 받게 했습니다.
const HOST = '0.0.0.0';
// Browser guide address for this PC on the office network.
const DISPLAY_HOST = '192.168.0.139';

// 첨부파일을 한곳에 보관하려고 uploads 폴더 경로를 정했습니다.
// server.js 가 server/ 폴더 안에 있으므로 '..' 으로 한 단계 위(프로젝트 루트)를 가리킵니다.
const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

// Keep uploaded files recognizable, but add a unique suffix so same-name files do not overwrite each other.
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename:    (req, file, cb) => {
    const originalName = decodeUploadName(file.originalname);
    const ext = path.extname(originalName);
    const base = path.basename(originalName, ext);
    const safeBase = sanitizeFileBaseName(base) || 'file';
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `${safeBase}__${unique}${ext}`);
  },
});
// 게시글은 최대 20개, 댓글은 각 API에서 최대 10개까지 받을 수 있게 multer 업로드 기능을 준비했습니다.
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

// 서버 시작 시 DB에서 게시판 목록을 불러와 Set으로 만듭니다.
// Set : 중복 없이 값을 모아두는 자료구조입니다. (안드로이드의 HashSet과 비슷)
// 게시글 저장/조회 시 유효한 게시판인지 빠르게 확인하는 데 사용합니다.
const BOARDS = new Set(db.prepare('SELECT key FROM boards').all().map(b => b.key));

// 기본 게시판 목록입니다. 이 게시판들은 수정하거나 삭제할 수 없습니다.
// 사용자가 추가한 게시판의 key는 'board_숫자' 형태여서 여기에 포함되지 않습니다.
const DEFAULT_BOARD_KEYS = new Set(['project', 'maintenance', 'maintenance-done', 'app-version', 'files']);

app.use(express.json());

// ── 세션 미들웨어 설정 ─────────────────────────────────────
// secret : 세션 쿠키를 서명(위변조 방지)하는 비밀 키입니다.
// resave: false → 세션이 변경되지 않아도 다시 저장하지 않습니다. (불필요한 DB 쓰기 방지)
// saveUninitialized: false → 로그인 전에는 세션을 생성하지 않습니다.
// httpOnly: true → 자바스크립트에서 쿠키를 읽지 못하게 해서 XSS 공격을 막습니다.
// sameSite: 'lax' → 외부 사이트에서 쿠키가 전송되는 것을 막아 CSRF 공격을 방지합니다.
// maxAge : 8시간 후 세션이 자동 만료됩니다. (단위: 밀리초)
app.use(session({
  secret: 'officeBoard_s3cr3t_key_2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000,
  },
}));

// dist, public 도 프로젝트 루트에 있으므로 '..' 으로 한 단계 위를 가리킵니다.
const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(fs.existsSync(distDir) ? distDir : path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(uploadsDir));

// ── 할 일 앱 연결 ──────────────────────────────────────────
// /todo 로 접속하면 todo-web 폴더의 화면(index.html)을 보여줍니다. 게시판 화면(dist)과 완전히 별개입니다.
// 이 줄은 맨 아래의 "모든 주소 → 게시판 index.html" 처리보다 먼저 와야 합니다.
// 먼저 등록된 것이 먼저 실행되기 때문에, 순서가 바뀌면 /todo 도 게시판 화면이 나옵니다.
app.use('/todo', express.static(path.join(__dirname, '..', 'todo-web')));
// /todo-api/… 주소들을 등록합니다. 게시판의 /api 와 주소가 달라서 게시판 로그인 검사를 받지 않고,
// 할 일 전용 비밀번호 + 토큰으로 따로 검사합니다. (자세한 내용은 server/todo.js)
registerTodoRoutes(app);

// ── 비밀번호 해시 초기화 ───────────────────────────────────
// 서버 첫 실행 시 '8514!!' 비밀번호를 bcrypt 해시로 변환해서 DB에 저장합니다.
// 이미 해시가 저장돼 있으면 건너뜁니다. (서버를 재시작해도 해시가 바뀌지 않습니다.)
// bcrypt 해시 예시: '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'
//   → DB에 이 문자열이 저장되므로, 파일을 열어봐도 '8514!!'를 알 수 없습니다.
// hashSync(값, 10) : 10번 반복 연산으로 해시 생성 — 숫자가 클수록 안전하지만 느립니다.
const existingPw = db.prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'").get();
if (!existingPw) {
  const hash = bcrypt.hashSync('8514!!', 10);
  db.prepare("INSERT INTO settings (key, value) VALUES ('admin_password_hash', ?)").run(hash);
}

// ── 멤버 비밀번호 초기화 ───────────────────────────────────
// 관리자 비밀번호와 같은 방식으로, 서버 첫 실행 시 멤버 비밀번호 '1996!!'를 해시로 바꿔 저장합니다.
// 멤버는 관리자가 "👥 멤버 권한" 화면에서 체크한 게시판만 볼 수 있는 계정입니다.
// 이미 저장돼 있으면 건너뜁니다. (나중에 DB에서 비밀번호를 바꿔도 재시작 때 덮어쓰지 않습니다.)
const existingMemberPw = db.prepare("SELECT value FROM settings WHERE key = 'member_password_hash'").get();
if (!existingMemberPw) {
  const hash = bcrypt.hashSync('1996!!', 10);
  db.prepare("INSERT INTO settings (key, value) VALUES ('member_password_hash', ?)").run(hash);
}

// ── 멤버 권한 헬퍼 ─────────────────────────────────────────
// getMemberBoards : 멤버에게 허용된 게시판 key 배열을 돌려줍니다. 예) ['project', 'board_123']
// settings 테이블의 'member_boards' 에 JSON 문자열(예: '["project","board_123"]')로 저장돼 있습니다.
// JSON.parse() : JSON 문자열을 자바스크립트 배열/객체로 바꿉니다. (안드로이드의 Gson.fromJson()과 비슷)
// filter(k => BOARDS.has(k)) : 그 사이에 삭제된 게시판 key는 빼고 돌려줍니다.
// try/catch : 저장된 값이 깨져 있어도 서버가 멈추지 않고 빈 배열(아무 게시판도 허용 안 함)로 처리합니다.
function getMemberBoards() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'member_boards'").get();
  try {
    const list = JSON.parse(row?.value || '[]');
    return Array.isArray(list) ? list.filter(k => BOARDS.has(k)) : [];
  } catch {
    return [];
  }
}

// isAdmin : 지금 요청을 보낸 사람이 관리자로 로그인했는지 확인합니다.
// req.session.role : 로그인할 때 저장한 'admin' 또는 'member' 값입니다.
function isAdmin(req) {
  return req.session?.role === 'admin';
}

// canAccessBoard : 지금 로그인한 사람이 이 게시판을 볼 수 있는지 확인합니다.
// 관리자는 모든 게시판, 멤버는 허용된 게시판만 true 입니다.
function canAccessBoard(req, boardKey) {
  return isAdmin(req) || getMemberBoards().includes(boardKey);
}

// authInfo : 로그인 상태 정보를 화면(프론트엔드)에 돌려줄 모양으로 만듭니다.
// memberBoards : 멤버일 때만 허용 게시판 목록을 넣고, 관리자는 null(제한 없음)입니다.
//   화면은 이 값으로 "멤버가 처음 볼 게시판"을 정합니다.
function authInfo(req) {
  return {
    loggedIn: !!req.session.loggedIn,
    role: req.session.role || null,
    memberBoards: req.session.role === 'member' ? getMemberBoards() : null,
  };
}

// ── 로그인 상태 확인 API ───────────────────────────────────
// 브라우저가 새로고침되거나 페이지를 이동할 때 "아직 로그인 상태인지" 확인합니다.
// req.session.loggedIn : 로그인 성공 후 서버가 세션에 저장해둔 값입니다.
// 로그인 여부와 함께 role(관리자/멤버)과 멤버 허용 게시판 목록도 돌려줍니다.
app.get('/api/auth/check', (req, res) => {
  res.json(authInfo(req));
});

// ── 로그인 API ─────────────────────────────────────────────
// 사용자가 입력한 비밀번호를 DB의 해시와 비교합니다.
// bcrypt.compareSync(입력값, 저장된해시) : 입력값을 해시로 변환해서 비교합니다.
// 원래 비밀번호를 꺼내지 않고도 맞는지 틀린지 확인할 수 있습니다. (단방향 암호화의 특성)
app.post('/api/login', (req, res) => {
  const { password } = req.body;
  const adminRow  = db.prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'").get();
  const memberRow = db.prepare("SELECT value FROM settings WHERE key = 'member_password_hash'").get();
  if (!adminRow) return res.status(500).json({ error: '서버 설정 오류입니다.' });

  // 1단계: 관리자 비밀번호와 비교합니다. 맞으면 role = 'admin'
  // 2단계: 아니면 멤버 비밀번호와 비교합니다. 맞으면 role = 'member'
  // 3단계: 둘 다 아니면 null → 로그인 실패
  // 삼항연산자(조건 ? A : B)를 이어서 써서 위 순서대로 판단합니다.
  // memberRow && ... : 멤버 비밀번호가 저장돼 있을 때만 비교합니다.
  const pw = password || '';
  const role = bcrypt.compareSync(pw, adminRow.value) ? 'admin'
    : (memberRow && bcrypt.compareSync(pw, memberRow.value)) ? 'member'
    : null;
  if (!role) return res.status(401).json({ error: '비밀번호가 틀렸습니다.' });

  // 로그인 성공 : 세션에 로그인 여부와 로그인한 사람의 종류(role)를 기록합니다.
  // 이후 모든 요청에서 req.session.role 을 보고 관리자/멤버 권한을 구분합니다.
  req.session.loggedIn = true;
  req.session.role = role;
  res.json({ ok: true, ...authInfo(req) });
});

// ── 로그아웃 API ───────────────────────────────────────────
// 세션을 삭제해서 로그인 상태를 초기화합니다.
app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {});
  res.json({ ok: true });
});

// ── 인증 검사 미들웨어 ─────────────────────────────────────
// 이 함수는 아래 모든 /api 요청이 실행되기 전에 먼저 실행됩니다.
// 로그인된 상태면 next()를 호출해서 원래 요청을 계속 처리합니다.
// 로그인이 안 됐으면 401 오류를 반환하고 요청을 차단합니다.
// 401 : HTTP 상태 코드로 "인증 필요"를 의미합니다.
function requireAuth(req, res, next) {
  if (req.session?.loggedIn) return next();
  return res.status(401).json({ error: '로그인이 필요합니다.' });
}
// /api로 시작하는 모든 요청(위의 로그인/로그아웃/확인 API 제외)에 인증 검사를 적용합니다.
// 위에서 이미 처리된 /api/auth/check, /api/login, /api/logout 요청은 여기까지 오지 않습니다.
app.use('/api', requireAuth);

// ── 관리자 전용 검사 ───────────────────────────────────────
// 게시판 추가/이름변경/삭제, 멤버 권한 설정처럼 관리자만 할 수 있는 API 앞에 붙입니다.
// 403 : HTTP 상태 코드로 "로그인은 했지만 권한이 없음"을 뜻합니다. (401은 "로그인 안 됨")
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  return res.status(403).json({ error: '관리자만 사용할 수 있는 기능입니다.' });
}

// forbidBoard : "이 게시판에 권한이 없음" 응답을 보냅니다. 여러 곳에서 같은 문구를 쓰려고 함수로 뺐습니다.
function forbidBoard(res) {
  return res.status(403).json({ error: '이 게시판에 접근할 권한이 없습니다.' });
}

// ── 게시글 단위 권한 검사 (멤버용) ─────────────────────────
// app.use('/api/posts/:id', ...) : /api/posts/5, /api/posts/5/pin, /api/posts/5/comments/3 처럼
// 특정 게시글 번호가 들어간 모든 요청에서, 실제 처리 코드보다 먼저 실행됩니다.
// 게시글이 속한 게시판을 찾아서, 멤버가 볼 수 없는 게시판이면 403으로 막습니다.
// (글 보기·수정·삭제·고정·이동·댓글을 한 곳에서 모두 검사할 수 있어서, 각 API마다 검사 코드를 넣지 않았습니다.)
// 첨부파일 업로드(multer)보다 먼저 실행되므로, 권한이 없으면 파일이 서버에 저장되지도 않습니다.
app.use('/api/posts/:id', (req, res, next) => {
  if (isAdmin(req)) return next();
  const post = db.prepare('SELECT board FROM posts WHERE id = ?').get(req.params.id);
  // 글이 없으면 뒤쪽 원래 API가 404(찾을 수 없음)를 돌려주도록 그대로 넘깁니다.
  if (!post) return next();
  if (!canAccessBoard(req, post.board)) return forbidBoard(res);
  next();
});

// 게시글 첨부파일(/api/files/번호) : 파일 → 게시글 → 게시판 순서로 찾아서 검사합니다.
// JOIN : 두 테이블을 연결해서 한 번에 조회하는 SQL 문법입니다. (files.post_id 와 posts.id 가 같은 줄끼리 연결)
app.use('/api/files/:id', (req, res, next) => {
  if (isAdmin(req)) return next();
  const row = db.prepare('SELECT p.board FROM files f JOIN posts p ON p.id = f.post_id WHERE f.id = ?').get(req.params.id);
  if (row && !canAccessBoard(req, row.board)) return forbidBoard(res);
  next();
});

// 댓글 첨부파일(/api/comment-files/번호) : 파일 → 댓글 → 게시글 → 게시판 순서로 찾아서 검사합니다.
app.use('/api/comment-files/:id', (req, res, next) => {
  if (isAdmin(req)) return next();
  const row = db.prepare(`
    SELECT p.board FROM comment_files cf
    JOIN comments c ON c.id = cf.comment_id
    JOIN posts    p ON p.id = c.post_id
    WHERE cf.id = ?
  `).get(req.params.id);
  if (row && !canAccessBoard(req, row.board)) return forbidBoard(res);
  next();
});

// ── 멤버 권한 설정 API (관리자 전용) ───────────────────────
// GET : 지금 멤버에게 허용된 게시판 key 목록을 돌려줍니다. 예) { boards: ['project', 'board_123'] }
app.get('/api/member-boards', requireAdmin, (req, res) => {
  res.json({ boards: getMemberBoards() });
});

// PUT : 관리자가 체크한 게시판 목록을 저장합니다. 요청 예) { boards: ['project', 'board_123'] }
app.put('/api/member-boards', requireAdmin, (req, res) => {
  // Array.isArray() : 배열인지 확인합니다. 배열이 아니면 잘못된 요청으로 봅니다.
  if (!Array.isArray(req.body.boards)) return res.status(400).json({ error: '게시판 목록 형식이 올바르지 않습니다.' });
  const picked = new Set(req.body.boards);
  // 게시판 메뉴 순서(sort_order)대로 정렬해서 저장합니다.
  // 멤버가 로그인하면 이 목록의 첫 번째 게시판이 처음 화면이 되기 때문에, 메뉴 위쪽 게시판이 먼저 오게 합니다.
  // 존재하지 않는 key 는 자연스럽게 빠집니다.
  const ordered = db.prepare('SELECT key FROM boards ORDER BY sort_order ASC, created_at ASC').all()
    .map(b => b.key)
    .filter(k => picked.has(k));
  // INSERT … ON CONFLICT(key) DO UPDATE : 이미 저장된 값이 있으면 바꾸고, 없으면 새로 넣습니다.
  // JSON.stringify() : 배열을 JSON 문자열로 바꿔서 한 칸(value)에 저장합니다.
  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('member_boards', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(JSON.stringify(ordered));
  res.json({ boards: ordered });
});

// ── 게시판 목록 조회 ───────────────────────────────────────
// 프론트엔드에서 사이드바 메뉴를 그릴 때 이 API로 게시판 목록을 가져갑니다.
// parent_key 도 함께 반환해서 프론트엔드가 부모-하위 메뉴 구조를 만들 수 있게 합니다.
app.get('/api/boards', (req, res) => {
  // sort_order 오름차순 → created_at 오름차순 순으로 정렬해서 반환합니다.
  const boards = db.prepare('SELECT key, label, parent_key FROM boards ORDER BY sort_order ASC, created_at ASC').all();
  if (isAdmin(req)) return res.json(boards);

  // 멤버 : 허용된 게시판만 돌려줍니다.
  // 부모 게시판은 허용하지 않고 하위 게시판만 허용한 경우, 화면 메뉴는 부모 밑에 하위를 그리기 때문에
  // 부모가 없으면 하위 메뉴도 안 보이게 됩니다. 그래서 그런 하위 게시판은 parent_key 를 null 로 바꿔 최상위 메뉴로 보여줍니다.
  const allowed = new Set(getMemberBoards());
  res.json(
    boards
      .filter(b => allowed.has(b.key))
      .map(b => ({ ...b, parent_key: allowed.has(b.parent_key) ? b.parent_key : null }))
  );
});

// ── 게시판 추가 ────────────────────────────────────────────
// 사용자가 "게시판 추가하기" 또는 폴더 아이콘으로 새 메뉴를 만들 때 호출됩니다.
// parentKey : 하위 메뉴로 추가할 때 부모 게시판 key를 함께 보냅니다. 없으면 최상위 메뉴입니다.
// requireAdmin : 게시판 추가/이름변경/삭제는 관리자만 할 수 있습니다. (아래 PUT, DELETE 도 동일)
app.post('/api/boards', requireAdmin, (req, res) => {
  const { label, parentKey } = req.body;

  // label(게시판 이름)이 없으면 오류를 반환합니다.
  if (!label?.trim()) return res.status(400).json({ error: '게시판 이름을 입력해주세요.' });

  const trimmed = label.trim();

  // 같은 이름의 게시판이 이미 있는지 확인합니다.
  const existing = db.prepare('SELECT key FROM boards WHERE label = ?').get(trimmed);
  if (existing) return res.status(409).json({ error: '같은 이름의 게시판이 이미 있습니다.' });

  // 새 게시판의 key를 타임스탬프 기반으로 자동 생성합니다.
  // 예) 'board_1715000000000' — 사용자가 직접 입력할 필요 없습니다.
  const key = 'board_' + Date.now();

  // 현재 게시판 수를 sort_order로 사용해서 항상 맨 아래에 추가됩니다.
  const sortOrder = db.prepare('SELECT COUNT(*) as count FROM boards').get().count;

  // parentKey 가 실제로 존재하는 게시판일 때만 부모로 인정합니다.
  // 없거나 잘못된 값이면 최상위 메뉴(NULL)로 만듭니다.
  const resolvedParent = (parentKey && BOARDS.has(parentKey)) ? parentKey : null;

  db.prepare('INSERT INTO boards (key, label, sort_order, parent_key) VALUES (?, ?, ?, ?)').run(key, trimmed, sortOrder, resolvedParent);

  // 서버 메모리의 BOARDS Set에도 추가해서 새 게시판에 글을 바로 쓸 수 있게 합니다.
  BOARDS.add(key);

  // parent_key 도 함께 반환해서 프론트엔드가 바로 트리 구조를 업데이트할 수 있게 합니다.
  res.json({ key, label: trimmed, parent_key: resolvedParent });
});

// ── 게시판 이름 수정 ────────────────────────────────────────
// 사용자가 추가한 게시판(key가 'board_'로 시작)의 이름을 바꿀 때 호출됩니다.
// PUT /api/boards/:key → 특정 key의 게시판 이름을 label로 변경합니다.
app.put('/api/boards/:key', requireAdmin, (req, res) => {
  const { key } = req.params;    // URL에서 게시판 key를 꺼냅니다. 예) /api/boards/board_123 → key = 'board_123'
  const { label } = req.body;   // 요청 body에서 새 이름을 꺼냅니다.

  // 기본 게시판은 수정할 수 없습니다.
  if (DEFAULT_BOARD_KEYS.has(key))
    return res.status(403).json({ error: '기본 게시판은 수정할 수 없습니다.' });

  // 존재하지 않는 게시판이면 오류를 반환합니다.
  if (!BOARDS.has(key))
    return res.status(404).json({ error: '게시판을 찾을 수 없습니다.' });

  // 이름이 비어 있으면 오류를 반환합니다.
  if (!label?.trim())
    return res.status(400).json({ error: '게시판 이름을 입력해주세요.' });

  const trimmed = label.trim();

  // 같은 이름이 이미 있는지 확인합니다. 자기 자신(key)은 제외하고 비교합니다.
  const existing = db.prepare('SELECT key FROM boards WHERE label = ? AND key != ?').get(trimmed, key);
  if (existing) return res.status(409).json({ error: '같은 이름의 게시판이 이미 있습니다.' });

  // DB의 게시판 이름을 업데이트합니다.
  db.prepare('UPDATE boards SET label = ? WHERE key = ?').run(trimmed, key);

  res.json({ key, label: trimmed });
});

// ── 게시판 부모 변경 (다른 메뉴 밑으로 옮기기 / 최상위로 꺼내기) ──────────
// 왼쪽 메뉴 편집 모드에서 메뉴를 끌어다 다른 메뉴 위에 놓거나, 하위 메뉴의 ↩ 꺼내기 버튼을 누를 때 호출됩니다.
// PUT /api/boards/:key/parent → 특정 key 게시판의 parent_key(부모 게시판 key) 칸만 바꿉니다.
//   요청 예) { parentKey: 'board_123' } → board_123 의 하위 메뉴로 옮깁니다.
//           { parentKey: null }        → 최상위 메뉴로 꺼냅니다.
// 게시글은 게시판 key 로 연결되어 있고 key 는 바뀌지 않으므로, 글·댓글·첨부파일은 건드리지 않습니다.
// 메뉴 순서(sort_order)도 바꾸지 않습니다. 그래서 다시 꺼내면 원래 있던 자리로 돌아옵니다.
app.put('/api/boards/:key/parent', requireAdmin, (req, res) => {
  const { key } = req.params;   // 옮길 게시판의 key 입니다. 예) /api/boards/board_123/parent → key = 'board_123'
  // A || B : A 가 비어 있으면(없음, null, 빈 글자) B 를 씁니다. parentKey 가 없으면 null(최상위 메뉴)로 봅니다.
  const parentKey = req.body.parentKey || null;

  // 기본 게시판은 이름 변경/삭제와 마찬가지로 옮길 수 없습니다.
  if (DEFAULT_BOARD_KEYS.has(key))
    return res.status(403).json({ error: '기본 게시판은 옮길 수 없습니다.' });

  // 존재하지 않는 게시판이면 오류를 반환합니다.
  if (!BOARDS.has(key))
    return res.status(404).json({ error: '게시판을 찾을 수 없습니다.' });

  // 다른 메뉴 밑으로 옮길 때만 아래 검사를 합니다. (최상위로 꺼낼 때는 parentKey 가 null 이라 건너뜁니다)
  if (parentKey) {
    // 자기 자신을 자기 부모로 만들 수는 없습니다.
    if (parentKey === key)
      return res.status(400).json({ error: '자기 자신 밑으로는 옮길 수 없습니다.' });

    // 옮길 곳(새 부모)이 실제로 있는 게시판인지 확인합니다.
    if (!BOARDS.has(parentKey))
      return res.status(404).json({ error: '옮길 곳의 게시판을 찾을 수 없습니다.' });

    // 화면의 왼쪽 메뉴는 "최상위 → 하위" 2단계까지만 그립니다. 3단계가 되면 그 메뉴는 화면에 그려지지 않습니다.
    // 그래서 3단계가 되는 두 가지 경우를 막습니다.

    // (1) 옮길 곳이 이미 다른 메뉴의 하위 메뉴인 경우
    const parent = db.prepare('SELECT parent_key FROM boards WHERE key = ?').get(parentKey);
    if (parent.parent_key)
      return res.status(400).json({ error: '하위 메뉴 밑으로는 옮길 수 없습니다.' });

    // (2) 옮기려는 게시판이 자기 하위 메뉴를 가지고 있는 경우 (그 하위 메뉴들이 3단계가 됩니다)
    // COUNT(*) : 조건에 맞는 줄이 몇 개인지 세는 SQL 문법입니다.
    const childCount = db.prepare('SELECT COUNT(*) as count FROM boards WHERE parent_key = ?').get(key).count;
    if (childCount > 0)
      return res.status(400).json({ error: '하위 메뉴가 있는 게시판은 다른 메뉴 밑으로 옮길 수 없습니다.' });
  }

  // UPDATE … SET parent_key = ? : 해당 게시판의 부모만 바꿉니다. null 을 넣으면 최상위 메뉴가 됩니다.
  db.prepare('UPDATE boards SET parent_key = ? WHERE key = ?').run(parentKey, key);

  // 바뀐 parent_key 를 돌려줘서 화면이 바로 메뉴 구조를 다시 그릴 수 있게 합니다.
  res.json({ key, parent_key: parentKey });
});

// ── 게시판 삭제 ────────────────────────────────────────────
// 사용자가 추가한 게시판과 그 안의 게시글/댓글/첨부파일을 모두 삭제합니다.
// DELETE /api/boards/:key → 해당 key의 게시판을 삭제합니다.
app.delete('/api/boards/:key', requireAdmin, (req, res) => {
  const { key } = req.params;

  // 기본 게시판은 삭제할 수 없습니다.
  if (DEFAULT_BOARD_KEYS.has(key))
    return res.status(403).json({ error: '기본 게시판은 삭제할 수 없습니다.' });

  // 존재하지 않는 게시판이면 오류를 반환합니다.
  if (!BOARDS.has(key))
    return res.status(404).json({ error: '게시판을 찾을 수 없습니다.' });

  // 해당 게시판의 모든 게시글 id를 가져옵니다.
  const posts = db.prepare('SELECT id FROM posts WHERE board = ?').all(key);
  const postIds = posts.map(p => p.id);

  // 게시글이 하나 이상 있을 때만 관련 데이터를 삭제합니다.
  if (postIds.length > 0) {
    // SQL의 IN (?, ?, ...) 절에 쓸 ? 자리를 게시글 수만큼 만듭니다.
    const postPH = postIds.map(() => '?').join(',');

    // 게시글에 달린 댓글 id를 모두 가져옵니다.
    const comments = db.prepare(`SELECT id FROM comments WHERE post_id IN (${postPH})`).all(...postIds);
    const commentIds = comments.map(c => c.id);

    if (commentIds.length > 0) {
      const cmtPH = commentIds.map(() => '?').join(',');
      // 댓글 첨부파일을 디스크에서도 삭제합니다.
      const cmtFiles = db.prepare(`SELECT file_path FROM comment_files WHERE comment_id IN (${cmtPH})`).all(...commentIds);
      cmtFiles.forEach(f => { try { fs.unlinkSync(f.file_path); } catch {} });
      db.prepare(`DELETE FROM comment_files WHERE comment_id IN (${cmtPH})`).run(...commentIds);
    }

    // 게시글 첨부파일을 디스크에서도 삭제합니다.
    const postFiles = db.prepare(`SELECT file_path FROM files WHERE post_id IN (${postPH})`).all(...postIds);
    postFiles.forEach(f => { try { fs.unlinkSync(f.file_path); } catch {} });
    db.prepare(`DELETE FROM files     WHERE post_id IN (${postPH})`).run(...postIds);

    // 댓글을 삭제합니다.
    db.prepare(`DELETE FROM comments  WHERE post_id IN (${postPH})`).run(...postIds);

    // 게시글을 삭제합니다.
    db.prepare('DELETE FROM posts WHERE board = ?').run(key);
  }

  // 게시판 자체를 DB에서 삭제합니다.
  db.prepare('DELETE FROM boards WHERE key = ?').run(key);
  // 서버 메모리의 BOARDS Set에서도 제거합니다.
  BOARDS.delete(key);

  res.json({ ok: true });
});

// ── 게시글 목록 (페이지네이션 + 검색) ───────────────────────
app.get('/api/posts', (req, res) => {
  const board  = getBoard(req.query.board);
  // 멤버가 허용되지 않은 게시판의 목록을 요청하면 막습니다.
  // 허용된 게시판이 하나도 없으면(관리자가 아직 체크하지 않음) 그 상황에 맞는 안내 문구를 보냅니다.
  if (!canAccessBoard(req, board)) {
    if (getMemberBoards().length === 0)
      return res.status(403).json({ error: '허용된 게시판이 없습니다. 관리자에게 문의하세요.' });
    return forbidBoard(res);
  }
  const page   = Math.max(1, parseInt(req.query.page) || 1);
  const limit  = 10;
  const offset = (page - 1) * limit;

  // req.query.search : URL에 ?search=키워드 형태로 넘어오는 검색어입니다.
  // trim() : 앞뒤 공백을 제거합니다. 사용자가 실수로 공백만 입력한 경우를 막습니다.
  // || '' : search 파라미터가 없으면 빈 문자열('')을 기본값으로 사용합니다.
  const searchRaw = (req.query.search || '').trim();

  // 검색어가 있을 때만 SQL LIKE 조건을 추가합니다.
  // LIKE '%검색어%' : 제목이나 내용 어디든 검색어가 포함된 글을 찾습니다.
  // % 는 SQL 와일드카드로, '어떤 문자든 0개 이상'을 의미합니다.
  const searchParam = searchRaw ? `%${searchRaw}%` : null;

  // 검색어 유무에 따라 WHERE 조건이 달라집니다.
  // searchParam이 있으면 제목(title) 또는 내용(content)에 검색어가 포함된 글만 조회합니다.
  const countSql = searchParam
    ? 'SELECT COUNT(*) as count FROM posts WHERE board = ? AND (title LIKE ? OR content LIKE ?)'
    : 'SELECT COUNT(*) as count FROM posts WHERE board = ?';
  const countArgs = searchParam ? [board, searchParam, searchParam] : [board];
  const { count } = db.prepare(countSql).get(...countArgs);

  // 목록 조회 SQL도 검색 조건을 함께 적용합니다.
  // ORDER BY 설명:
  //   1순위: 제목에 '완료'가 포함된 글은 1, 아니면 0 → 0이 먼저(위), 1이 나중(아래)에 옴
  //          CASE WHEN ... THEN ... ELSE ... END : SQL의 if/else 문법입니다.
  //          LIKE '%완료%' : 제목 어디에든 '완료'가 들어있으면 true입니다.
  //   2순위: 제목에 '미정'이 포함된 글도 같은 방식으로 맨 뒤로 보냅니다.
  //          최종 순서는 일반글 → '미정' 글 → '완료' 글 입니다.
  //   3순위: 같은 그룹 안에서는 작성일 최신순으로 정렬합니다.
  //   4순위: 날짜도 같으면 id가 큰 것(나중에 쓴 글)이 위로 옵니다.
  // 이 정렬이 LIMIT/OFFSET(페이징)보다 먼저 적용되기 때문에,
  // '완료'·'미정' 글은 전체 글 중 맨 마지막 페이지 하단에 위치하게 됩니다.
  //
  // 단, '유지보수(완료)' 게시판(maintenance-done)은 예외입니다.
  //   이 게시판은 이미 끝난 글을 모아두는 곳이라 고정·완료·미정 규칙이 필요 없고,
  //   유지보수 게시판에서 고정해 둔 글이 옮겨지면서 고정 표시(is_pinned=1)가 그대로 남아
  //   오래된 고정글이 최신 글보다 위에 보이는 문제가 있었습니다.
  //   그래서 이 게시판은 등록일(created_at) 최신순으로만 정렬합니다.
  // 삼항연산자 (조건 ? A : B) : 조건이 true면 A, false면 B를 고르는 짧은 if/else 문법입니다.
  //   여기서는 게시판에 따라 ORDER BY 뒤에 붙일 정렬 기준 문자열을 고릅니다.
  // 백틱(`) 문자열 : 여러 줄로 쓸 수 있고 ${...} 안에 변수를 끼워 넣을 수 있는 문자열 문법입니다.
  const orderBy = board === 'maintenance-done'
    ? 'p.created_at DESC, p.id DESC'
    : `p.is_pinned DESC,
             CASE WHEN p.title LIKE '%완료%' THEN 1 ELSE 0 END ASC,
             CASE WHEN p.title LIKE '%미정%' THEN 1 ELSE 0 END ASC,
             p.created_at DESC,
             p.id DESC`;
  const listSql = `
    SELECT p.id, p.title, p.author, p.created_at, p.updated_at,
           COUNT(DISTINCT c.id) AS comment_count,
           COUNT(DISTINCT f.id) AS file_count
    FROM posts p
    LEFT JOIN comments c ON c.post_id = p.id
    LEFT JOIN files    f ON f.post_id = p.id
    WHERE p.board = ?
    ${searchParam ? 'AND (p.title LIKE ? OR p.content LIKE ?)' : ''}
    GROUP BY p.id
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  // 검색어 유무에 따라 SQL에 넘길 인자 배열이 달라집니다.
  const listArgs = searchParam
    ? [board, searchParam, searchParam, limit, offset]
    : [board, limit, offset];
  const posts = db.prepare(listSql).all(...listArgs);

  if (posts.length > 0) {
    const ids = posts.map(p => p.id);
    const placeholders = ids.map(() => '?').join(',');
    const comments = db.prepare(
      `SELECT id, post_id, author, content, created_at FROM comments WHERE post_id IN (${placeholders}) ORDER BY id`
    ).all(...ids);
    const map = {};
    comments.forEach(c => {
      if (!map[c.post_id]) map[c.post_id] = [];
      map[c.post_id].push(c);
    });
    posts.forEach(p => { p.comments = map[p.id] || []; });
  }

  res.json({
    posts,
    pagination: { total: Number(count), page, limit, totalPages: Math.ceil(Number(count) / limit) },
  });
});

// ── 전체 게시판 검색 ───────────────────────────────────────
// 머리글(헤더)의 검색창에서 호출합니다. 요청 예) /api/search?search=키워드&page=1
// 위의 게시글 목록 API(/api/posts)는 게시판 하나(board)를 꼭 정해서 그 안에서만 찾지만,
// 이 API는 게시판 구분 없이 모든 게시판에서 제목·내용에 검색어가 들어간 글을 찾습니다.
// 단, 멤버는 관리자가 허용한 게시판의 글만 결과에 나와야 하므로 게시판 조건을 따로 붙입니다.
// (이 조건이 없으면 멤버가 검색으로 막힌 게시판의 글 제목을 볼 수 있게 됩니다.)
app.get('/api/search', (req, res) => {
  // trim() : 앞뒤 공백을 제거합니다. || '' : search 값이 없으면 빈 문자열을 씁니다.
  const searchRaw = (req.query.search || '').trim();
  // parseInt() : 문자열 '2' 를 숫자 2로 바꿉니다. 숫자가 아니면 NaN 이 되어 || 1 로 1페이지가 됩니다.
  // Math.max(1, ...) : 0이나 음수가 들어와도 최소 1페이지가 되게 합니다.
  const page   = Math.max(1, parseInt(req.query.page) || 1);
  const limit  = 10;
  const offset = (page - 1) * limit;
  // 결과가 없을 때 돌려줄 빈 응답입니다. 아래 두 곳에서 같이 쓰려고 미리 만들어 둡니다.
  const emptyResult = { posts: [], pagination: { total: 0, page: 1, limit, totalPages: 0 } };

  // 검색어가 비어 있으면 모든 글이 결과로 나오게 되므로, 찾지 않고 빈 결과를 돌려줍니다.
  if (!searchRaw) return res.json(emptyResult);

  // boardKeys : 검색할 게시판 key 배열입니다.
  //   관리자 → null (게시판 제한 없음, 모든 게시판에서 찾기)
  //   멤버   → 관리자가 허용한 게시판 key 배열 (예: ['project', 'board_123'])
  // 삼항연산자(조건 ? A : B) : 조건이 true면 A, false면 B를 고릅니다.
  const boardKeys = isAdmin(req) ? null : getMemberBoards();
  // 멤버인데 허용된 게시판이 하나도 없으면 찾을 곳이 없으므로 빈 결과를 돌려줍니다.
  if (boardKeys && boardKeys.length === 0) return res.json(emptyResult);

  // LIKE '%검색어%' : 제목이나 내용 어디든 검색어가 포함된 글을 찾습니다. (% = 아무 글자 0개 이상)
  const searchParam = `%${searchRaw}%`;

  // boardCond : 멤버일 때만 붙이는 게시판 조건 SQL 입니다.
  //   IN (?, ?, ?) : "board 값이 괄호 안의 값 중 하나와 같으면" 이라는 SQL 문법입니다.
  //   map(() => '?') : 허용 게시판 개수만큼 '?' 를 만들고, join(',') 으로 '?,?,?' 처럼 이어 붙입니다.
  //   값을 SQL 문자열에 직접 넣지 않고 '?' 자리에 따로 넘기는 이유는, 이상한 글자가 SQL로 실행되는 것(SQL 인젝션)을 막기 위해서입니다.
  // 관리자일 때는 빈 문자열('')이라 조건이 붙지 않습니다.
  const boardCond = boardKeys ? `AND p.board IN (${boardKeys.map(() => '?').join(',')})` : '';
  // boardArgs : 위 '?' 자리에 들어갈 실제 게시판 key 들입니다. 관리자는 빈 배열입니다.
  const boardArgs = boardKeys || [];

  // 1단계: 전체 결과 개수를 셉니다. (페이지 번호를 몇 개 보여줄지 계산하는 데 씁니다.)
  const { count } = db.prepare(`
    SELECT COUNT(*) AS count FROM posts p
    WHERE (p.title LIKE ? OR p.content LIKE ?) ${boardCond}
  `).get(searchParam, searchParam, ...boardArgs);

  // 2단계: 현재 페이지에 보여줄 글 10개를 가져옵니다.
  // p.board 도 함께 가져와서 화면에 "어느 게시판 글인지" 표시하고, 글을 열 때 게시판 정보로 넘깁니다.
  // 여러 게시판이 섞여 있으므로 게시판별 정렬(완료/미정 뒤로 보내기, 고정글) 대신 최신 글이 위로 오게 정렬합니다.
  // LEFT JOIN + COUNT(DISTINCT ...) : 댓글 수와 첨부파일 수를 같이 셉니다. (목록 API와 같은 방식)
  // ... (스프레드 문법) : 배열 안의 값들을 하나씩 풀어서 함수 인자로 넘깁니다.
  const posts = db.prepare(`
    SELECT p.id, p.board, p.title, p.created_at,
           COUNT(DISTINCT c.id) AS comment_count,
           COUNT(DISTINCT f.id) AS file_count
    FROM posts p
    LEFT JOIN comments c ON c.post_id = p.id
    LEFT JOIN files    f ON f.post_id = p.id
    WHERE (p.title LIKE ? OR p.content LIKE ?) ${boardCond}
    GROUP BY p.id
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ? OFFSET ?
  `).all(searchParam, searchParam, ...boardArgs, limit, offset);

  // 3단계: 목록 API와 같은 모양({ posts, pagination })으로 돌려줘서 화면의 Pagination 컴포넌트를 그대로 쓸 수 있게 합니다.
  res.json({
    posts,
    pagination: { total: Number(count), page, limit, totalPages: Math.ceil(Number(count) / limit) },
  });
});

// ── 게시글 상세 ────────────────────────────────────────────
// 상세 화면에 댓글과 첨부파일까지 같이 보여주려고 게시글 하나의 관련 데이터를 모두 조회합니다.
app.get('/api/posts/:id', (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });

  const files    = db.prepare('SELECT * FROM files    WHERE post_id = ? ORDER BY id').all(req.params.id);
  const comments = db.prepare('SELECT * FROM comments WHERE post_id = ? ORDER BY id').all(req.params.id);

  // 각 댓글에 첨부파일 포함
  comments.forEach(c => {
    c.files = db.prepare('SELECT * FROM comment_files WHERE comment_id = ? ORDER BY id').all(c.id);
  });

  res.json({ ...post, files, comments });
});

// ── 게시글 작성 ────────────────────────────────────────────
// 글 등록 때 본문 데이터와 첨부파일을 한 번에 받기 위해 multipart 업로드로 처리합니다.
app.post('/api/posts', upload.array('files', 20), (req, res) => {
  const { title, content, author } = req.body;
  if (!title?.trim() || !content?.trim())
    return res.status(400).json({ error: '제목과 내용은 필수입니다.' });

  // resolveBoard() : 유지보수 게시판에서 제목에 '완료'가 포함된 글은 유지보수(완료) 게시판으로 자동 배정합니다.
  const board = resolveBoard(getBoard(req.body.board), title.trim());

  // 멤버가 허용되지 않은 게시판에 글을 쓰려고 하면 막습니다.
  // 첨부파일은 이 코드보다 먼저(multer 가) 서버에 저장해 버리므로, 막을 때는 저장된 파일을 지워서 쓰레기 파일이 남지 않게 합니다.
  // (req.files || []) : 첨부파일이 없으면 undefined 이므로 빈 배열로 바꿔서 forEach 오류를 막습니다.
  if (!canAccessBoard(req, board)) {
    (req.files || []).forEach(f => fs.unlink(f.path, () => {}));
    return forbidBoard(res);
  }

  const result = db.prepare('INSERT INTO posts (title, content, author, board) VALUES (?, ?, ?, ?)')
    .run(title.trim(), content.trim(), (author || '익명').trim(), board);

  const postId = Number(result.lastInsertRowid);
  saveFiles(postId, req.files);
  res.json({ id: postId });
});

// ── 게시글 수정 ────────────────────────────────────────────
// 글 수정 때 기존 글 내용을 바꾸고, 삭제할 파일과 새로 추가한 파일을 함께 처리합니다.
app.put('/api/posts/:id', upload.array('files', 20), (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });

  const { title, content, author, deleteFileIds } = req.body;

  // 수정 후 제목을 기준으로 게시판을 다시 결정합니다.
  // 예) 유지보수 글 제목에 '완료' 추가 → 유지보수(완료)로 이동
  //     유지보수(완료) 글 제목에서 '완료' 제거 → 유지보수로 복귀
  const newBoard = resolveBoard(post.board, title.trim());

  db.prepare(`
    UPDATE posts SET title = ?, content = ?, author = ?, board = ?,
    updated_at = datetime('now','localtime') WHERE id = ?
  `).run(title.trim(), content.trim(), (author || '익명').trim(), newBoard, req.params.id);

  // 수정 화면에서 삭제 표시한 기존 첨부파일은 실제 파일과 DB 기록을 같이 지웁니다.
  if (deleteFileIds) {
    JSON.parse(deleteFileIds).forEach(fid => deleteFile(fid));
  }

  saveFiles(req.params.id, req.files);
  res.json({ success: true });
});

// ── 게시글 삭제 ────────────────────────────────────────────
// 글을 삭제하면 게시글 파일, 댓글, 댓글 파일까지 남지 않도록 함께 정리합니다.
app.delete('/api/posts/:id', (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });

  db.prepare('SELECT * FROM files WHERE post_id = ?').all(req.params.id)
    .forEach(f => fs.unlink(f.file_path, () => {}));

  // 댓글 첨부파일도 삭제
  const commentIds = db.prepare('SELECT id FROM comments WHERE post_id = ?').all(req.params.id).map(c => c.id);
  commentIds.forEach(cid => {
    db.prepare('SELECT * FROM comment_files WHERE comment_id = ?').all(cid)
      .forEach(f => fs.unlink(f.file_path, () => {}));
    db.prepare('DELETE FROM comment_files WHERE comment_id = ?').run(cid);
  });

  db.prepare('DELETE FROM files    WHERE post_id = ?').run(req.params.id);
  db.prepare('DELETE FROM comments WHERE post_id = ?').run(req.params.id);
  db.prepare('DELETE FROM posts    WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── 게시글 고정/해제 ───────────────────────────────────────
// PATCH : HTTP에서 '일부 데이터만 바꿀 때' 쓰는 방식입니다. (PUT은 전체 교체, PATCH는 부분 수정)
// 고정 버튼을 누를 때마다 is_pinned 값을 0 ↔ 1로 전환합니다.
// 현재 값이 1(고정)이면 0(일반)으로, 0(일반)이면 1(고정)으로 바꿉니다.
app.patch('/api/posts/:id/pin', (req, res) => {
  // 먼저 해당 게시글이 존재하는지 확인합니다. 없으면 404 오류를 돌려줍니다.
  const post = db.prepare('SELECT id, is_pinned FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });

  // is_pinned가 1이면 0으로, 0이면 1로 전환합니다.
  // ! 연산자: true → false, false → true 처럼 값을 반전시킵니다.
  // Number(): Boolean을 숫자로 바꿉니다. true → 1, false → 0
  const newValue = Number(!post.is_pinned);
  db.prepare('UPDATE posts SET is_pinned = ? WHERE id = ?').run(newValue, req.params.id);

  // 변경된 고정 상태를 응답으로 돌려줍니다. 프론트엔드에서 화면을 바로 업데이트할 때 씁니다.
  res.json({ is_pinned: newValue });
});

// ── 게시글 게시판 이동 ─────────────────────────────────────
// 완료 버튼을 눌렀을 때처럼, 글의 게시판을 직접 지정해서 옮길 때 사용합니다.
// req.body.board : 이동할 대상 게시판 key (예: 'maintenance-done')
app.patch('/api/posts/:id/move', (req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });

  // 이동할 게시판이 실제로 존재하는 게시판인지 확인합니다.
  const targetBoard = req.body.board;
  if (!BOARDS.has(targetBoard)) return res.status(400).json({ error: '존재하지 않는 게시판입니다.' });
  // 멤버는 허용된 게시판으로만 옮길 수 있습니다. (원래 게시판 권한은 위의 /api/posts/:id 검사에서 이미 확인)
  if (!canAccessBoard(req, targetBoard)) return forbidBoard(res);

  db.prepare('UPDATE posts SET board = ? WHERE id = ?').run(targetBoard, req.params.id);
  res.json({ board: targetBoard });
});

// ── 댓글 작성 ─────────────────────────────────────────────
// 댓글 등록 때 댓글 내용과 댓글 첨부파일을 한 번에 저장합니다.
app.post('/api/posts/:id/comments', upload.array('files', 10), (req, res) => {
  const { author, content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: '댓글 내용은 필수입니다.' });

  const result = db.prepare('INSERT INTO comments (post_id, author, content) VALUES (?, ?, ?)')
    .run(req.params.id, (author || '익명').trim(), content.trim());

  const commentId = Number(result.lastInsertRowid);
  saveCommentFiles(commentId, req.files);

  const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(commentId);
  comment.files = db.prepare('SELECT * FROM comment_files WHERE comment_id = ? ORDER BY id').all(commentId);
  res.json(comment);
});

// ── 댓글 수정 ─────────────────────────────────────────────
// JavaScript 주석 문법: // 뒤의 글은 서버 실행에 영향을 주지 않는 설명입니다. 댓글 수정 요청이 오면 해당 게시글에 속한 댓글인지 확인한 뒤 내용만 바꿉니다.
app.put('/api/posts/:id/comments/:cid', (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: '댓글 내용은 필수입니다.' });

  const comment = db.prepare('SELECT * FROM comments WHERE id = ? AND post_id = ?').get(req.params.cid, req.params.id);
  if (!comment) return res.status(404).json({ error: '댓글을 찾을 수 없습니다.' });

  db.prepare('UPDATE comments SET content = ? WHERE id = ? AND post_id = ?')
    .run(content.trim(), req.params.cid, req.params.id);

  const updatedComment = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.cid);
  updatedComment.files = db.prepare('SELECT * FROM comment_files WHERE comment_id = ? ORDER BY id').all(req.params.cid);
  res.json(updatedComment);
});

// ── 댓글 삭제 ─────────────────────────────────────────────
// 댓글 삭제 때 댓글에 붙은 첨부파일도 같이 지워서 불필요한 파일이 남지 않게 합니다.
app.delete('/api/posts/:id/comments/:cid', (req, res) => {
  const cfList = db.prepare('SELECT * FROM comment_files WHERE comment_id = ?').all(req.params.cid);
  cfList.forEach(f => fs.unlink(f.file_path, () => {}));
  db.prepare('DELETE FROM comment_files WHERE comment_id = ?').run(req.params.cid);
  db.prepare('DELETE FROM comments WHERE id = ? AND post_id = ?').run(req.params.cid, req.params.id);
  res.json({ success: true });
});

// ── 댓글 파일 다운로드 ────────────────────────────────────
// 댓글 첨부파일을 원래 파일명으로 내려받을 수 있게 다운로드 응답을 보냅니다.
app.get('/api/comment-files/:id/download', (req, res) => {
  const file = db.prepare('SELECT * FROM comment_files WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
  res.download(file.file_path, file.original_name);
});

// ── 댓글 파일 삭제 ───────────────────────────────────────
// 댓글 첨부파일 하나만 삭제할 때 실제 파일과 DB 기록을 함께 삭제합니다.
app.delete('/api/comment-files/:id', (req, res) => {
  const file = db.prepare('SELECT * FROM comment_files WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
  fs.unlink(file.file_path, () => {});
  db.prepare('DELETE FROM comment_files WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── 파일 다운로드 ──────────────────────────────────────────
// 게시글 첨부파일을 원래 파일명으로 내려받을 수 있게 다운로드 응답을 보냅니다.
app.get('/api/files/:id/download', (req, res) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
  res.download(file.file_path, file.original_name);
});

// ── 게시글 파일 삭제 ──────────────────────────────────────
// 게시글 첨부파일 하나만 삭제할 때 실제 파일과 DB 기록을 함께 삭제합니다.
app.delete('/api/files/:id', (req, res) => {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
  fs.unlink(file.file_path, () => {});
  db.prepare('DELETE FROM files WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ── 헬퍼 ──────────────────────────────────────────────────
// 게시글에 새로 첨부한 파일 정보를 files 테이블에 저장합니다.
function saveFiles(postId, files) {
  if (!files || files.length === 0) return;
  const stmt = db.prepare(
    'INSERT INTO files (post_id, filename, original_name, file_path, file_size) VALUES (?, ?, ?, ?, ?)'
  );
  files.forEach(f => {
    // Store the original display name separately because the saved disk name has a unique suffix.
    const originalName = decodeUploadName(f.originalname);
    stmt.run(postId, f.filename, originalName, f.path, f.size);
  });
}

// 댓글에 새로 첨부한 파일 정보를 comment_files 테이블에 저장합니다.
function saveCommentFiles(commentId, files) {
  if (!files || files.length === 0) return;
  const stmt = db.prepare(
    'INSERT INTO comment_files (comment_id, filename, original_name, file_path, file_size) VALUES (?, ?, ?, ?, ?)'
  );
  files.forEach(f => {
    // Store the original display name separately because the saved disk name has a unique suffix.
    const originalName = decodeUploadName(f.originalname);
    stmt.run(commentId, f.filename, originalName, f.path, f.size);
  });
}

// Restore Korean filenames that multer can receive as Latin-1 encoded text.
function decodeUploadName(name) {
  return Buffer.from(name, 'latin1').toString('utf8');
}

// Remove characters Windows cannot use in filenames and keep the saved name readable.
function sanitizeFileBaseName(name) {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

// 수정 화면에서 삭제한 게시글 첨부파일을 실제 파일과 DB에서 함께 제거합니다.
function deleteFile(fileId) {
  const file = db.prepare('SELECT * FROM files WHERE id = ?').get(fileId);
  if (!file) return;
  fs.unlink(file.file_path, () => {});
  db.prepare('DELETE FROM files WHERE id = ?').run(fileId);
}

function getBoard(board) {
  return BOARDS.has(board) ? board : 'project';
}

// resolveBoard : 게시판 key와 제목을 받아 실제로 저장할 게시판 key를 결정합니다.
// 유지보수 게시판에서만 제목에 '완료'가 포함되면 유지보수(완료)로 자동 이동합니다.
// - 유지보수 게시판 + 제목에 '완료' 포함 → 유지보수(완료)로 이동
// - 유지보수(완료) 게시판에 있는 글은 제목과 무관하게 그대로 유지 (완료 버튼으로 옮긴 글이 수정 시 되돌아가는 문제 방지)
// - 그 외 게시판은 변경 없음
function resolveBoard(board, title) {
  // includes() : 문자열 안에 특정 단어가 들어있는지 확인합니다. (안드로이드의 String.contains()와 같습니다)
  if (board === 'maintenance' && title.includes('완료')) return 'maintenance-done';
  return board;
}

// Vue Router history mode 를 위해 API/업로드 외 경로는 index.html 로 fallback
if (fs.existsSync(distDir)) {
  app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

// Use plain HTTP again so every office laptop can connect without installing certificates.
// app.listen() 은 켜진 HTTP 서버 객체를 돌려줍니다.
// 할 일 앱의 실시간 알림(WebSocket)을 같은 3000번 포트에서 받으려고 이 객체를 변수 server 에 담아 넘겨줍니다.
const server = app.listen(PORT, HOST, () => {
  console.log(`게시판 서버 실행 중 → http://${DISPLAY_HOST}:${PORT}`);
  console.log(`할 일 앱       → http://${DISPLAY_HOST}:${PORT}/todo`);
});
attachTodoWebSocket(server);
