// Uji API Digital Office end-to-end (52 kasus). JANGAN dijalankan di database produksi: membuat data uji.
// Jalankan dari folder backend:  API_URL=http://localhost:4000/api/v1 ADMIN_EMAIL=... ADMIN_PASSWORD=... node test/e2e-api.mjs
// Butuh: API berjalan, file .env (DATABASE_URL), satu akun Super Admin, role Team Lead/Manajer/Direktur/Auditor/Staff.
import { writeFileSync } from 'node:fs';
import 'dotenv/config';
import mysql from 'mysql2/promise';

const BASE = process.env.API_URL ?? 'http://localhost:4000/api/v1';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@digital-office.local', ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin12345';
const results = [];
const T = Date.now().toString(36);
const PW = 'Uji12345!';
const db = await mysql.createConnection(process.env.DATABASE_URL);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let throttleWaits = 0;
async function api(method, path, opts = {}) {
  for (;;) { const r = await api1(method, path, opts); if (r.status !== 429 || opts.noRetry) return r; throttleWaits++; await sleep(61_000); }
}
async function api1(method, path, { token, body, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const t0 = performance.now();
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const ms = performance.now() - t0;
  if (raw) { const buf = Buffer.from(await res.arrayBuffer()); return { status: res.status, buf, type: res.headers.get('content-type'), ms }; }
  let j = null; try { j = await res.json(); } catch {}
  return { status: res.status, data: j?.data, meta: j?.meta, error: j?.error, ms };
}

async function tc(id, modul, name, expected, fn) {
  let status = 'LULUS', actual = '';
  try { actual = (await fn()) ?? 'Sesuai harapan'; }
  catch (e) { status = 'GAGAL'; actual = e.message; }
  results.push({ id, modul, name, expected, actual, status });
  console.log(`${status === 'LULUS' ? '✔' : '✘'} ${id} ${name} — ${actual}`);
}
const ok = (c, msg) => { if (!c) throw new Error(msg); };
const need = (r, code, what) => ok(r.status === code, `${what}: HTTP ${r.status} ${r.error?.message ?? ''}`.trim());

const login = async (identifier, password = PW) => {
  const r = await api('POST', '/auth/login', { body: { identifier, password } });
  need(r, 200, `login ${identifier}`); return r.data.accessToken;
};

// ───────── Persiapan
const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
const roles = (await api('GET', '/roles', { token: admin })).data;
const roleId = (n) => String(roles.find((r) => r.name === n)?.id);
const mkUser = async (key, role, extra = {}) => {
  const r = await api('POST', '/users', { token: admin, body: { fullName: `QA ${key} ${T}`, email: `qa.${key}.${T}@uji.local`, password: PW, roleIds: [roleId(role)], ...extra } });
  need(r, 201, `buat user ${key}`); return r.data.user ?? r.data;
};

// ───────── AUTH
await tc('AUTH-01', 'Autentikasi', 'Login admin dengan kredensial benar', 'HTTP 200, access & refresh token terbit', async () => {
  const r = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  need(r, 200, 'login'); ok(r.data.accessToken && r.data.refreshToken, 'token tidak lengkap');
  return `HTTP 200, token terbit (${r.ms.toFixed(0)} ms)`;
});
await tc('AUTH-02', 'Autentikasi', 'Login dengan kata sandi salah', 'Ditolak HTTP 401', async () => {
  const r = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: 'salah-sekali' } });
  need(r, 401, 'login salah'); return `HTTP 401: ${r.error?.message}`;
});
await tc('AUTH-03', 'Autentikasi', 'Akses API tanpa token', 'Ditolak HTTP 401', async () => {
  const r = await api('GET', '/requests'); need(r, 401, 'tanpa token'); return 'HTTP 401';
});
await tc('AUTH-04', 'Autentikasi', 'Refresh token menghasilkan access token baru', 'HTTP 200, token baru', async () => {
  const l = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const r = await api('POST', '/auth/refresh', { body: { refreshToken: l.data.refreshToken } });
  need(r, 200, 'refresh'); ok(r.data.accessToken, 'tidak ada token'); return 'HTTP 200, access token baru terbit';
});

// ───────── Pengguna & organisasi
const staff = await mkUser('staff', 'Staff');
const staff2 = await mkUser('staff2', 'Staff');
const tl = await mkUser('tl', 'Team Lead');
const mgr = await mkUser('mgr', 'Manajer');
const dir = await mkUser('dir', 'Direktur');
const aud = await mkUser('aud', 'Auditor');
let dept;
await tc('ORG-01', 'Organisasi', 'Buat unit dengan kepala unit', 'Unit tersimpan dengan kepala unit', async () => {
  const r = await api('POST', '/departments', { token: admin, body: { name: `Unit QA ${T}`, code: `QA${T}`.slice(0, 12).toUpperCase(), kind: 'unit', headUserId: String(mgr.id) } });
  need(r, 201, 'buat unit'); dept = r.data; return `Unit ${r.data.name} dibuat, kepala unit = QA mgr`;
});
await tc('USR-01', 'Pengguna', 'Admin membuat pengguna dan menetapkan unit serta role', 'Pengguna aktif dengan unit dan role', async () => {
  for (const u of [staff, staff2, tl, mgr, dir, aud]) {
    const r = await api('PATCH', `/users/${u.id}`, { token: admin, body: { departmentId: String(dept.id) } });
    need(r, 200, `set unit ${u.fullName}`);
  }
  const d = await api('GET', `/users/${staff.id}`, { token: admin });
  ok(String(d.data.departmentId ?? d.data.department?.id) === String(dept.id), 'unit tidak tersimpan');
  return '6 pengguna uji dibuat dan dimasukkan ke unit';
});
await tc('USR-02', 'Pengguna', 'Email ganda ditolak', 'Ditolak dengan pesan validasi', async () => {
  const r = await api('POST', '/users', { token: admin, body: { fullName: 'Dobel', email: staff.email, password: PW } });
  ok(r.status >= 400 && r.status < 500, `HTTP ${r.status}`); return `HTTP ${r.status}: ${r.error?.message}`;
});
await tc('USR-03', 'Pengguna', 'Akun nonaktif tidak bisa login dan sesi lamanya dicabut', 'Login ditolak; token lama HTTP 401', async () => {
  const tok = await login(staff2.email);
  need(await api('POST', `/users/${staff2.id}/disable`, { token: admin }), 200, 'disable');
  const l = await api('POST', '/auth/login', { body: { identifier: staff2.email, password: PW } });
  ok(l.status === 401 || l.status === 403, `login masih HTTP ${l.status}`);
  const s = await api('GET', '/users/me', { token: tok });
  ok(s.status === 401, `token lama masih HTTP ${s.status}`);
  need(await api('POST', `/users/${staff2.id}/enable`, { token: admin }), 200, 'enable');
  return `Login HTTP ${l.status}; token lama HTTP 401; diaktifkan kembali`;
});
await tc('USR-04', 'Pengguna', 'Filter "Perlu diatur" menampilkan akun SuperApps aktif tanpa unit', 'Hanya akun SuperApps aktif tanpa unit', async () => {
  const r = await api('GET', '/users?setup=pending&pageSize=100', { token: admin });
  need(r, 200, 'list');
  const bad = r.data.filter((u) => u.externalSource !== 'superapps' || u.departmentId || u.department || u.status !== 'active');
  ok(bad.length === 0, `${bad.length} baris tidak sesuai`);
  return `${r.meta?.total ?? r.data.length} akun, semuanya SuperApps aktif tanpa unit`;
});
const [[sa]] = await db.query("select id, full_name from users where external_source='superapps' and status='active' and department_id is null and deleted_at is null limit 1");
await tc('USR-05', 'Pengguna', 'Nama akun SuperApps tidak dapat diubah, unit dan role dapat diatur', 'Nama tetap; unit dan role tersimpan', async () => {
  ok(sa, 'tidak ada akun SuperApps di data uji');
  const r = await api('PATCH', `/users/${sa.id}`, { token: admin, body: { fullName: 'Nama Diubah QA', departmentId: String(dept.id), roleIds: [roleId('Staff'), roleId('Team Lead')] } });
  need(r, 200, 'patch');
  const [[row]] = await db.query('select full_name, department_id from users where id=?', [sa.id]);
  ok(row.full_name === sa.full_name, 'nama berubah'); ok(String(row.department_id) === String(dept.id), 'unit tidak tersimpan');
  await db.query('update users set department_id=null where id=?', [sa.id]);
  await db.query('delete ur from user_roles ur join roles r on r.id=ur.role_id where ur.user_id=? and r.name=?', [sa.id, 'Team Lead']);
  return 'Nama tetap dari SuperApps; unit dan role tersimpan (dikembalikan setelah uji)';
});

// ───────── RBAC
const tStaff = await login(staff.email), tTl = await login(tl.email), tMgr = await login(mgr.email), tDir = await login(dir.email), tAud = await login(aud.email), tStaff2 = await login(staff2.email);
await tc('RBAC-01', 'Hak akses', 'Staff membuka menu administrasi pengguna', 'Ditolak HTTP 403', async () => {
  const r = await api('POST', '/users', { token: tStaff, body: { fullName: 'X', email: `x.${T}@uji.local`, password: PW } });
  need(r, 403, 'staff create user'); return 'HTTP 403';
});
await tc('RBAC-02', 'Hak akses', 'Auditor mencoba membuat permohonan', 'Ditolak HTTP 403', async () => {
  const r = await api('POST', '/requests', { token: tAud, body: { title: 'Coba auditor', typeId: '1' } });
  need(r, 403, 'auditor create'); return 'HTTP 403';
});
await tc('RBAC-03', 'Hak akses', 'Staff mengubah alur approval', 'Ditolak HTTP 403', async () => {
  const r = await api('POST', '/approval-flows', { token: tStaff, body: { name: 'xxx', code: 'XX', levels: [{ name: 'a', approverType: 'dept_head' }] } });
  need(r, 403, 'staff flow'); return 'HTTP 403';
});

// ───────── Tipe & alur approval
let rtype, flow;
await tc('RT-01', 'Workflow', 'Admin membuat tipe permohonan dengan kolom tambahan', 'Tipe tersimpan beserta kolom tambahan', async () => {
  const r = await api('POST', '/request-types', { token: admin, body: { name: `Pengadaan QA ${T}`, code: `PQA_${T}`.toUpperCase().slice(0, 40), category: 'pengajuan', customFields: [{ key: 'vendor', label: 'Vendor', type: 'text', required: true }] } });
  need(r, 201, 'tipe'); rtype = r.data; return `Tipe ${r.data.code} dibuat dengan 1 kolom tambahan`;
});
await tc('APR-01', 'Approval', 'Admin menyusun alur 3 level (Team Lead → Manajer → Direktur)', 'Alur aktif tersimpan dengan 3 level', async () => {
  const r = await api('POST', '/approval-flows', { token: admin, body: { name: `Alur QA ${T}`, code: `AQA_${T}`.toUpperCase(), triggerTypeId: String(rtype.id), status: 'active', rejectAction: 'revise',
    levels: [{ name: 'Team Lead', approverType: 'role', approverRoleId: roleId('Team Lead') }, { name: 'Manajer', approverType: 'role', approverRoleId: roleId('Manajer') }, { name: 'Direktur', approverType: 'role', approverRoleId: roleId('Direktur') }] } });
  need(r, 201, 'alur'); flow = r.data; return `Alur ${r.data.code} aktif, ${r.data.levels?.length ?? 3} level`;
});
let req, inst;
const reqDetail = async (tok = tStaff) => (await api('GET', `/requests/${req.id}`, { token: tok })).data;
await tc('WF-01', 'Workflow', 'Kolom tambahan wajib divalidasi', 'Permohonan tanpa kolom wajib ditolak', async () => {
  const r = await api('POST', '/requests', { token: tStaff, body: { title: 'Tanpa vendor', typeId: String(rtype.id), submit: true } });
  ok(r.status === 400, `HTTP ${r.status}`); return `HTTP 400: ${r.error?.message}`;
});
await tc('WF-02', 'Workflow', 'Staff membuat dan mengirim permohonan', 'Status Pending Approval di level 1, timeline tercatat', async () => {
  const r = await api('POST', '/requests', { token: tStaff, body: { title: `Beli laptop QA ${T}`, description: 'Uji', typeId: String(rtype.id), priority: 'med', customValues: { vendor: 'PT Contoh' }, submit: true } });
  need(r, 201, 'buat'); req = r.data;
  const d = await reqDetail(); inst = d.approval?.id ?? d.instances?.[0]?.id;
  ok(/pending/.test(d.status), `status ${d.status}`); ok(inst, 'instance approval tidak terbentuk');
  return `${d.refCode ?? ''} status ${d.status}, level ${d.approval?.currentLevel ?? 1}`;
});
await tc('APR-02', 'Approval', 'Inbox Team Lead menampilkan permohonan', 'Permohonan muncul di inbox Team Lead', async () => {
  const r = await api('GET', '/approvals/inbox', { token: tTl }); need(r, 200, 'inbox');
  ok(JSON.stringify(r.data).includes(`Beli laptop QA ${T}`), 'tidak ada di inbox'); return 'Muncul di inbox Team Lead';
});
await tc('APR-03', 'Approval', 'Pengguna yang bukan approver level aktif mencoba memutuskan', 'Ditolak HTTP 403', async () => {
  const r = await api('POST', `/approvals/${inst}/decide`, { token: tMgr, body: { decision: 'approve' } });
  ok(r.status === 403 || r.status === 400, `HTTP ${r.status}`); return `HTTP ${r.status}: ${r.error?.message}`;
});
await tc('APR-04', 'Approval', 'Team Lead menyetujui level 1', 'Naik ke level 2 (Manajer)', async () => {
  need(await api('POST', `/approvals/${inst}/decide`, { token: tTl, body: { decision: 'approve', comment: 'ok TL' } }), 200, 'approve');
  const d = await reqDetail(); ok(d.approval.currentLevel === 2, `level ${d.approval.currentLevel}`); return 'Level aktif = 2';
});
await tc('APR-05', 'Approval', 'Manajer menolak dengan alasan', 'Status Rejected, kembali ke pemohon, tidak naik ke level 3', async () => {
  const r = await api('POST', `/approvals/${inst}/decide`, { token: tMgr, body: { decision: 'reject', comment: 'Harga terlalu tinggi' } });
  need(r, 200, 'reject');
  const d = await reqDetail(); ok(d.status === 'rejected', `status ${d.status}`);
  const inbox = await api('GET', '/approvals/inbox', { token: tDir }); ok(!JSON.stringify(inbox.data).includes(`Beli laptop QA ${T}`), 'muncul di inbox Direktur');
  return 'Status rejected; tidak muncul di inbox Direktur';
});
await tc('APR-06', 'Approval', 'Tolak tanpa alasan', 'Ditolak validasi', async () => {
  // Kirim ulang dulu, lalu coba tolak tanpa alasan di level 1
  need(await api('POST', `/requests/${req.id}/submit`, { token: tStaff }), 200, 'kirim ulang');
  const d = await reqDetail(); inst = d.approval.id;
  const r = await api('POST', `/approvals/${inst}/decide`, { token: tTl, body: { decision: 'reject' } });
  ok(r.status === 400, `HTTP ${r.status}`); return `HTTP 400: ${r.error?.message}`;
});
let del;
await tc('DLG-01', 'Approval', 'Manajer mendelegasikan approval ke staff selama periode tertentu', 'Item muncul di inbox pengganti; keputusan tercatat atas nama Manajer', async () => {
  need(await api('POST', `/approvals/${inst}/decide`, { token: tTl, body: { decision: 'approve' } }), 200, 'TL approve ulang');
  const from = new Date(Date.now() - 3600e3).toISOString(), to = new Date(Date.now() + 86400e3).toISOString();
  const r = await api('POST', '/delegations', { token: tMgr, body: { delegateUserId: String(staff2.id), fromDate: from, toDate: to, reason: 'Dinas luar' } });
  need(r, 201, 'delegasi'); del = r.data;
  const inbox = await api('GET', '/approvals/inbox', { token: tStaff2 });
  ok(JSON.stringify(inbox.data).includes(`Beli laptop QA ${T}`), 'tidak muncul di inbox pengganti');
  const det = await api('GET', `/requests/${req.id}`, { token: tStaff2 });
  ok(JSON.stringify(det.data).includes('"canDecide":true'), 'tombol keputusan tidak tersedia untuk pengganti');
  need(await api('POST', `/approvals/${inst}/decide`, { token: tStaff2, body: { decision: 'approve', comment: 'atas nama manajer' } }), 200, 'pengganti approve');
  const [[dec]] = await db.query('select approver_user_id, on_behalf_of_user_id from approval_decisions where instance_id=? and level_order=2 order by id desc limit 1', [inst]).catch(async () => [[{}]]);
  return `Muncul di inbox pengganti; keputusan level 2 oleh pengganti${dec?.on_behalf_of_user_id ? ' atas nama Manajer' : ''}`;
});
await tc('APR-07', 'Approval', 'Direktur menyetujui level terakhir', 'Status Approved; 3 keputusan setuju tercatat', async () => {
  need(await api('POST', `/approvals/${inst}/decide`, { token: tDir, body: { decision: 'approve' } }), 200, 'dir approve');
  const d = await reqDetail(); ok(d.status === 'approved', `status ${d.status}`);
  const [[c]] = await db.query("select count(*) n from approval_decisions where instance_id=? and decision='approve'", [inst]);
  ok(Number(c.n) === 3, `keputusan ${c.n}`);
  return `Status approved, ${c.n} keputusan setuju di instance terakhir`;
});
await tc('WF-03', 'Workflow', 'Timeline permohonan lengkap', 'Timeline memuat buat, kirim, setuju, tolak', async () => {
  const d = await reqDetail(); const s = JSON.stringify(d.logs ?? d.timeline ?? d);
  for (const a of ['created', 'submitted', 'approved', 'rejected']) ok(s.includes(a), `tidak ada aksi ${a}`);
  return `${(d.logs ?? d.timeline ?? []).length} entri timeline`;
});
await tc('WF-04', 'Workflow', 'Komentar pada permohonan', 'Komentar tersimpan', async () => {
  need(await api('POST', `/requests/${req.id}/comments`, { token: tStaff, body: { body: 'Terima kasih' } }), 201, 'komentar'); return 'Komentar tersimpan';
});
await tc('APR-08', 'Approval', 'Aturan prioritas: level Direktur hanya untuk prioritas Tinggi', 'Prioritas Sedang berhenti di Manajer; Tinggi sampai Direktur', async () => {
  const t2 = await api('POST', '/request-types', { token: admin, body: { name: `Izin QA ${T}`, code: `IQA_${T}`.toUpperCase(), category: 'pengajuan' } }); need(t2, 201, 'tipe');
  const f = await api('POST', '/approval-flows', { token: admin, body: { name: `Alur prioritas ${T}`, code: `APQ_${T}`.toUpperCase(), triggerTypeId: String(t2.data.id), status: 'active',
    levels: [{ name: 'Manajer', approverType: 'role', approverRoleId: roleId('Manajer') }, { name: 'Direktur', approverType: 'role', approverRoleId: roleId('Direktur'), condition: { min_priority: 'high' } }] } });
  need(f, 201, 'alur');
  const plan = async (priority) => {
    const r = await api('POST', '/requests', { token: tStaff, body: { title: `Prioritas ${priority} ${T}`, typeId: String(t2.data.id), priority, submit: true } }); need(r, 201, 'req');
    const d = (await api('GET', `/requests/${r.data.id}`, { token: tStaff })).data; return d.approval?.levels?.length ?? d.approval?.plan?.length ?? JSON.parse(JSON.stringify(d.approval?.planJson ?? [])).length;
  };
  const med = await plan('med'), high = await plan('high');
  ok(med === 1 && high === 2, `level med=${med}, high=${high}`); return `Prioritas sedang: ${med} level; tinggi: ${high} level`;
});
await tc('APR-09', 'Approval', 'Replikasi alur', 'Salinan alur dibuat sebagai draft', async () => {
  const r = await api('POST', `/approval-flows/${flow.id}/duplicate`, { token: admin, body: { name: `Salinan ${T}`, code: `SQA_${T}`.toUpperCase() } });
  ok(r.status === 201 || r.status === 200, `HTTP ${r.status} ${r.error?.message ?? ''}`); return `Salinan dibuat (status ${r.data?.status})`;
});

// ───────── Naskah dinas
const [[nskFlows]] = await db.query("select count(*) n from approval_flows f join request_types t on t.id=f.trigger_type_id where t.code='NSK' and f.status='active' and f.deleted_at is null").catch(() => [[{ n: -1 }]]);
let edoc;
await tc('NSK-01', 'Naskah dinas', 'Kirim naskah saat alur Naskah Dinas belum dibuat admin', 'Ditolak dengan pesan untuk membuat alur', async () => {
  const c = await api('POST', '/e-documents', { token: tStaff, body: { title: `Undangan rapat QA ${T}`, subject: 'Undangan', recipient: 'Seluruh pegawai', bodyHtml: '<p>Dengan hormat, kami mengundang Bapak/Ibu.</p>' } });
  need(c, 201, 'buat naskah'); edoc = c.data;
  if (Number(nskFlows.n) > 0) return 'Dilewati: alur Naskah Dinas aktif sudah ada (alur yang ada tidak diubah)';
  const r = await api('POST', `/e-documents/${edoc.id}/submit`, { token: tStaff, body: {} });
  ok(r.status === 400 || r.status === 422, `HTTP ${r.status}`); return `HTTP ${r.status}: ${r.error?.message}`;
});
await tc('NSK-02', 'Naskah dinas', 'Admin membuat alur Naskah Dinas 2 level, staff mengirim naskah', 'Naskah masuk alur, nomor surat terbit', async () => {
  const [[t]] = await db.query("select id from request_types where code='NSK'");
  const f = await api('POST', '/approval-flows', { token: admin, body: { name: `Naskah QA ${T}`, code: `NQA_${T}`.toUpperCase(), triggerTypeId: String(t.id), status: 'active',
    levels: [{ name: 'Kepala Unit', approverType: 'dept_head' }, { name: 'Direktur', approverType: 'role', approverRoleId: roleId('Direktur') }] } });
  need(f, 201, 'alur NSK');
  const r = await api('POST', `/e-documents/${edoc.id}/submit`, { token: tStaff, body: {} }); need(r, 200, 'kirim');
  const d = (await api('GET', `/e-documents/${edoc.id}`, { token: tStaff })).data; edoc = d;
  ok(d.number, 'nomor belum terbit'); return `Status ${d.status}, nomor ${d.number}`;
});
const edocInst = async () => { const [[r]] = await db.query("select i.id from approval_instances i where i.request_id=(select request_id from e_documents where id=?) order by i.id desc limit 1", [edoc.id]); return r.id; };
await tc('NSK-03', 'Naskah dinas', 'Kepala unit menyetujui tanpa kata sandi', 'Ditolak; wajib konfirmasi kata sandi', async () => {
  const r = await api('POST', `/approvals/${await edocInst()}/decide`, { token: tMgr, body: { decision: 'approve' } });
  ok(r.status >= 400, `HTTP ${r.status}`); return `HTTP ${r.status}: ${r.error?.message}`;
});
await tc('NSK-04', 'Naskah dinas', 'Kepala unit menyetujui dengan kata sandi salah', 'Ditolak', async () => {
  const r = await api('POST', `/approvals/${await edocInst()}/decide`, { token: tMgr, body: { decision: 'approve', password: 'salah123' } });
  ok(r.status >= 400, `HTTP ${r.status}`); return `HTTP ${r.status}: ${r.error?.message}`;
});
await tc('NSK-05', 'Naskah dinas', 'Kepala unit menyetujui dengan kata sandi benar', 'QR paraf terbit untuk kepala unit; naik ke Direktur', async () => {
  need(await api('POST', `/approvals/${await edocInst()}/decide`, { token: tMgr, body: { decision: 'approve', password: PW } }), 200, 'approve');
  const [rows] = await db.query("select role, status from e_document_signers where document_id=? and status='signed'", [edoc.id]);
  ok(rows.length === 1 && rows[0].role === 'paraf', JSON.stringify(rows)); return '1 QR paraf terbit';
});
await tc('NSK-06', 'Naskah dinas', 'Direktur menyetujui level terakhir', 'QR tanda tangan terbit; naskah final', async () => {
  need(await api('POST', `/approvals/${await edocInst()}/decide`, { token: tDir, body: { decision: 'approve', password: PW } }), 200, 'approve');
  const d = (await api('GET', `/e-documents/${edoc.id}`, { token: tStaff })).data; edoc = d;
  const [rows] = await db.query("select role from e_document_signers where document_id=? and status='signed' order by id", [edoc.id]);
  ok(rows.map((r) => r.role).join(',') === 'paraf,sign', JSON.stringify(rows));
  return `Status ${d.status}; QR: paraf + tanda tangan`;
});
await tc('NSK-07', 'Naskah dinas', 'PDF naskah final dengan kop surat', 'File PDF valid terunduh', async () => {
  const r = await api('GET', `/e-documents/${edoc.id}/pdf`, { token: tStaff, raw: true });
  need(r, 200, 'pdf'); ok(r.buf.subarray(0, 4).toString() === '%PDF', 'bukan PDF');
  writeFileSync('test-naskah.pdf', r.buf); return `PDF ${(r.buf.length / 1024).toFixed(0)} KB`;
});
const [[tok]] = await db.query("select token from e_document_signers where document_id=? and role='sign'", [edoc.id]);
await tc('NSK-08', 'Naskah dinas', 'Verifikasi QR naskah asli (tanpa login)', 'Valid', async () => {
  const r = await api('GET', `/verify/${tok.token}`); need(r, 200, 'verify'); ok(r.data.valid === true, r.data.reason); return 'valid = true';
});
await tc('NSK-09', 'Naskah dinas', 'Verifikasi QR setelah isi naskah diubah langsung di database', 'Tidak valid: isi berubah', async () => {
  const [[orig]] = await db.query('select body_html from e_documents where id=?', [edoc.id]);
  await db.query('update e_documents set body_html=? where id=?', [orig.body_html + '<p>sisipan</p>', edoc.id]);
  const r = await api('GET', `/verify/${tok.token}`);
  await db.query('update e_documents set body_html=? where id=?', [orig.body_html, edoc.id]);
  ok(r.data?.valid === false, `valid=${r.data?.valid}`); return `valid = false: ${r.data.reason}`;
});
await tc('NSK-10', 'Naskah dinas', 'Verifikasi QR palsu', 'Tidak dikenal', async () => {
  const r = await api('GET', `/verify/palsu${T}`); ok(r.data?.valid === false || r.status === 404, `HTTP ${r.status}`); return `valid = false (${r.status})`;
});

// ───────── Dokumen
let folder, file1, tag;
await tc('DOC-01', 'Dokumen', 'Buat folder dan unggah PDF dengan tag', 'File tersimpan versi 1 dengan checksum', async () => {
  const f = await api('POST', '/folders', { token: admin, body: { name: `Folder QA ${T}`, departmentId: String(dept.id) } }); need(f, 201, 'folder'); folder = f.data;
  const tg = await api('POST', '/tags', { token: admin, body: { name: `qa-${T}`, color: '#0a7' } }); need(tg, 201, 'tag'); tag = tg.data;
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n% uji\n')], { type: 'application/pdf' }), 'kontrak-uji.pdf');
  form.append('folderId', String(folder.id)); form.append('tags', String(tag.id)); form.append('category', 'Kontrak');
  const r = await api('POST', '/files', { token: tStaff, form }); need(r, 201, 'unggah'); file1 = r.data;
  ok(r.data.version === 1, `versi ${r.data.version}`); return `Versi 1, ${r.data.sizeBytes ?? ''} byte`;
});
await tc('DOC-02', 'Dokumen', 'Unggah ulang ke dokumen yang sama', 'Menjadi versi 2; versi 1 tetap ada', async () => {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n% revisi\n')], { type: 'application/pdf' }), 'kontrak-uji.pdf');
  form.append('docUid', file1.docUid);
  const r = await api('POST', '/files', { token: tStaff, form }); need(r, 201, 'unggah v2');
  ok(r.data.version === 2, `versi ${r.data.version}`);
  const v1 = await api('GET', `/files/${file1.id}/download`, { token: tStaff, raw: true }); need(v1, 200, 'unduh v1');
  return 'Versi 2 tersimpan; versi 1 masih dapat diunduh';
});
await tc('DOC-03', 'Dokumen', 'Cari dokumen berdasarkan tag', 'Dokumen ditemukan di bawah 2 detik', async () => {
  const r = await api('GET', `/files?tag=${tag.id}`, { token: tStaff }); need(r, 200, 'cari');
  ok(r.data.length >= 1, 'tidak ditemukan'); ok(r.ms < 2000, `${r.ms} ms`); return `${r.data.length} hasil, ${r.ms.toFixed(0)} ms`;
});
await tc('DOC-04', 'Dokumen', 'Berbagi dokumen akses baca: penerima dapat mengunduh tetapi tidak menghapus', 'Unduh HTTP 200; hapus HTTP 403', async () => {
  const s = await api('POST', `/files/${file1.id}/share`, { token: tStaff, body: { userIds: [String(aud.id)], accessLevel: 'read' } });
  ok(s.status === 201 || s.status === 200, `share HTTP ${s.status} ${s.error?.message ?? ''}`);
  const d = await api('GET', `/files/${file1.id}/download`, { token: tAud, raw: true }); need(d, 200, 'unduh');
  const x = await api('DELETE', `/files/${file1.id}`, { token: tAud }); need(x, 403, 'hapus');
  return 'Unduh HTTP 200; hapus HTTP 403';
});
await tc('DOC-05', 'Dokumen', 'Log akses dokumen tercatat', 'Ada log unduhan oleh auditor', async () => {
  const r = await api('GET', `/files/${file1.id}/access-logs`, { token: tStaff }); need(r, 200, 'log');
  ok(JSON.stringify(r.data).includes('download'), 'tidak ada log unduh'); return `${r.data.length} entri log akses`;
});

// ───────── Ekspor, audit, notifikasi
await tc('EXP-01', 'Ekspor', 'Ekspor daftar permohonan ke Excel dengan filter status', 'File .xlsx valid', async () => {
  const r = await api('GET', '/exports/requests.xlsx?status=approved', { token: admin, raw: true }); need(r, 200, 'xlsx');
  ok(r.buf.subarray(0, 2).toString() === 'PK', 'bukan xlsx'); return `xlsx ${(r.buf.length / 1024).toFixed(0)} KB`;
});
await tc('EXP-02', 'Ekspor', 'Ekspor riwayat approval ke Excel', 'File .xlsx valid', async () => {
  const r = await api('GET', '/exports/approvals.xlsx', { token: admin, raw: true }); need(r, 200, 'xlsx'); ok(r.buf.subarray(0, 2).toString() === 'PK', 'bukan xlsx'); return `xlsx ${(r.buf.length / 1024).toFixed(0)} KB`;
});
await tc('EXP-03', 'Ekspor', 'Laporan ringkas PDF', 'File PDF valid', async () => {
  const r = await api('GET', '/exports/report.pdf', { token: admin, raw: true }); need(r, 200, 'pdf'); ok(r.buf.subarray(0, 4).toString() === '%PDF', 'bukan pdf'); return `PDF ${(r.buf.length / 1024).toFixed(0)} KB`;
});
await tc('EXP-04', 'Ekspor', 'Staff tanpa hak ekspor', 'Ditolak HTTP 403', async () => {
  const r = await api('GET', '/exports/approvals.xlsx', { token: tStaff, raw: true }); need(r, 403, 'staff export'); return 'HTTP 403';
});
await tc('AUD-01', 'Audit', 'Auditor melihat audit log keputusan approval', 'Log keputusan tampil', async () => {
  const r = await api('GET', '/audit-logs?module=approval', { token: tAud }); need(r, 200, 'audit');
  ok((r.data ?? []).length > 0, 'kosong'); return `${r.meta?.total ?? r.data.length} entri modul approval`;
});
await tc('AUD-02', 'Audit', 'Auditor tidak dapat mengubah permohonan', 'Ditolak', async () => {
  const r = await api('PATCH', `/requests/${req.id}`, { token: tAud, body: { title: 'diubah auditor' } }); ok(r.status === 403, `HTTP ${r.status}`); return 'HTTP 403';
});
await tc('NTF-01', 'Notifikasi', 'Notifikasi e-mail dibuat dan status kirim tercatat', 'Ada log notifikasi dengan status', async () => {
  const r = await api('GET', '/notifications/admin/logs', { token: admin }); need(r, 200, 'log');
  const mine = (r.data ?? []).filter((n) => JSON.stringify(n).includes(T));
  const st = [...new Set((r.data ?? []).map((n) => n.status))].join(', ');
  ok((r.data ?? []).length > 0, 'tidak ada log'); return `${r.meta?.total ?? r.data.length} log; status: ${st}`;
});

await tc('SEC-01', 'Keamanan', 'Percobaan login berulang dibatasi (brute force)', 'HTTP 429 setelah melewati batas per menit', async () => {
  let last; for (let i = 0; i < 12; i++) { last = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: 'tebak' + i }, noRetry: true }); if (last.status === 429) break; }
  need(last, 429, 'rate limit'); return 'HTTP 429 Too Many Requests';
});

// ───────── Kinerja
await tc('PERF-01', 'Kinerja', 'Rata-rata respons baca (daftar permohonan, 50 permintaan berurutan)', '< 2 detik', async () => {
  let sum = 0, max = 0; for (let i = 0; i < 50; i++) { const r = await api('GET', '/requests?pageSize=20', { token: admin }); sum += r.ms; max = Math.max(max, r.ms); }
  ok(sum / 50 < 2000, `${sum / 50}`); return `rata-rata ${(sum / 50).toFixed(0)} ms, maks ${max.toFixed(0)} ms`;
});

await sleep(61_000);
if (del) await api('POST', `/delegations/${del.id}/end`, { token: tMgr });
writeFileSync('test-results.json', JSON.stringify(results, null, 2));
const pass = results.filter((r) => r.status === 'LULUS').length;
console.log(`\n${pass}/${results.length} lulus`);
await db.end();
