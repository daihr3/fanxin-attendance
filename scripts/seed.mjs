/**
 * scripts/seed.mjs —— 生成 D1 初始化 SQL（含演示账号与近两个月考勤）
 *
 * 密码使用与 Workers 端一致的 PBKDF2-SHA256（100000 次）格式：
 *   pbkdf2$100000$<salt hex>$<hash hex>
 *
 * 用法：
 *   node scripts/seed.mjs > seed.sql
 *   wrangler d1 execute fanxin-attendance-db --remote --file=seed.sql
 *
 * 注意：脚本会先清空 records / changes / sessions，仅用于初始化或重置演示环境。
 */
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';

const ITER = 100000;

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
  return `pbkdf2$${ITER}$${hex(salt)}$${hex(bits)}`;
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

const now = new Date();
const today = dateStr(now);

const settings = {
  workStart: '09:00',
  workEnd: '18:00',
  breakMinutes: 60,
  lateGrace: 5,
  earlyGrace: 0,
  standardHours: 8,
  monthlyDays: 21.75,
  fullAttendanceBonus: 200,
  overtimeWeekday: 1.5,
  overtimeWeekend: 2,
  overtimeHoliday: 3,
  lateDeductPerMin: 1,
  earlyDeductPerMin: 1,
  absentDeductDays: 1,
  allowMakeupMonths: 2,
  departments: ['技术部', '市场部', '运营部', '人事行政部', '财务部'],
  holidays: [
    { date: '2026-01-01', name: '元旦', type: 'holiday' },
    { date: '2026-05-01', name: '劳动节', type: 'holiday' },
    { date: '2026-10-01', name: '国庆节', type: 'holiday' },
  ],
};

const employees = [
  {
    id: 'u_admin',
    username: 'admin',
    password: 'admin123',
    name: '陈立',
    role: 'admin',
    phone: '13800000000',
    email: 'admin@fanxin.cn',
    department: '人事行政部',
    position: '人事经理',
    salaryType: 'monthly',
    baseSalary: 12000,
    hourlyRate: 0,
  },
  {
    id: 'u_001',
    username: 'zhangwei',
    password: '123456',
    name: '张伟',
    role: 'employee',
    phone: '13900000001',
    email: 'zhangwei@fanxin.cn',
    department: '技术部',
    position: '前端工程师',
    salaryType: 'monthly',
    baseSalary: 9000,
    hourlyRate: 60,
  },
  {
    id: 'u_002',
    username: 'lina',
    password: '123456',
    name: '李娜',
    role: 'employee',
    phone: '13900000002',
    email: 'lina@fanxin.cn',
    department: '市场部',
    position: '市场专员',
    salaryType: 'monthly',
    baseSalary: 7500,
    hourlyRate: 45,
  },
  {
    id: 'u_003',
    username: 'wangqiang',
    password: '123456',
    name: '王强',
    role: 'employee',
    phone: '13900000003',
    email: 'wangqiang@fanxin.cn',
    department: '运营部',
    position: '运营主管',
    salaryType: 'hourly',
    baseSalary: 0,
    hourlyRate: 55,
  },
  {
    id: 'u_004',
    username: 'liuyang',
    password: '123456',
    name: '刘洋',
    role: 'employee',
    phone: '13900000004',
    email: 'liuyang@fanxin.cn',
    department: '技术部',
    position: '后端工程师',
    salaryType: 'monthly',
    baseSalary: 11000,
    hourlyRate: 70,
  },
];

/* 确定性伪随机，保证每次生成的演示数据一致 */
let seedVal = 20261205;
function rnd() {
  seedVal = (seedVal * 1103515245 + 12345) & 0x7fffffff;
  return seedVal / 0x7fffffff;
}

function dayKind(ds) {
  const h = settings.holidays.find((x) => x.date === ds);
  if (h) return h.type === 'workday' ? 'work' : 'holiday';
  const wd = new Date(ds + 'T00:00:00').getDay();
  return wd === 0 || wd === 6 ? 'weekend' : 'work';
}

const lines = [];
lines.push('-- 梵欣考勤 · 初始化数据（由 scripts/seed.mjs 生成）');
lines.push('DELETE FROM sessions;');
lines.push('DELETE FROM changes;');
lines.push('DELETE FROM records;');
lines.push('DELETE FROM audit;');
lines.push('');

/* 用 Map 去重：同一 (entity,id) 只保留最后写入的一份 */
const pending = new Map();
function record(entity, id, data) {
  pending.set(entity + '|' + id, { entity, id, data });
}

function flushRecords() {
  for (const { entity, id, data } of pending.values()) {
    const json = JSON.stringify(data);
    const at = new Date().toISOString();
    lines.push(
      `INSERT OR REPLACE INTO records (entity,id,rev,data,deleted,updated_at,updated_by) VALUES (${q(
        entity
      )},${q(id)},1,${q(json)},0,${q(at)},'seed');`
    );
    lines.push(
      `INSERT INTO changes (entity,id,rev,op,data,at,by_user) VALUES (${q(entity)},${q(id)},1,'upsert',${q(
        json
      )},${q(at)},'seed');`
    );
  }
}

for (const e of employees) {
  const pw = await hashPassword(e.password);
  record('users', e.id, {
    username: e.username,
    passwordHash: pw,
    name: e.name,
    role: e.role,
    phone: e.phone,
    email: e.email,
    department: e.department,
    position: e.position,
    salaryType: e.salaryType,
    baseSalary: e.baseSalary,
    hourlyRate: e.hourlyRate,
    hireDate: '2025-06-01',
    status: 'active',
    createdAt: new Date().toISOString(),
  });
}

record('settings', 'default', settings);

/* 近两个月考勤：仅工作日，约 6% 缺勤、18% 迟到、10% 早退 */
const staff = employees.filter((e) => e.role === 'employee');
for (let off = 1; off >= 0; off--) {
  const base = new Date(now.getFullYear(), now.getMonth() - off, 1);
  const prefix = monthStr(base);
  const dim = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  for (const u of staff) {
    for (let d = 1; d <= dim; d++) {
      const ds = `${prefix}-${pad(d)}`;
      if (ds >= today) continue;
      if (dayKind(ds) !== 'work') continue;
      if (rnd() < 0.06) continue;

      let inMin = toMin(settings.workStart);
      let outMin = toMin(settings.workEnd);
      if (rnd() < 0.18) inMin += 3 + Math.floor(rnd() * 30);
      else inMin -= Math.floor(rnd() * 10);
      if (rnd() < 0.1) outMin -= 5 + Math.floor(rnd() * 25);
      else outMin += Math.floor(rnd() * 50);

      const checkIn = toTime(inMin);
      const checkOut = toTime(outMin);
      const lateMin = Math.max(0, inMin - (toMin(settings.workStart) + settings.lateGrace));
      const earlyMin = Math.max(0, toMin(settings.workEnd) - outMin);
      const raw = outMin - inMin;
      const workMin = raw > 360 ? raw - settings.breakMinutes : raw;
      let status = 'normal';
      if (lateMin > 0 && earlyMin > 0) status = 'late_early';
      else if (lateMin > 0) status = 'late';
      else if (earlyMin > 0) status = 'early';

      record('attendance', `att_${u.id}_${ds}`, {
        userId: u.id,
        date: ds,
        checkIn,
        checkOut,
        lateMin,
        earlyMin,
        workMin,
        status,
        source: 'self',
        note: '',
        makeup: null,
        createdAt: new Date().toISOString(),
      });
    }
  }
}

/* 一条待审核补卡，方便演示审核流 */
const firstWorkday = (() => {
  const p = new Date(now.getFullYear(), now.getMonth(), 2);
  while (dayKind(dateStr(p)) !== 'work') p.setDate(p.getDate() + 1);
  return dateStr(p);
})();
record('attendance', `att_u_002_${firstWorkday}`, {
  userId: 'u_002',
  date: firstWorkday,
  checkIn: '09:00',
  checkOut: '18:10',
  lateMin: 0,
  earlyMin: 0,
  workMin: 490,
  status: 'makeup',
  source: 'makeup',
  note: '外出拜访客户，忘记打卡',
  makeup: {
    status: 'pending',
    reason: '外出拜访客户，忘记打卡',
    appliedAt: new Date().toISOString(),
    reviewNote: '',
    reviewedAt: '',
  },
});

flushRecords();
const out = lines.join('\n');
if (process.argv[2]) {
  fs.writeFileSync(process.argv[2], out, 'utf8');
  console.error('已写入 ' + process.argv[2] + '（' + lines.length + ' 条语句）');
} else {
  process.stdout.write(out);
}
