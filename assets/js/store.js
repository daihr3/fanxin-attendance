/**
 * store.js —— 数据层 / 模拟接口
 *
 * 设计说明：
 * 1. 所有数据保存在 localStorage（key: fxatt_db_v1），结构清晰，可直接迁移到数据库。
 * 2. 对外暴露 FX.api.*，全部返回 Promise，并带网络延迟模拟。
 *    未来接入真实后端时，只需把各方法内部替换成 fetch 即可，视图层无需改动。
 * 3. 鉴权使用 HMAC 风格的简易 Token（base64 载荷 + 摘要签名），存于 localStorage。
 *    注意：这是纯前端的演示实现，不能作为生产环境的真实安全方案。
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;

  var DB_KEY = 'fxatt_db_v1';
  var TOKEN_KEY = 'fxatt_token';
  var DB_VERSION = 1;
  var DELAY = 160;

  var db = null;

  /* ================================================================== *
   * 一、存储基础
   * ================================================================== */

  function delay(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms === undefined ? DELAY : ms);
    });
  }

  /* ------------------------------------------------------------------ *
   * 同步模式与「差异入队」
   *   local  ：纯前端演示（无 /api），写盘即生效，行为与单机版一致
   *   remote ：本地优先 + 增量同步；每次 persist 自动比较快照，把变化的记录
   *            放入同步队列，业务代码无需感知同步存在
   * ------------------------------------------------------------------ */
  var MODE = 'local';
  var snap = null;      // 上一次快照：key = "entity|id"
  var suppress = false; // 应用远端数据时抑制入队

  /** 稳定序列化：剔除本地专用字段，避免 rev 变化触发误同步 */
  function stableJson(o) {
    return JSON.stringify(o, function (k, v) {
      return k === '_rev' || k === '_dirty' || k === '_conflict' ? undefined : v;
    });
  }

  function takeSnapshot() {
    var out = {};
    if (!db) return out;
    ['users', 'attendance', 'payrolls'].forEach(function (k) {
      (db[k] || []).forEach(function (o) {
        if (!o || !o.id) return;
        out[k + '|' + o.id] = { rev: o._rev || 0, json: stableJson(o) };
      });
    });
    if (db.settings) out['settings|default'] = { rev: db.settings._rev || 0, json: stableJson(db.settings) };
    return out;
  }

  function queueDiff() {
    if (MODE !== 'remote' || suppress || !FX.sync) return;
    var next = takeSnapshot();
    Object.keys(next).forEach(function (key) {
      var cur = next[key];
      var prev = snap ? snap[key] : null;
      if (prev && prev.json === cur.json) return;
      var parts = key.split('|');
      if (window.FX_DEBUG_SYNC) console.log('[sync] enqueue', parts[0], parts[1], 'baseRev', prev ? prev.rev : 0);
      FX.sync.enqueue(parts[0], parts[1], JSON.parse(cur.json), prev ? prev.rev : 0, false);
    });
    if (snap) {
      Object.keys(snap).forEach(function (key) {
        if (next[key]) return;
        var parts = key.split('|');
        if (window.FX_DEBUG_SYNC) console.log('[sync] enqueue-delete', parts[0], parts[1], 'baseRev', snap[key].rev);
        FX.sync.enqueue(parts[0], parts[1], null, snap[key].rev, true);
      });
    }
  }

  function persist() {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch (e) {
      U.toast('本地存储写入失败，可能空间不足', 'error');
    }
    if (!suppress) queueDiff();
    snap = takeSnapshot();
  }

  function fail(code, msg) {
    var err = new Error(msg);
    err.code = code;
    return err;
  }

  /* ================================================================== *
   * 二、默认配置
   * ================================================================== */

  function defaultSettings() {
    return {
      // 考勤时间
      workStart: '09:00',
      workEnd: '18:00',
      breakMinutes: 60, // 午休扣除（工时 > 6 小时时扣除）
      lateGrace: 5, // 迟到宽限（分钟）
      earlyGrace: 0, // 早退宽限（分钟）
      standardHours: 8, // 每日标准工时
      monthlyDays: 21.75, // 月计薪天数（用于日工资折算）

      // 薪资规则
      fullAttendanceBonus: 200, // 全勤奖
      overtimeWeekday: 1.5, // 工作日加班倍率
      overtimeWeekend: 2, // 周末加班倍率
      overtimeHoliday: 3, // 法定节假日加班倍率
      lateDeductPerMin: 1, // 迟到扣款（元/分钟）
      earlyDeductPerMin: 1, // 早退扣款（元/分钟）
      absentDeductDays: 1, // 缺勤扣款倍数（按日工资）

      // 业务规则
      allowMakeupMonths: 2, // 允许补卡的历史月数
      departments: ['技术部', '市场部', '运营部', '人事行政部', '财务部'],

      // 法定节假日（示例数据，可在后台自行维护）
      holidays: [
        { date: '2026-01-01', name: '元旦', type: 'holiday' },
        { date: '2026-05-01', name: '劳动节', type: 'holiday' },
        { date: '2026-10-01', name: '国庆节', type: 'holiday' },
        { date: '2026-10-02', name: '国庆节', type: 'holiday' },
        { date: '2026-10-03', name: '国庆节', type: 'holiday' },
      ],
    };
  }

  /* ================================================================== *
   * 三、打卡记录构造
   * ================================================================== */

  /**
   * 根据上下班时间与规则计算一条考勤记录
   * @param {object} p {userId,date,checkIn,checkOut,source,note,settings,id}
   */
  function buildRecord(p) {
    var s = p.settings;
    var lateMin = 0;
    var earlyMin = 0;
    var workMin = 0;
    var status = 'normal';
    // 仅工作日判定迟到/早退；周末与法定节假日出勤不计异常（全部计入加班）
    var isWorkday = U.dayKind(p.date, s) === 'work';

    if (p.checkIn && isWorkday) {
      lateMin = Math.max(0, U.toMinutes(p.checkIn) - (U.toMinutes(s.workStart) + Number(s.lateGrace || 0)));
    }
    if (p.checkIn && p.checkOut) {
      if (isWorkday) {
        earlyMin = Math.max(0, U.toMinutes(s.workEnd) - Number(s.earlyGrace || 0) - U.toMinutes(p.checkOut));
      }
      var raw = U.toMinutes(p.checkOut) - U.toMinutes(p.checkIn);
      if (raw < 0) raw += 24 * 60; // 跨天
      workMin = raw > 360 ? Math.max(0, raw - Number(s.breakMinutes || 0)) : raw;
    }

    if (p.source === 'makeup') {
      status = 'makeup';
    } else if (lateMin > 0 && earlyMin > 0) {
      status = 'late_early';
    } else if (lateMin > 0) {
      status = 'late';
    } else if (earlyMin > 0) {
      status = 'early';
    }

    return {
      id: p.id || U.uid('att'),
      userId: p.userId,
      date: p.date,
      checkIn: p.checkIn || '',
      checkOut: p.checkOut || '',
      lateMin: lateMin,
      earlyMin: earlyMin,
      workMin: workMin,
      status: status,
      source: p.source || 'self',
      note: p.note || '',
      makeup: p.makeup || null,
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  /** 该记录是否计入有效出勤（补卡必须审核通过） */
  function isEffective(rec) {
    if (!rec || !rec.checkIn || !rec.checkOut) return false;
    if (rec.makeup && rec.makeup.status !== 'approved') return false;
    return true;
  }

  /* ================================================================== *
   * 四、演示数据
   * ================================================================== */

  function seedUsers() {
    var now = new Date();
    function hire(monthsAgo) {
      var d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
      return U.dateStr(d);
    }
    return [
      {
        id: 'u_admin',
        username: 'admin',
        password: U.hash('admin123'),
        name: '陈立',
        role: 'admin',
        phone: '13800000000',
        email: 'admin@fanxin.cn',
        department: '人事行政部',
        position: '人事经理',
        salaryType: 'monthly',
        baseSalary: 12000,
        hourlyRate: 0,
        hireDate: hire(36),
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'u_001',
        username: 'zhangwei',
        password: U.hash('123456'),
        name: '张伟',
        role: 'employee',
        phone: '13900000001',
        email: 'zhangwei@fanxin.cn',
        department: '技术部',
        position: '前端工程师',
        salaryType: 'monthly',
        baseSalary: 9000,
        hourlyRate: 60,
        hireDate: hire(18),
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'u_002',
        username: 'lina',
        password: U.hash('123456'),
        name: '李娜',
        role: 'employee',
        phone: '13900000002',
        email: 'lina@fanxin.cn',
        department: '市场部',
        position: '市场专员',
        salaryType: 'monthly',
        baseSalary: 7500,
        hourlyRate: 45,
        hireDate: hire(10),
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'u_003',
        username: 'wangqiang',
        password: U.hash('123456'),
        name: '王强',
        role: 'employee',
        phone: '13900000003',
        email: 'wangqiang@fanxin.cn',
        department: '运营部',
        position: '运营主管',
        salaryType: 'hourly',
        baseSalary: 0,
        hourlyRate: 55,
        hireDate: hire(7),
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'u_004',
        username: 'liuyang',
        password: U.hash('123456'),
        name: '刘洋',
        role: 'employee',
        phone: '13900000004',
        email: 'liuyang@fanxin.cn',
        department: '技术部',
        position: '后端工程师',
        salaryType: 'monthly',
        baseSalary: 11000,
        hourlyRate: 70,
        hireDate: hire(2),
        status: 'active',
        createdAt: new Date().toISOString(),
      },
    ];
  }

  /** 生成最近两个月的考勤演示数据（今天留空，便于体验打卡） */
  function seedAttendance(users, settings) {
    var recs = [];
    var todayStr = U.today();
    var curMonth = U.currentMonth();
    var employees = users.filter(function (u) {
      return u.role === 'employee';
    });

    for (var off = 1; off >= 0; off--) {
      var p = curMonth.split('-').map(Number);
      var base = new Date(p[0], p[1] - 1 - off, 1);
      var monthPrefix = U.monthStr(base);
      var dim = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();

      employees.forEach(function (user, idx) {
        for (var d = 1; d <= dim; d++) {
          var dateStr = monthPrefix + '-' + U.pad(d);
          if (dateStr >= todayStr) continue; // 今天及未来不生成

          var kind = U.dayKind(dateStr, settings);
          if (kind !== 'work') continue;

          var rnd = Math.random();
          // 约 5% 的缺勤（不生成记录）
          if (rnd < 0.05) continue;

          // 迟到概率 18%，早退概率 10%
          var inMin = U.toMinutes(settings.workStart);
          var outMin = U.toMinutes(settings.workEnd);
          if (Math.random() < 0.18) inMin += 3 + Math.floor(Math.random() * 32);
          else inMin -= Math.floor(Math.random() * 12);

          if (Math.random() < 0.1) outMin -= 5 + Math.floor(Math.random() * 30);
          else outMin += Math.floor(Math.random() * 55);

          recs.push(
            buildRecord({
              userId: user.id,
              date: dateStr,
              checkIn: U.toTime(inMin),
              checkOut: U.toTime(outMin),
              source: 'self',
              note: '',
              settings: settings,
            })
          );
        }
      });

      // 制造两条周末加班，便于演示加班费
      if (monthPrefix === curMonth) {
        employees.slice(0, 2).forEach(function (user, i) {
          var target = new Date(base.getFullYear(), base.getMonth(), Math.max(1, new Date().getDate() - 2));
          // 回溯到最近的周六
          while (target.getDay() !== 6) target.setDate(target.getDate() - 1);
          var ds = U.dateStr(target);
          if (ds >= todayStr) return;
          var exists = recs.some(function (r) {
            return r.userId === user.id && r.date === ds;
          });
          if (exists) return;
          recs.push(
            buildRecord({
              userId: user.id,
              date: ds,
              checkIn: '10:00',
              checkOut: i === 0 ? '15:00' : '14:30',
              source: 'self',
              note: '周末项目上线支持',
              settings: settings,
            })
          );
        });
      }
    }

    // 固定生成一条「待审核补卡」，确保演示环境总能看到审核流程
    var workdays = [];
    var cd = U.daysInMonth(curMonth);
    for (var i = 1; i <= cd; i++) {
      var ds2 = curMonth + '-' + U.pad(i);
      if (ds2 >= todayStr) break;
      if (U.dayKind(ds2, settings) === 'work') workdays.push(ds2);
    }
    if (workdays.length >= 3) {
      var mkDate = workdays[2];
      recs = recs.filter(function (r) {
        return !(r.userId === 'u_002' && r.date === mkDate);
      });
      recs.push(
        buildRecord({
          userId: 'u_002',
          date: mkDate,
          checkIn: '09:00',
          checkOut: '18:10',
          source: 'makeup',
          note: '外出拜访客户，忘记打卡',
          settings: settings,
          makeup: {
            status: 'pending',
            reason: '外出拜访客户，忘记打卡',
            appliedAt: new Date().toISOString(),
            reviewNote: '',
            reviewedAt: '',
          },
        })
      );
    }

    // 固定制造一个「缺勤」日（上个月），方便体验补卡申请流程
    var prevMonth = U.shiftMonth(curMonth, -1);
    var prevWd = [];
    for (var j = 1; j <= U.daysInMonth(prevMonth); j++) {
      var ds3 = prevMonth + '-' + U.pad(j);
      if (U.dayKind(ds3, settings) === 'work') prevWd.push(ds3);
    }
    if (prevWd.length > 5) {
      var absentDate = prevWd[4];
      recs = recs.filter(function (r) {
        return !(r.userId === 'u_001' && r.date === absentDate);
      });
    }
    return recs;
  }

  function seed() {
    var settings = defaultSettings();
    var users = seedUsers();
    db = {
      version: DB_VERSION,
      users: users,
      attendance: seedAttendance(users, settings),
      payrolls: [],
      settings: settings,
      meta: { createdAt: new Date().toISOString() },
    };
    persist();
  }

  /* ================================================================== *
   * 五、初始化
   * ================================================================== */

  function init() {
    var raw = null;
    try {
      raw = localStorage.getItem(DB_KEY);
    } catch (e) {
      raw = null;
    }
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version === DB_VERSION && parsed.users && parsed.settings) {
          db = parsed;
          snap = takeSnapshot();
          return;
        }
      } catch (e) {
        /* 数据损坏则重建 */
      }
    }
    // 空缓存：远程模式下等服务端下发；本地模式由 ensureDemo() 播种演示数据
    db = {
      version: DB_VERSION,
      users: [],
      attendance: [],
      payrolls: [],
      settings: defaultSettings(),
      meta: { createdAt: new Date().toISOString() },
    };
    snap = takeSnapshot();
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch (e) {
      /* ignore */
    }
  }

  /** 本地演示模式下播种演示数据（远程模式不调用，避免与服务器数据打架） */
  function ensureDemo() {
    if (db.users.length) return;
    seed();
    snap = takeSnapshot();
  }

  /* ================================================================== *
   * 六、Token 鉴权
   * ================================================================== */

  var SECRET = 'fxatt-local-secret';

  function sign(payload) {
    return U.hash(payload + SECRET).slice(0, 12);
  }

  function createToken(user) {
    var payload = btoa(
      JSON.stringify({ uid: user.id, role: user.role, exp: Date.now() + 7 * 24 * 3600 * 1000 })
    );
    return payload + '.' + sign(payload);
  }

  function parseToken(token) {
    if (!token) return null;
    var parts = String(token).split('.');
    if (parts.length !== 2) return null;
    if (sign(parts[0]) !== parts[1]) return null;
    try {
      var payload = JSON.parse(atob(parts[0]));
      if (!payload.exp || payload.exp < Date.now()) return null;
      return payload;
    } catch (e) {
      return null;
    }
  }

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {
      /* ignore */
    }
  }

  function currentUser() {
    if (MODE === 'remote') {
      if (!FX.sync || !FX.sync.getToken || !FX.sync.getToken()) return null;
      var cached = FX.sync.cachedUser();
      if (!cached) return null;
      var local = db.users.filter(function (u) {
        return u.id === cached.id;
      })[0];
      return local || cached;
    }
    var payload = parseToken(getToken());
    if (!payload) return null;
    var user = db.users.filter(function (u) {
      return u.id === payload.uid;
    })[0];
    if (!user || user.status !== 'active') return null;
    return user;
  }

  function requireUser(role) {
    var user = currentUser();
    if (!user) throw fail('UNAUTHORIZED', '登录状态已失效，请重新登录');
    if (role && user.role !== role) throw fail('FORBIDDEN', '无权访问该功能');
    return user;
  }

  function publicUser(u) {
    var copy = {};
    Object.keys(u).forEach(function (k) {
      if (k !== 'password') copy[k] = u[k];
    });
    return copy;
  }

  /* ================================================================== *
   * 七、API
   * ================================================================== */

  var api = (FX.api = {});

  /* ---------------- 7.1 鉴权 ---------------- */

  /** 登录成功：写入 Token 与本地用户缓存，不把服务端数据再推回去 */
  function applySession(res) {
    FX.sync.setToken(res.token);
    FX.sync.setCachedUser(res.user);
    suppress = true;
    var idx = -1;
    for (var i = 0; i < db.users.length; i++) {
      if (db.users[i].id === res.user.id) idx = i;
    }
    if (idx > -1) Object.assign(db.users[idx], res.user);
    else db.users.push(res.user);
    persist();
    suppress = false;
    return res;
  }

  api.auth = {
    /** 登录 */
    login: function (payload) {
      if (MODE === 'remote') return FX.remote.login(payload).then(applySession);
      return delay().then(function () {
        var u = db.users.filter(function (x) {
          return x.username.toLowerCase() === String(payload.username || '').trim().toLowerCase();
        })[0];
        if (!u) throw fail('NOT_FOUND', '账号不存在，请检查后重试');
        if (u.password !== U.hash(payload.password || '')) throw fail('BAD_PASSWORD', '密码错误，请重新输入');
        if (payload.role && u.role !== payload.role) {
          throw fail(
            'ROLE_MISMATCH',
            payload.role === 'admin' ? '该账号不是管理员账号' : '该账号不是员工账号'
          );
        }
        if (u.status !== 'active') throw fail('DISABLED', '账号已被停用，请联系管理员');
        var token = createToken(u);
        setToken(token);
        return { token: token, user: publicUser(u) };
      });
    },

    /** 员工自助注册 */
    register: function (payload) {
      if (MODE === 'remote') return FX.remote.register(payload).then(applySession);
      return delay().then(function () {
        var username = String(payload.username || '').trim();
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) throw fail('BAD_USERNAME', '账号需为 3-20 位字母、数字或下划线');
        if (String(payload.password || '').length < 6) throw fail('BAD_PASSWORD', '密码至少 6 位');
        if (!String(payload.name || '').trim()) throw fail('BAD_NAME', '请填写真实姓名');
        var dup = db.users.some(function (u) {
          return u.username.toLowerCase() === username.toLowerCase();
        });
        if (dup) throw fail('DUPLICATE', '该账号已被注册');

        var user = {
          id: U.uid('u'),
          username: username,
          password: U.hash(payload.password),
          name: String(payload.name).trim(),
          role: 'employee',
          phone: String(payload.phone || '').trim(),
          email: String(payload.email || '').trim(),
          department: payload.department || db.settings.departments[0],
          position: String(payload.position || '员工').trim(),
          salaryType: 'monthly',
          baseSalary: 6000,
          hourlyRate: 40,
          hireDate: U.today(),
          status: 'active',
          createdAt: new Date().toISOString(),
        };
        db.users.push(user);
        persist();
        var token = createToken(user);
        setToken(token);
        return { token: token, user: publicUser(user) };
      });
    },

    /** 当前登录用户 */
    me: function () {
      if (MODE === 'remote')
        return FX.remote.me().then(function (r) {
          FX.sync.setCachedUser(r.user);
          return r.user;
        });
      return delay(60).then(function () {
        return publicUser(requireUser());
      });
    },

    logout: function () {
      if (MODE === 'remote') {
        return FX.remote
          .logout()
          .catch(function () {})
          .then(function () {
            FX.sync.reset();
            suppress = true;
            db.users = [];
            db.attendance = [];
            db.payrolls = [];
            db.settings = defaultSettings();
            persist();
            suppress = false;
            return true;
          });
      }
      setToken('');
      return delay(60).then(function () {
        return true;
      });
    },

    /** 找回密码：账号 + 手机号校验 */
    resetPassword: function (payload) {
      if (MODE === 'remote')
        return FX.remote.resetPassword(payload).then(function () {
          return true;
        });
      return delay().then(function () {
        var u = db.users.filter(function (x) {
          return x.username.toLowerCase() === String(payload.username || '').trim().toLowerCase();
        })[0];
        if (!u) throw fail('NOT_FOUND', '账号不存在');
        if (!u.phone || u.phone !== String(payload.phone || '').trim()) {
          throw fail('PHONE_MISMATCH', '手机号与账号预留信息不一致');
        }
        if (String(payload.password || '').length < 6) throw fail('BAD_PASSWORD', '新密码至少 6 位');
        u.password = U.hash(payload.password);
        persist();
        return true;
      });
    },

    /** 修改密码 */
    changePassword: function (oldPwd, newPwd) {
      if (MODE === 'remote')
        return FX.remote.changePassword(oldPwd, newPwd).then(function () {
          return true;
        });
      return delay().then(function () {
        var u = requireUser();
        if (u.password !== U.hash(oldPwd)) throw fail('BAD_PASSWORD', '原密码不正确');
        if (String(newPwd || '').length < 6) throw fail('BAD_PASSWORD', '新密码至少 6 位');
        u.password = U.hash(newPwd);
        persist();
        return true;
      });
    },

    /** 修改个人资料 */
    updateProfile: function (patch) {
      if (MODE === 'remote')
        return FX.remote.updateProfile(patch).then(function (r) {
          FX.sync.setCachedUser(r.user);
          suppress = true;
          var u = db.users.filter(function (x) {
            return x.id === r.user.id;
          })[0];
          if (u) Object.assign(u, r.user);
          persist();
          suppress = false;
          return r.user;
        });
      return delay().then(function () {
        var u = requireUser();
        ['name', 'phone', 'email', 'position'].forEach(function (k) {
          if (patch[k] !== undefined) u[k] = String(patch[k]).trim();
        });
        persist();
        return publicUser(u);
      });
    },
  };

  /* ---------------- 7.2 员工管理（管理员） ---------------- */

  api.employees = {
    list: function (query) {
      return delay(80).then(function () {
        requireUser('admin');
        var q = (query || '').trim().toLowerCase();
        return db.users
          .filter(function (u) {
            if (u.role !== 'employee') return false;
            if (!q) return true;
            return (
              u.name.toLowerCase().indexOf(q) > -1 ||
              u.username.toLowerCase().indexOf(q) > -1 ||
              String(u.department || '').toLowerCase().indexOf(q) > -1 ||
              String(u.phone || '').indexOf(q) > -1
            );
          })
          .map(publicUser);
      });
    },

    get: function (id) {
      return delay(60).then(function () {
        requireUser('admin');
        var u = db.users.filter(function (x) {
          return x.id === id;
        })[0];
        if (!u) throw fail('NOT_FOUND', '员工不存在');
        return publicUser(u);
      });
    },

    create: function (data) {
      return delay().then(function () {
        requireUser('admin');
        var username = String(data.username || '').trim();
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) throw fail('BAD_USERNAME', '账号需为 3-20 位字母、数字或下划线');
        if (String(data.password || '').length < 6) throw fail('BAD_PASSWORD', '初始密码至少 6 位');
        if (!String(data.name || '').trim()) throw fail('BAD_NAME', '请填写姓名');
        if (
          db.users.some(function (u) {
            return u.username.toLowerCase() === username.toLowerCase();
          })
        ) {
          throw fail('DUPLICATE', '账号已存在');
        }
        var user = {
          id: U.uid('u'),
          username: username,
          password: U.hash(data.password),
          name: String(data.name).trim(),
          role: 'employee',
          phone: String(data.phone || '').trim(),
          email: String(data.email || '').trim(),
          department: data.department || db.settings.departments[0],
          position: String(data.position || '员工').trim(),
          salaryType: data.salaryType === 'hourly' ? 'hourly' : 'monthly',
          baseSalary: Math.max(0, Number(data.baseSalary) || 0),
          hourlyRate: Math.max(0, Number(data.hourlyRate) || 0),
          hireDate: data.hireDate || U.today(),
          status: data.status === 'disabled' ? 'disabled' : 'active',
          createdAt: new Date().toISOString(),
        };
        db.users.push(user);
        persist();
        return publicUser(user);
      });
    },

    update: function (id, patch) {
      return delay().then(function () {
        requireUser('admin');
        var u = db.users.filter(function (x) {
          return x.id === id;
        })[0];
        if (!u) throw fail('NOT_FOUND', '员工不存在');
        ['name', 'phone', 'email', 'department', 'position', 'hireDate'].forEach(function (k) {
          if (patch[k] !== undefined) u[k] = patch[k];
        });
        if (patch.salaryType) u.salaryType = patch.salaryType === 'hourly' ? 'hourly' : 'monthly';
        if (patch.baseSalary !== undefined) u.baseSalary = Math.max(0, Number(patch.baseSalary) || 0);
        if (patch.hourlyRate !== undefined) u.hourlyRate = Math.max(0, Number(patch.hourlyRate) || 0);
        if (patch.status) u.status = patch.status;
        if (patch.password) {
          if (String(patch.password).length < 6) throw fail('BAD_PASSWORD', '密码至少 6 位');
          u.password = U.hash(patch.password);
        }
        persist();
        return publicUser(u);
      });
    },

    remove: function (id) {
      return delay().then(function () {
        requireUser('admin');
        var idx = db.users.findIndex(function (x) {
          return x.id === id;
        });
        if (idx < 0) throw fail('NOT_FOUND', '员工不存在');
        db.users.splice(idx, 1);
        db.attendance = db.attendance.filter(function (r) {
          return r.userId !== id;
        });
        db.payrolls = db.payrolls.filter(function (p) {
          return p.userId !== id;
        });
        persist();
        return true;
      });
    },
  };

  /* ---------------- 7.3 考勤 ---------------- */

  function findRecord(userId, date) {
    return db.attendance.filter(function (r) {
      return r.userId === userId && r.date === date;
    })[0];
  }

  function sortByDateDesc(a, b) {
    return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
  }

  api.attendance = {
    /** 某个员工某月的记录 */
    monthOf: function (userId, month) {
      return delay(80).then(function () {
        var me = requireUser();
        if (me.role !== 'admin' && me.id !== userId) throw fail('FORBIDDEN', '无权查看他人考勤');
        return db.attendance
          .filter(function (r) {
            return r.userId === userId && r.date.slice(0, 7) === month;
          })
          .sort(sortByDateDesc);
      });
    },

    /** 今日记录 */
    today: function (userId) {
      return delay(50).then(function () {
        var me = requireUser();
        var uid = userId || me.id;
        return findRecord(uid, U.today()) || null;
      });
    },

    /** 上班打卡 */
    checkIn: function () {
      return delay().then(function () {
        var u = requireUser();
        var date = U.today();
        var t = U.toTime(new Date().getHours() * 60 + new Date().getMinutes());
        var rec = findRecord(u.id, date);
        if (rec && rec.checkIn) throw fail('DUPLICATE', '今天已经打过上班卡了');
        if (rec) {
          rec.checkIn = t;
          rec.status = 'normal';
          rec.updatedAt = new Date().toISOString();
          var rebuilt = buildRecord({
            id: rec.id,
            userId: u.id,
            date: date,
            checkIn: rec.checkIn,
            checkOut: rec.checkOut,
            source: rec.source,
            note: rec.note,
            settings: db.settings,
            createdAt: rec.createdAt,
          });
          Object.assign(rec, rebuilt);
        } else {
          rec = buildRecord({
            userId: u.id,
            date: date,
            checkIn: t,
            checkOut: '',
            source: 'self',
            settings: db.settings,
          });
          db.attendance.push(rec);
        }
        persist();
        return rec;
      });
    },

    /** 下班打卡 */
    checkOut: function () {
      return delay().then(function () {
        var u = requireUser();
        var date = U.today();
        var rec = findRecord(u.id, date);
        if (!rec || !rec.checkIn) throw fail('NO_CHECKIN', '请先完成上班打卡');
        if (rec.checkOut) throw fail('DUPLICATE', '今天已经打过下班卡了');
        rec.checkOut = U.toTime(new Date().getHours() * 60 + new Date().getMinutes());
        var rebuilt = buildRecord({
          id: rec.id,
          userId: u.id,
          date: date,
          checkIn: rec.checkIn,
          checkOut: rec.checkOut,
          source: rec.source,
          note: rec.note,
          settings: db.settings,
          createdAt: rec.createdAt,
        });
        Object.assign(rec, rebuilt);
        persist();
        return rec;
      });
    },

    /** 补卡申请（历史日期） */
    applyMakeup: function (payload) {
      return delay().then(function () {
        var u = requireUser();
        var date = payload.date;
        if (!date || date > U.today()) throw fail('BAD_DATE', '只能为已过去的日期申请补卡');
        if (U.dayKind(date, db.settings) !== 'work') throw fail('BAD_DATE', '该日期为休息日，无需补卡');
        if (!/^\d{2}:\d{2}$/.test(payload.checkIn || '')) throw fail('BAD_TIME', '请填写正确的上班时间');
        if (!/^\d{2}:\d{2}$/.test(payload.checkOut || '')) throw fail('BAD_TIME', '请填写正确的下班时间');
        if (U.toMinutes(payload.checkOut) <= U.toMinutes(payload.checkIn)) {
          throw fail('BAD_TIME', '下班时间需晚于上班时间');
        }
        if (date < U.shiftMonth(U.currentMonth(), -Number(db.settings.allowMakeupMonths || 2)) + '-01') {
          throw fail('BAD_DATE', '超出可补卡期限（' + db.settings.allowMakeupMonths + ' 个月内）');
        }

        var exists = findRecord(u.id, date);
        if (exists && exists.makeup && exists.makeup.status === 'pending') {
          throw fail('DUPLICATE', '该日期的补卡申请正在审核中');
        }
        if (isEffective(exists)) throw fail('DUPLICATE', '该日期已有完整打卡记录');

        var rec = buildRecord({
          id: exists ? exists.id : null,
          userId: u.id,
          date: date,
          checkIn: payload.checkIn,
          checkOut: payload.checkOut,
          source: 'makeup',
          note: payload.reason || '',
          settings: db.settings,
          makeup: {
            status: 'pending',
            reason: String(payload.reason || '').trim(),
            appliedAt: new Date().toISOString(),
            reviewNote: '',
            reviewedAt: '',
          },
        });
        if (exists) {
          var idx = db.attendance.indexOf(exists);
          db.attendance[idx] = rec;
        } else {
          db.attendance.push(rec);
        }
        persist();
        return rec;
      });
    },

    /** 补卡申请列表（管理员） */
    makeupList: function (status) {
      return delay(80).then(function () {
        requireUser('admin');
        return db.attendance
          .filter(function (r) {
            if (!r.makeup) return false;
            return status ? r.makeup.status === status : true;
          })
          .sort(function (a, b) {
            return (b.makeup.appliedAt || '') < (a.makeup.appliedAt || '') ? -1 : 1;
          })
          .map(function (r) {
            return Object.assign({}, r, { user: publicUser(userById(r.userId)) });
          });
      });
    },

    /** 审核补卡 */
    reviewMakeup: function (id, status, note) {
      return delay().then(function () {
        var admin = requireUser('admin');
        var rec = db.attendance.filter(function (r) {
          return r.id === id;
        })[0];
        if (!rec || !rec.makeup) throw fail('NOT_FOUND', '补卡申请不存在');
        if (rec.makeup.status !== 'pending') throw fail('BAD_STATE', '该申请已处理');
        rec.makeup.status = status;
        rec.makeup.reviewNote = String(note || '');
        rec.makeup.reviewedAt = new Date().toISOString();
        rec.makeup.reviewer = admin.name;
        rec.updatedAt = new Date().toISOString();
        persist();
        return rec;
      });
    },

    /** 管理员修正打卡数据 */
    update: function (id, patch) {
      return delay().then(function () {
        requireUser('admin');
        var rec = db.attendance.filter(function (r) {
          return r.id === id;
        })[0];
        if (!rec) throw fail('NOT_FOUND', '记录不存在');
        var inT = patch.checkIn !== undefined ? patch.checkIn : rec.checkIn;
        var outT = patch.checkOut !== undefined ? patch.checkOut : rec.checkOut;
        if (inT && outT && U.toMinutes(outT) < U.toMinutes(inT)) {
          throw fail('BAD_TIME', '下班时间不能早于上班时间');
        }
        var rebuilt = buildRecord({
          id: rec.id,
          userId: rec.userId,
          date: rec.date,
          checkIn: patch.checkIn !== undefined ? patch.checkIn : rec.checkIn,
          checkOut: patch.checkOut !== undefined ? patch.checkOut : rec.checkOut,
          source: rec.source,
          note: patch.note !== undefined ? patch.note : rec.note,
          settings: db.settings,
          createdAt: rec.createdAt,
        });
        Object.assign(rec, rebuilt);
        rec.manual = true;
        if (patch.status === 'absent') {
          rec.checkIn = '';
          rec.checkOut = '';
          rec.workMin = 0;
          rec.lateMin = 0;
          rec.earlyMin = 0;
          rec.status = 'absent';
        }
        persist();
        return rec;
      });
    },

    /** 新增一条手动考勤（管理员补录） */
    create: function (payload) {
      return delay().then(function () {
        requireUser('admin');
        if (!payload.userId) throw fail('BAD_USER', '请选择员工');
        if (!payload.date) throw fail('BAD_DATE', '请选择日期');
        if (!/^\d{2}:\d{2}$/.test(payload.checkIn || '') || !/^\d{2}:\d{2}$/.test(payload.checkOut || '')) {
          throw fail('BAD_TIME', '请填写完整的上下班时间');
        }
        if (U.toMinutes(payload.checkOut) < U.toMinutes(payload.checkIn)) {
          throw fail('BAD_TIME', '下班时间不能早于上班时间');
        }
        var exists = findRecord(payload.userId, payload.date);
        var rec = buildRecord({
          id: exists ? exists.id : null,
          userId: payload.userId,
          date: payload.date,
          checkIn: payload.checkIn,
          checkOut: payload.checkOut,
          source: 'manual',
          note: payload.note || '',
          settings: db.settings,
        });
        rec.manual = true;
        if (exists) {
          db.attendance[db.attendance.indexOf(exists)] = rec;
        } else {
          db.attendance.push(rec);
        }
        persist();
        return rec;
      });
    },

    remove: function (id) {
      return delay().then(function () {
        requireUser('admin');
        db.attendance = db.attendance.filter(function (r) {
          return r.id !== id;
        });
        persist();
        return true;
      });
    },

    /** 全员某月考勤（管理员） */
    all: function (filter) {
      return delay(120).then(function () {
        requireUser('admin');
        filter = filter || {};
        var employees = db.users.filter(function (u) {
          return u.role === 'employee';
        });
        var map = {};
        employees.forEach(function (u) {
          map[u.id] = publicUser(u);
        });
        return db.attendance
          .filter(function (r) {
            if (filter.month && r.date.slice(0, 7) !== filter.month) return false;
            if (filter.userId && r.userId !== filter.userId) return false;
            if (filter.status && r.status !== filter.status) return false;
            if (filter.keyword) {
              var u = map[r.userId];
              var kw = filter.keyword.toLowerCase();
              if (!u) return false;
              if (
                u.name.toLowerCase().indexOf(kw) < 0 &&
                u.username.toLowerCase().indexOf(kw) < 0 &&
                String(u.department).toLowerCase().indexOf(kw) < 0
              )
                return false;
            }
            return true;
          })
          .sort(function (a, b) {
            return a.date === b.date ? (a.userId < b.userId ? -1 : 1) : a.date < b.date ? 1 : -1;
          })
          .map(function (r) {
            return Object.assign({}, r, { user: map[r.userId] || null });
          });
      });
    },

    /** 某员工某月考勤统计 */
    stats: function (userId, month) {
      return delay(80).then(function () {
        var me = requireUser();
        var uid = userId || me.id;
        if (me.role !== 'admin' && me.id !== uid) throw fail('FORBIDDEN', '无权查看');
        var recs = db.attendance.filter(function (r) {
          return r.userId === uid && r.date.slice(0, 7) === month;
        });
        var s = {
          present: 0,
          late: 0,
          early: 0,
          absent: 0,
          workMin: 0,
          otWeekdayMin: 0,
          otWeekendMin: 0,
          otHolidayMin: 0,
          pendingMakeup: 0,
        };
        var std = Number(db.settings.standardHours) * 60;
        recs.forEach(function (r) {
          if (r.makeup && r.makeup.status === 'pending') {
            s.pendingMakeup++;
            return;
          }
          if (!isEffective(r)) return;
          var kind = U.dayKind(r.date, db.settings);
          if (kind === 'work') {
            s.present++;
            s.workMin += Math.min(r.workMin, std);
            if (r.workMin > std) s.otWeekdayMin += r.workMin - std;
          } else if (kind === 'weekend') {
            s.otWeekendMin += r.workMin;
          } else {
            s.otHolidayMin += r.workMin;
          }
          if (r.lateMin > 0) s.late++;
          if (r.earlyMin > 0) s.early++;
        });
        return s;
      });
    },
  };

  function userById(id) {
    return (
      db.users.filter(function (u) {
        return u.id === id;
      })[0] || { name: '已删除员工', username: '-', department: '-', id: id }
    );
  }

  /* ---------------- 7.4 工资 ---------------- */

  api.payroll = {
    /** 某月工资单列表（管理员） */
    list: function (month) {
      return delay(100).then(function () {
        requireUser('admin');
        return db.payrolls
          .filter(function (p) {
            return p.month === month;
          })
          .map(function (p) {
            return Object.assign({}, p, { user: publicUser(userById(p.userId)) });
          })
          .sort(function (a, b) {
            return b.netPay - a.netPay;
          });
      });
    },

    /** 单个员工某月工资单 */
    get: function (userId, month) {
      return delay(80).then(function () {
        var me = requireUser();
        if (me.role !== 'admin' && me.id !== userId) throw fail('FORBIDDEN', '无权查看');
        return (
          db.payrolls.filter(function (p) {
            return p.userId === userId && p.month === month;
          })[0] || null
        );
      });
    },

    /** 批量生成（已存在的覆盖） */
    generate: function (month, userIds) {
      return delay(240).then(function () {
        requireUser('admin');
        var employees = db.users.filter(function (u) {
          return u.role === 'employee' && u.status === 'active';
        });
        if (userIds && userIds.length) {
          employees = employees.filter(function (u) {
            return userIds.indexOf(u.id) > -1;
          });
        }
        var created = 0;
        employees.forEach(function (u) {
          var recs = db.attendance.filter(function (r) {
            return r.userId === u.id && r.date.slice(0, 7) === month;
          });
          var result = FX.payroll.compute(u, recs, db.settings, month);
          var existing = db.payrolls.filter(function (p) {
            return p.userId === u.id && p.month === month;
          })[0];
          var record = Object.assign({ id: existing ? existing.id : U.uid('pay') }, result, {
            generatedAt: new Date().toISOString(),
            status: existing ? existing.status : 'draft',
          });
          if (existing) {
            db.payrolls[db.payrolls.indexOf(existing)] = record;
          } else {
            db.payrolls.push(record);
          }
          created++;
        });
        persist();
        return { count: created, month: month };
      });
    },

    /** 调整工资单参数（如手动修正某员工底薪/时薪后重算） */
    updateParams: function (id, patch) {
      return delay().then(function () {
        requireUser('admin');
        var p = db.payrolls.filter(function (x) {
          return x.id === id;
        })[0];
        if (!p) throw fail('NOT_FOUND', '工资单不存在');
        var user = db.users.filter(function (u) {
          return u.id === p.userId;
        })[0];
        if (!user) throw fail('NOT_FOUND', '员工不存在');
        ['salaryType', 'baseSalary', 'hourlyRate'].forEach(function (k) {
          if (patch[k] !== undefined) user[k] = patch[k];
        });
        if (patch.status) {
          p.status = patch.status;
          persist();
          return p;
        }
        var recs = db.attendance.filter(function (r) {
          return r.userId === p.userId && r.date.slice(0, 7) === p.month;
        });
        var result = FX.payroll.compute(user, recs, db.settings, p.month);
        Object.assign(p, result, { id: p.id, status: p.status, generatedAt: new Date().toISOString() });
        persist();
        return p;
      });
    },

    remove: function (id) {
      return delay().then(function () {
        requireUser('admin');
        db.payrolls = db.payrolls.filter(function (p) {
          return p.id !== id;
        });
        persist();
        return true;
      });
    },
  };

  /* ---------------- 7.5 系统设置 ---------------- */

  api.settings = {
    get: function () {
      return delay(50).then(function () {
        return JSON.parse(JSON.stringify(db.settings));
      });
    },
    save: function (patch) {
      return delay().then(function () {
        requireUser('admin');
        Object.keys(patch).forEach(function (k) {
          if (k === 'holidays' || k === 'departments') {
            db.settings[k] = patch[k];
          } else {
            db.settings[k] = patch[k];
          }
        });
        persist();
        return JSON.parse(JSON.stringify(db.settings));
      });
    },
  };

  /* ---------------- 7.6 统计 ---------------- */

  api.stats = {
    /** 管理员首页概览 */
    overview: function () {
      return delay(140).then(function () {
        requireUser('admin');
        var today = U.today();
        var month = U.currentMonth();
        var employees = db.users.filter(function (u) {
          return u.role === 'employee';
        });
        var active = employees.filter(function (u) {
          return u.status === 'active';
        });

        var todayRecs = db.attendance.filter(function (r) {
          return r.date === today && isEffective(r);
        });
        var todayIn = todayRecs.length;

        var pendingMakeup = db.attendance.filter(function (r) {
          return r.makeup && r.makeup.status === 'pending';
        }).length;

        // 本月人工成本（实时测算）
        var cost = 0;
        var monthPayrolls = db.payrolls.filter(function (p) {
          return p.month === month;
        });
        if (monthPayrolls.length) {
          monthPayrolls.forEach(function (p) {
            cost += p.netPay;
          });
        } else {
          var workDaysSoFar = countWorkdays(month);
          active.forEach(function (u) {
            var recs = db.attendance.filter(function (r) {
              return r.userId === u.id && r.date.slice(0, 7) === month;
            });
            var r = FX.payroll.compute(u, recs, db.settings, month);
            cost += workDaysSoFar ? r.netPay : 0;
          });
        }

        // 部门汇总
        var depts = {};
        db.settings.departments.forEach(function (d) {
          depts[d] = { name: d, total: 0, present: 0, late: 0, cost: 0 };
        });
        active.forEach(function (u) {
          var key = u.department || '未分配';
          if (!depts[key]) depts[key] = { name: key, total: 0, present: 0, late: 0, cost: 0 };
          depts[key].total++;
          var recs = db.attendance.filter(function (r) {
            return r.userId === u.id && r.date.slice(0, 7) === month;
          });
          var result = FX.payroll.compute(u, recs, db.settings, month);
          depts[key].cost += result.netPay;
          recs.forEach(function (r) {
            if (!isEffective(r)) return;
            if (U.dayKind(r.date, db.settings) === 'work') depts[key].present++;
            if (r.lateMin > 0) depts[key].late++;
          });
        });

        var deptList = Object.keys(depts).map(function (k) {
          var d = depts[k];
          var required = d.total * countWorkdays(month);
          d.attendanceRate = required ? Math.min(100, Math.round((d.present / required) * 100)) : 0;
          d.cost = U.round2(d.cost);
          return d;
        });

        return {
          employeeCount: employees.length,
          activeCount: active.length,
          todayIn: todayIn,
          todayRate: active.length ? Math.round((todayIn / active.length) * 100) : 0,
          pendingMakeup: pendingMakeup,
          monthCost: U.round2(cost),
          departments: deptList,
          month: month,
          today: today,
        };
      });
    },

    /** 某月考勤总览（用于统计页） */
    monthSummary: function (month) {
      return delay(120).then(function () {
        requireUser('admin');
        var employees = db.users.filter(function (u) {
          return u.role === 'employee' && u.status === 'active';
        });
        var required = countWorkdays(month);
        return employees.map(function (u) {
          var recs = db.attendance.filter(function (r) {
            return r.userId === u.id && r.date.slice(0, 7) === month;
          });
          var present = 0;
          var late = 0;
          var early = 0;
          var absent = 0;
          var pending = 0;
          var workMin = 0;
          recs.forEach(function (r) {
            var isWork = U.dayKind(r.date, db.settings) === 'work';
            if (r.makeup && r.makeup.status === 'pending' && isWork) {
              pending++; // 待审核既不算出勤也不算缺勤
              return;
            }
            if (!isEffective(r)) return;
            if (isWork) present++;
            workMin += r.workMin;
            if (r.lateMin > 0) late++;
            if (r.earlyMin > 0) early++;
          });
          absent = Math.max(0, required - present - pending);
          return {
            user: publicUser(u),
            required: required,
            present: present,
            late: late,
            early: early,
            absent: absent,
            workHours: U.hours(workMin),
            rate: required ? Math.round((present / required) * 100) : 0,
          };
        });
      });
    },
  };

  /** 统计某月工作日数（截至今天；whole=true 表示整月） */
  function countWorkdays(month, whole) {
    var dim = U.daysInMonth(month);
    var today = U.today();
    var n = 0;
    for (var d = 1; d <= dim; d++) {
      var ds = month + '-' + U.pad(d);
      if (!whole && ds > today) break;
      if (U.dayKind(ds, db.settings) === 'work') n++;
    }
    return n;
  }

  /* ---------------- 7.7 数据管理 ---------------- */

  api.data = {
    exportAll: function () {
      return delay(60).then(function () {
        requireUser('admin');
        return JSON.parse(JSON.stringify(db));
      });
    },
    reset: function () {
      if (MODE === 'remote') {
        return Promise.reject(fail('FORBIDDEN', '远程同步模式下不支持本地重置，请通过服务端管理接口处理'));
      }
      return delay(120).then(function () {
        requireUser('admin');
        seed();
        return true;
      });
    },
    /** 统计信息 */
    info: function () {
      return delay(40).then(function () {
        return {
          users: db.users.length,
          attendance: db.attendance.length,
          payrolls: db.payrolls.length,
          size: (localStorage.getItem(DB_KEY) || '').length,
        };
      });
    },
  };

  /* ================================================================== *
   * 八、导出内部能力（供视图层使用）
   * ================================================================== */

  FX.store = {
    init: init,
    ensureDemo: ensureDemo,
    mode: function () {
      return MODE;
    },
    setMode: function (m) {
      MODE = m === 'remote' ? 'remote' : 'local';
      snap = takeSnapshot();
    },
    /** 本地缓存直接落盘（服务端确认 rev 后调用，不产生同步任务） */
    persistLocal: function () {
      try {
        localStorage.setItem(DB_KEY, JSON.stringify(db));
      } catch (e) {
        /* ignore */
      }
      snap = takeSnapshot();
    },
    /** 按实体+id 查本地记录，供同步引擎做冲突比对 */
    findById: function (entity, id) {
      if (entity === 'settings') return db.settings || null;
      var arr =
        entity === 'users' ? db.users : entity === 'attendance' ? db.attendance : entity === 'payrolls' ? db.payrolls : null;
      if (!arr) return null;
      for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
      return null;
    },
    /** 应用服务端下发的变更（不触发回传） */
    applyRemote: function (entity, id, data, rev, deleted) {
      suppress = true;
      try {
        // 注意：persist() 必须在 suppress 生效期间调用，
        // 否则会把「服务端下发」误判成本地改动并回推，引发大面积伪冲突
        if (entity === 'settings') {
          if (deleted) db.settings = defaultSettings();
          else db.settings = Object.assign({}, data, { _rev: rev });
        } else {
          var arr =
            entity === 'users' ? db.users : entity === 'attendance' ? db.attendance : entity === 'payrolls' ? db.payrolls : null;
          if (!arr) return;
          var idx = -1;
          for (var i = 0; i < arr.length; i++) if (arr[i].id === id) idx = i;
          if (deleted) {
            if (idx > -1) arr.splice(idx, 1);
          } else if (idx > -1) {
            // 服务端记录的 id 是行主键，不在 data 里，必须显式补回
            arr[idx] = Object.assign({}, data, { id: id, _rev: rev });
          } else {
            arr.push(Object.assign({}, data, { id: id, _rev: rev }));
          }
        }
        persist();
      } finally {
        suppress = false;
      }
    },
    settings: function () {
      return db.settings;
    },
    userById: userById,
    findRecord: findRecord,
    isEffective: isEffective,
    currentUser: currentUser,
    getToken: getToken,
    /** 当前会话信息（用于「账号设置」展示登录有效期） */
    sessionInfo: function () {
      var payload = parseToken(getToken());
      return payload ? { uid: payload.uid, role: payload.role, exp: payload.exp } : null;
    },
    clearToken: function () {
      setToken('');
    },
    countWorkdays: countWorkdays,
    users: function () {
      return db.users;
    },
  };
})();
