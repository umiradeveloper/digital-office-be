import 'dotenv/config';
/**
 * Reset data Digital Office.
 *
 *   npm run reset:data                      # kosongkan semua data → dasar sistem + 1 akun Super Admin
 *   npm run reset:data -- --seed            # kosongkan semua data → isi data uji & akun demo (Password123!)
 *
 * Opsi:
 *   --yes                     lewati konfirmasi (untuk skrip otomatis)
 *   --keep-files              jangan hapus file unggahan di STORAGE_DIR
 *   --admin-email=EMAIL       email Super Admin awal (default: RESET_ADMIN_EMAIL atau admin@digital-office.local)
 *   --admin-password=SANDI    kata sandi Super Admin awal (default: RESET_ADMIN_PASSWORD atau dibuat acak & ditampilkan sekali)
 *   --no-admin                tidak membuat akun Super Admin lokal (mis. admin diambil dari SuperApps)
 *
 * Langkah: (1) konfirmasi, (2) hapus & buat ulang seluruh tabel sesuai prisma/schema.prisma (prisma db push --force-reset),
 * (3) kosongkan STORAGE_DIR, (4) isi dasar sistem atau data uji.
 * Tipe request "Naskah Dinas" dibuat otomatis saat backend start (alurnya diatur admin); user SuperApps tersinkron bila SUPERAPPS_DATABASE_URL diisi.
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { execSync } from 'child_process';
import { randomBytes } from 'crypto';
import { existsSync, readdirSync, rmSync } from 'fs';
import { homedir } from 'os';
import { resolve } from 'path';
import { createInterface } from 'readline';
import { DEFAULT_ROLE_MATRIX, PERMISSIONS, ROLE_NAMES } from '../src/common/permissions';
import { DEFAULT_TEMPLATES } from '../src/notifications/templates';
import { DOC_TEMPLATES } from './baseline';

const args = process.argv.slice(2);
const has = (f: string) => args.includes(f);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

const SEED = has('--seed');
const YES = has('--yes') || has('-y');
const KEEP_FILES = has('--keep-files');
const NO_ADMIN = has('--no-admin');
const ADMIN_EMAIL = (opt('admin-email') ?? process.env.RESET_ADMIN_EMAIL ?? 'admin@digital-office.local').toLowerCase().trim();
const ADMIN_PASSWORD = opt('admin-password') ?? process.env.RESET_ADMIN_PASSWORD;
const ROOT = resolve(__dirname, '..');

function dbInfo() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL belum diatur di .env');
  const u = new URL(raw);
  return { host: `${u.hostname}:${u.port || '3306'}`, name: decodeURIComponent(u.pathname.replace(/^\//, '').split('?')[0]), user: decodeURIComponent(u.username) };
}

async function confirm(dbName: string) {
  if (YES) return;
  if (!process.stdin.isTTY) throw new Error('Butuh konfirmasi interaktif. Tambahkan --yes bila dijalankan dari skrip.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((res) => rl.question(`\nKetik nama database (${dbName}) untuk melanjutkan: `, res));
  rl.close();
  if (answer.trim() !== dbName) throw new Error('Dibatalkan — nama database tidak cocok. Tidak ada yang diubah.');
}

/** Kosongkan folder penyimpanan file, dengan penjagaan agar tidak menghapus folder yang salah. */
function clearStorage() {
  const dir = resolve(ROOT, process.env.STORAGE_DIR ?? './storage');
  const forbidden = ['/', homedir(), ROOT, resolve(ROOT, '..')];
  if (forbidden.includes(dir)) throw new Error(`STORAGE_DIR (${dir}) tidak aman untuk dikosongkan — periksa .env`);
  if (!existsSync(dir)) return { dir, count: 0 };
  const entries = readdirSync(dir);
  for (const e of entries) rmSync(resolve(dir, e), { recursive: true, force: true });
  return { dir, count: entries.length };
}

/** Dasar sistem: permission, role, template e-mail & naskah, akun Super Admin. */
async function baseline(prisma: PrismaClient) {
  for (const [code, p] of Object.entries(PERMISSIONS)) {
    await prisma.permission.create({ data: { code, module: p.module, description: p.description } });
  }
  const permId = new Map((await prisma.permission.findMany()).map((p) => [p.code, p.id]));
  const roleDefs: [string, string, readonly string[]][] = [
    [ROLE_NAMES.SUPER_ADMIN, 'Admin sistem / IT', DEFAULT_ROLE_MATRIX[ROLE_NAMES.SUPER_ADMIN]],
    [ROLE_NAMES.DEPT_ADMIN, 'Pengelola alur & dokumen di level unit', DEFAULT_ROLE_MATRIX[ROLE_NAMES.DEPT_ADMIN]],
    [ROLE_NAMES.APPROVER, 'Pegawai yang memiliki hak approval', DEFAULT_ROLE_MATRIX[ROLE_NAMES.APPROVER]],
    [ROLE_NAMES.STAFF, 'Pemohon & pelaksana', DEFAULT_ROLE_MATRIX[ROLE_NAMES.STAFF]],
    [ROLE_NAMES.AUDITOR, 'Lihat-saja untuk kepatuhan', DEFAULT_ROLE_MATRIX[ROLE_NAMES.AUDITOR]],
    ['Team Lead', 'Approver level 1 di unit', DEFAULT_ROLE_MATRIX[ROLE_NAMES.APPROVER]],
    ['Manajer', 'Approver level 2 / kepala unit', DEFAULT_ROLE_MATRIX[ROLE_NAMES.APPROVER]],
    ['Direktur', 'Approver level 3 / direksi', DEFAULT_ROLE_MATRIX[ROLE_NAMES.APPROVER]],
  ];
  const roleId: Record<string, bigint> = {};
  for (const [name, description, codes] of roleDefs) {
    const r = await prisma.role.create({ data: { name, description, isSystem: true } });
    roleId[name] = r.id;
    await prisma.rolePermission.createMany({ data: codes.map((c) => ({ roleId: r.id, permissionId: permId.get(c)! })) });
  }
  for (const [eventType, t] of Object.entries(DEFAULT_TEMPLATES)) {
    await prisma.notificationTemplate.create({ data: { eventType, name: t.name, subject: t.subject, body: t.body, minPriority: t.minPriority ?? 'low' } });
  }
  for (const t of DOC_TEMPLATES) {
    await prisma.docTemplate.create({ data: { ...t, numberFormat: '{seq}/{code}/{dept}/{month_roman}/{year}' } });
  }

  if (NO_ADMIN) return null;
  const password = ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
  if (password.length < 8) throw new Error('Kata sandi Super Admin minimal 8 karakter');
  const its = await prisma.department.create({ data: { name: 'Teknologi Informasi', code: 'ITS', kind: 'department' } });
  const admin = await prisma.user.create({
    data: {
      fullName: 'Administrator', email: ADMIN_EMAIL, passwordHash: await bcrypt.hash(password, 10),
      position: 'Administrator Sistem', departmentId: its.id, isSuperAdmin: true, status: 'active',
    },
  });
  await prisma.userRole.create({ data: { userId: admin.id, roleId: roleId[ROLE_NAMES.SUPER_ADMIN] } });
  return { email: ADMIN_EMAIL, password, generated: !ADMIN_PASSWORD };
}

async function main() {
  const db = dbInfo();
  console.log('\n⚠  RESET DATA DIGITAL OFFICE');
  console.log(`   Database : ${db.name}  (${db.user}@${db.host})`);
  console.log(`   Tindakan : SEMUA tabel dihapus & dibuat ulang${KEEP_FILES ? '' : ', file unggahan dihapus'}`);
  console.log(`   Lalu     : ${SEED ? 'isi data uji & akun demo (Password123!)' : `dasar sistem${NO_ADMIN ? '' : ` + Super Admin ${ADMIN_EMAIL}`}`}`);
  if (process.env.NODE_ENV === 'production') console.log('   (NODE_ENV=production — pastikan ini memang server yang ingin direset)');
  await confirm(db.name);

  console.log('\n› Membuat ulang tabel (prisma db push --force-reset)…');
  execSync('npx prisma db push --force-reset --skip-generate', { cwd: ROOT, stdio: 'inherit' });

  if (!KEEP_FILES) {
    const s = clearStorage();
    console.log(`› File unggahan dikosongkan: ${s.dir} (${s.count} item)`);
  }

  if (SEED) {
    console.log('› Mengisi data uji…');
    execSync('npx ts-node --transpile-only prisma/seed.ts', { cwd: ROOT, stdio: 'inherit' });
    console.log('\n✓ Reset selesai dengan data uji. Masuk dengan akun demo, mis. admin@digital-office.local / Password123!');
    return;
  }

  const prisma = new PrismaClient();
  try {
    console.log('› Mengisi dasar sistem (role, permission, template)…');
    const admin = await baseline(prisma);
    console.log('\n✓ Reset selesai. Database kosong dan siap dipakai.');
    if (admin) {
      console.log(`  Super Admin : ${admin.email}`);
      console.log(`  Kata sandi  : ${admin.password}${admin.generated ? '   ← dibuat acak, catat sekarang (tidak ditampilkan lagi)' : ''}`);
    }
    console.log('  Restart backend agar user SuperApps tersinkron (bila SUPERAPPS_DATABASE_URL diisi), lalu atur unit, role approver & alur approval di menu Administrasi.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(`\n✗ ${(e as Error).message}`);
  process.exit(1);
});
