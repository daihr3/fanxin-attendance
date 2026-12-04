/**
 * employee.js —— C 端员工视图
 * 视图约定：{ title, load(ctx), html(data,ctx), mount(root,data,ctx) }
 *   load 负责取数（异步），html 负责渲染，mount 负责事件绑定（可返回清理函数）
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;
  var V = (FX.views = FX.views || {});

  /* ================================================================== *
   * 公共：补卡申请弹窗
   * ================================================================== */

  FX.empMakeup = function (ctx, presetDate) {
    var s = ctx.settings;
    var today = U.today();
    var minMonth = U.shiftMonth(U.currentMonth(), -Number(s.allowMakeupMonths || 2));
    var minDate = minMonth + '-01';

    var m = U.modal({
      title: '补卡申请',
      body:
        '<div class="notice">' +
        U.icon('info', 16) +
        '<div>补卡需管理员审核通过后才计入出勤与工资。可补卡期限：近 ' +
        U.esc(String(s.allowMakeupMonths)) +
        ' 个月。</div></div>' +
        '<div class="form-grid" style="margin-top:14px">' +
        '<label class="field full"><span class="field-label">补卡日期</span>' +
        '<input class="input" type="date" name="date" max="' + today + '" min="' + minDate + '" value="' +
        U.esc(presetDate || '') + '" /></label>' +
        '<label class="field"><span class="field-label">上班时间</span>' +
        '<input class="input" type="time" name="checkIn" value="' + s.workStart + '" /></label>' +
        '<label class="field"><span class="field-label">下班时间</span>' +
        '<input class="input" type="time" name="checkOut" value="' + s.workEnd + '" /></label>' +
        '<label class="field full"><span class="field-label">补卡原因</span>' +
        '<textarea class="input" name="reason" placeholder="请简要说明未打卡的原因，如：外出拜访客户忘记打卡"></textarea></label>' +
        '</div>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn" data-submit>提交申请</button>',
    });

    m.$('[data-submit]').addEventListener('click', function () {
      var body = m.el.querySelector('.modal-body');
      var data = {
        date: body.querySelector('[name=date]').value,
        checkIn: body.querySelector('[name=checkIn]').value,
        checkOut: body.querySelector('[name=checkOut]').value,
        reason: body.querySelector('[name=reason]').value,
      };
      var btn = m.$('[data-submit]');
      btn.disabled = true;
      btn.textContent = '提交中…';
      FX.api.attendance
        .applyMakeup(data)
        .then(function () {
          m.close();
          U.toast('补卡申请已提交，等待管理员审核', 'success');
          FX.app.refresh();
        })
        .catch(function (err) {
          U.toast(err.message || '提交失败', 'error');
          btn.disabled = false;
          btn.textContent = '提交申请';
        });
    });
  };

  /* ================================================================== *
   * 公共：日期状态计算
   * ================================================================== */

  function dayInfo(dateStr, rec, settings) {
    var today = U.today();
    var kind = U.dayKind(dateStr, settings);
    if (rec && rec.makeup && rec.makeup.status === 'pending') {
      return { key: 'pending', label: '待审核', cls: 'badge-info', dot: 'dot-info', kind: kind };
    }
    if (rec && rec.checkIn && rec.checkOut) {
      var map = { normal: 'ok', late: 'warn', early: 'warn', late_early: 'warn', makeup: 'info' };
      return {
        key: rec.status,
        label: U.statusMeta[rec.status] ? U.statusMeta[rec.status].label : '已打卡',
        cls: 'badge-' + (map[rec.status] || 'info'),
        dot: 'dot-' + (map[rec.status] || 'info'),
        kind: kind,
        rec: rec,
      };
    }
    if (rec && rec.checkIn && !rec.checkOut) {
      return { key: 'none', label: '缺下班卡', cls: 'badge-mute', dot: 'dot-mute', kind: kind, rec: rec };
    }
    if (kind !== 'work') {
      return { key: 'rest', label: '休息', cls: 'badge-mute', dot: 'dot-mute', kind: kind };
    }
    if (dateStr > today) return { key: 'future', label: '', cls: '', dot: '', kind: kind };
    return { key: 'absent', label: '缺勤', cls: 'badge-bad', dot: 'dot-bad', kind: kind };
  }

  /** 单日加班分钟数：工作日按超标准工时，周末/节假日按全部工时 */
  function overtimeOf(rec, settings) {
    if (!rec || !rec.workMin) return 0;
    var std = Number(settings.standardHours || 8) * 60;
    if (U.dayKind(rec.date, settings) === 'work') return Math.max(0, rec.workMin - std);
    return rec.workMin;
  }

  /** 表格中的记录行 */
  function recordRows(records, showAction, settings) {
    settings = settings || FX.store.settings();
    if (!records.length) {
      return (
        '<tr><td colspan="' + (showAction ? 8 : 7) + '">' +
        '<div class="empty"><div class="empty-ico">' + U.icon('clipboard', 22) + '</div>' +
        '<b>本月暂无打卡记录</b><p>完成上下班打卡后，记录会自动出现在这里</p></div></td></tr>'
      );
    }
    return records
      .map(function (r) {
        var wd = U.weekNames[U.weekdayOf(r.date)];
        var pending = r.makeup && r.makeup.status === 'pending';
        var st = pending ? 'pending' : r.status;
        var statusHtml = pending ? U.badge('pending') : U.badge(st, U.statusMeta[st] && U.statusMeta[st].label);
        if (r.makeup && r.makeup.status === 'approved') statusHtml = U.badge('approved', '补卡已通过');
        if (r.makeup && r.makeup.status === 'rejected') statusHtml = U.badge('rejected', '补卡已驳回');
        return (
          '<tr>' +
          '<td data-l="日期"><span><span class="strong">' + r.date.slice(5) + '</span> <span class="muted tiny">' + wd + '</span></span></td>' +
          '<td data-l="上班" class="nowrap">' + (r.checkIn || '—') + '</td>' +
          '<td data-l="下班" class="nowrap">' + (r.checkOut || '—') + '</td>' +
          '<td data-l="工时" class="nowrap">' + (r.workMin ? U.hours(r.workMin) + ' h' : '—') + '</td>' +
          '<td data-l="加班" class="nowrap">' +
          (overtimeOf(r, settings) ? U.hours(overtimeOf(r, settings)) + ' h' : '—') + '</td>' +
          '<td data-l="状态">' + statusHtml + '</td>' +
          '<td data-l="备注" class="tiny muted">' + U.esc(r.note || (r.makeup && r.makeup.reason) || '—') + '</td>' +
          (showAction ? '<td data-l="操作"></td>' : '') +
          '</tr>'
        );
      })
      .join('');
  }

  /* ================================================================== *
   * 1. 打卡中心
   * ================================================================== */

  V.empHome = {
    title: '打卡中心',

    load: function (ctx) {
      return Promise.all([
        FX.api.attendance.today(ctx.user.id),
        FX.api.attendance.monthOf(ctx.user.id, U.currentMonth()),
      ]).then(function (res) {
        var records = res[1] || [];
        var calc = FX.payroll.compute(ctx.user, records, ctx.settings, U.currentMonth());
        return { today: res[0], records: records, calc: calc };
      });
    },

    html: function (d, ctx) {
      var s = ctx.settings;
      var now = new Date();
      var hour = now.getHours();
      var greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
      var todayRec = d.today;
      var c = d.calc;
      var canIn = !todayRec || !todayRec.checkIn;
      var canOut = todayRec && todayRec.checkIn && !todayRec.checkOut;
      var done = todayRec && todayRec.checkIn && todayRec.checkOut;
      var recent = d.records.slice(0, 6);

      return (
        '<div class="page-head">' +
        '<div><h1>' + greet + '，' + U.esc(ctx.user.name) + '</h1>' +
        '<p class="sub">' + now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日 · ' +
        U.weekNames[now.getDay()] + ' · ' + U.esc(ctx.user.department || '') + '</p></div>' +
        '<div class="head-actions">' +
        '<button class="btn btn-ghost" data-act="makeup">' + U.icon('calendar', 15) + '按日期补卡</button>' +
        '<button class="btn btn-soft" data-go="#/e/records">' + U.icon('list', 15) + '打卡记录</button>' +
        '</div></div>' +

        '<div class="grid grid-3">' +
        /* ---- 打卡主卡 ---- */
        '<div class="card punch-card span-2">' +
        '<div class="punch-head">' +
        '<div><div class="punch-hello">' + U.esc(ctx.user.department || '') + ' · 今日打卡</div>' +
        '<div class="punch-clock" id="liveClock">--:--:--</div>' +
        '<div class="punch-date">' + U.today() + ' ' + U.weekNames[U.weekdayOf(U.today())] + '</div></div>' +
        '<div class="punch-shift">标准班次<b>' + s.workStart + ' - ' + s.workEnd + '</b>' +
        '<span style="opacity:.8">迟到宽限 ' + s.lateGrace + ' 分钟</span></div>' +
        '</div>' +
        '<div class="punch-actions">' +
        '<button class="btn btn-punch" data-act="checkin" ' + (canIn ? '' : 'disabled') + '>' +
        U.icon('sun', 17) + (canIn ? '上班打卡' : todayRec.checkIn ? '已打卡 ' + todayRec.checkIn : '已打卡') + '</button>' +
        '<button class="btn btn-punch out" data-act="checkout" ' + (canOut ? '' : 'disabled') + '>' +
        U.icon('moon', 17) + (canOut ? '下班打卡' : todayRec && todayRec.checkOut ? '已下班 ' + todayRec.checkOut : '下班打卡') + '</button>' +
        '</div>' +
        '<div class="punch-timeline">' +
        '<div class="punch-node"><div class="t">上班打卡</div><div class="v">' + (todayRec && todayRec.checkIn ? todayRec.checkIn : '--:--') + '</div>' +
        '<div class="d">' + (todayRec && todayRec.checkIn ? (todayRec.lateMin > 0 ? '迟到 ' + todayRec.lateMin + ' 分钟' : '正常') : '尚未打卡') + '</div></div>' +
        '<div class="punch-node"><div class="t">下班打卡</div><div class="v">' + (todayRec && todayRec.checkOut ? todayRec.checkOut : '--:--') + '</div>' +
        '<div class="d">' + (todayRec && todayRec.checkOut ? (todayRec.earlyMin > 0 ? '早退 ' + todayRec.earlyMin + ' 分钟' : '正常') : '尚未打卡') + '</div></div>' +
        '<div class="punch-node"><div class="t">今日工时</div><div class="v">' + (todayRec && todayRec.workMin ? U.hours(todayRec.workMin) : '0') + '<span style="font-size:12px"> h</span></div>' +
        '<div class="d">' + (done ? '今日已完成' : '已扣午休 ' + s.breakMinutes + ' 分') + '</div></div>' +
        '</div>' +
        '</div>' +

        /* ---- 本月概览 ---- */
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('target', 16) + '本月概览</h2><a class="tiny" href="#/e/payroll">工资条 →</a></div>' +
        '<div class="stat-line"><span>应出勤 / 已出勤</span><b>' + c.requiredDays + ' / ' + c.presentDays + ' 天</b></div>' +
        '<div class="stat-line"><span>正常工时</span><b>' + U.num(c.normalHours, 1) + ' h</b></div>' +
        '<div class="stat-line"><span>加班工时</span><b>' + U.num(c.otHours, 1) + ' h</b></div>' +
        '<div class="stat-line"><span>迟到 / 早退</span><b>' + c.lateCount + ' / ' + c.earlyCount + ' 次</b></div>' +
        '<div class="stat-line"><span>缺勤</span><b>' + c.absentDays + ' 天</b></div>' +
        '<div class="divider"></div>' +
        '<div class="row between"><span class="tiny muted">本月预计实发</span>' +
        '<b style="font-size:19px;color:#1d4ed8">' + U.money(c.netPay) + '</b></div>' +
        '<div class="progress" style="margin-top:10px"><i style="width:' +
        (c.requiredDays ? Math.min(100, Math.round((c.presentDays / c.requiredDays) * 100)) : 0) + '%"></i></div>' +
        '<p class="tiny muted" style="margin-top:6px">出勤达成 ' +
        (c.requiredDays ? Math.round((c.presentDays / c.requiredDays) * 100) : 0) +
        '%，应出勤统计截至今日，最终以管理员核定为准</p>' +
        '</div>' +
        '</div>' +

        /* ---- 最近记录 ---- */
        '<div class="card flush" style="margin-top:16px">' +
        '<div class="card-head" style="padding:18px 20px 0;margin-bottom:10px">' +
        '<h2>' + U.icon('clock', 16) + '最近打卡</h2>' +
        '<a class="tiny" href="#/e/records">查看全部 →</a></div>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
        '<th>日期</th><th>上班</th><th>下班</th><th>工时</th><th>加班</th><th>状态</th><th>备注</th>' +
        '</tr></thead><tbody>' + recordRows(recent, false, ctx.settings) + '</tbody></table></div>' +
        '</div>' +

        '<div class="card" style="margin-top:16px">' +
        '<div class="card-head"><h2>' + U.icon('info', 16) + '考勤规则</h2></div>' +
        '<div class="stat-line"><span>上下班时间</span><b>' + s.workStart + ' - ' + s.workEnd + '</b></div>' +
        '<div class="stat-line"><span>标准工时</span><b>' + s.standardHours + ' 小时 / 天</b></div>' +
        '<div class="stat-line"><span>迟到宽限</span><b>' + s.lateGrace + ' 分钟</b></div>' +
        '<div class="stat-line"><span>加班倍率</span><b>平日 ' + s.overtimeWeekday + ' / 周末 ' + s.overtimeWeekend + ' / 节假日 ' + s.overtimeHoliday + '</b></div>' +
        '<div class="stat-line"><span>全勤奖</span><b>' + U.money(s.fullAttendanceBonus) + '</b></div>' +
        '<p class="tiny muted" style="margin-top:10px">如需调整考勤规则，请联系管理员在后台修改。</p>' +
        '</div>'
      );
    },

    mount: function (root, d, ctx) {
      // 实时时钟
      var clock = root.querySelector('#liveClock');
      var timer = null;
      if (clock) {
        var tick = function () {
          var n = new Date();
          clock.textContent = U.pad(n.getHours()) + ':' + U.pad(n.getMinutes()) + ':' + U.pad(n.getSeconds());
        };
        tick();
        timer = setInterval(tick, 1000);
      }

      root.querySelectorAll('[data-go]').forEach(function (b) {
        b.addEventListener('click', function () {
          FX.app.go(b.dataset.go);
        });
      });

      var makeupBtn = root.querySelector('[data-act="makeup"]');
      if (makeupBtn)
        makeupBtn.addEventListener('click', function () {
          FX.empMakeup(ctx);
        });

      var inBtn = root.querySelector('[data-act="checkin"]');
      if (inBtn)
        inBtn.addEventListener('click', function () {
          inBtn.disabled = true;
          FX.api.attendance
            .checkIn()
            .then(function (r) {
              U.toast('上班打卡成功 ' + r.checkIn + (r.lateMin > 0 ? '（迟到 ' + r.lateMin + ' 分钟）' : ''), r.lateMin > 0 ? 'info' : 'success');
              FX.app.refresh();
            })
            .catch(function (e) {
              U.toast(e.message, 'error');
              inBtn.disabled = false;
            });
        });

      var outBtn = root.querySelector('[data-act="checkout"]');
      if (outBtn)
        outBtn.addEventListener('click', function () {
          outBtn.disabled = true;
          FX.api.attendance
            .checkOut()
            .then(function (r) {
              U.toast('下班打卡成功，今日工时 ' + U.duration(r.workMin), 'success');
              FX.app.refresh();
            })
            .catch(function (e) {
              U.toast(e.message, 'error');
              outBtn.disabled = false;
            });
        });

      return function () {
        if (timer) clearInterval(timer);
      };
    },
  };

  /* ================================================================== *
   * 2. 月历视图
   * ================================================================== */

  V.empCalendar = {
    title: '月历考勤',

    load: function (ctx) {
      var month = ctx.query.month || U.currentMonth();
      return FX.api.attendance.monthOf(ctx.user.id, month).then(function (records) {
        return { records: records || [], month: month };
      });
    },

    html: function (d, ctx) {
      var s = ctx.settings;
      var month = d.month;
      var dim = U.daysInMonth(month);
      var first = U.firstWeekday(month);
      var map = {};
      d.records.forEach(function (r) {
        map[r.date] = r;
      });

      var cells = '';
      for (var i = 0; i < first; i++) cells += '<div class="cal-cell empty"></div>';
      for (var day = 1; day <= dim; day++) {
        var dateStr = month + '-' + U.pad(day);
        var info = dayInfo(dateStr, map[dateStr], s);
        var rec = map[dateStr];
        var isToday = dateStr === U.today();
        cells +=
          '<div class="cal-cell' + (isToday ? ' today' : '') + (info.kind !== 'work' ? ' out' : '') +
          '" data-date="' + dateStr + '">' +
          '<div class="cal-day"><span>' + day + '</span>' +
          (info.kind === 'holiday' ? '<span class="tiny" style="color:#d97706">节</span>' : '') + '</div>' +
          '<div class="cal-times">' + (rec && rec.checkIn ? rec.checkIn + '<br/>' + (rec.checkOut || '—') : '') + '</div>' +
          (info.label ? '<span class="badge ' + info.cls + '">' + info.label + '</span>' : '') +
          '</div>';
      }

      var total = d.records.filter(function (r) {
        return FX.store.isEffective(r);
      }).length;

      return (
        '<div class="page-head"><div><h1>月历考勤</h1>' +
        '<p class="sub">点击任意日期查看当日打卡详情，缺勤日期可发起补卡申请</p></div>' +
        '<div class="head-actions"><button class="btn btn-ghost" data-act="makeup">' + U.icon('calendar', 15) + '补卡申请</button></div></div>' +

        '<div class="card">' +
        '<div class="card-head">' +
        '<h2>' + U.icon('calendar', 16) + U.monthLabel(month) + '</h2>' +
        '<div class="row">' +
        '<span class="tiny muted hide-sm">有效出勤 ' + total + ' 天</span>' +
        '<button class="icon-btn" data-month="-1" aria-label="上一月">' + U.icon('left', 17) + '</button>' +
        '<button class="icon-btn" data-month="0" aria-label="回到本月">' + U.icon('target', 16) + '</button>' +
        '<button class="icon-btn" data-month="1" aria-label="下一月">' + U.icon('right', 17) + '</button>' +
        '</div></div>' +
        '<div class="calendar">' +
        '<div class="cal-week">' + U.weekShort.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
        '<div class="cal-grid">' + cells + '</div>' +
        '</div>' +
        '<div class="cal-legend">' +
        '<span><i class="dot-ok"></i>正常</span>' +
        '<span><i class="dot-warn"></i>迟到 / 早退</span>' +
        '<span><i class="dot-bad"></i>缺勤</span>' +
        '<span><i class="dot-info"></i>补卡 / 待审核</span>' +
        '<span><i class="dot-mute"></i>休息</span>' +
        '</div></div>'
      );
    },

    mount: function (root, d, ctx) {
      root.querySelectorAll('[data-month]').forEach(function (b) {
        b.addEventListener('click', function () {
          var delta = Number(b.dataset.month);
          var next = delta === 0 ? U.currentMonth() : U.shiftMonth(d.month, delta);
          FX.app.go('#/e/calendar?month=' + next);
        });
      });

      root.querySelector('[data-act="makeup"]').addEventListener('click', function () {
        FX.empMakeup(ctx);
      });

      root.querySelectorAll('.cal-cell[data-date]').forEach(function (cell) {
        cell.addEventListener('click', function () {
          var date = cell.dataset.date;
          var rec = null;
          d.records.forEach(function (r) {
            if (r.date === date) rec = r;
          });
          openDayDetail(ctx, date, rec);
        });
      });
    },
  };

  /** 日期详情弹窗 */
  function openDayDetail(ctx, date, rec) {
    var s = ctx.settings;
    var kind = U.dayKind(date, s);
    var info = dayInfo(date, rec, s);
    var rows = '';

    if (rec) {
      rows =
        '<div class="stat-line"><span>上班时间</span><b>' + (rec.checkIn || '—') + '</b></div>' +
        '<div class="stat-line"><span>下班时间</span><b>' + (rec.checkOut || '—') + '</b></div>' +
        '<div class="stat-line"><span>工作时长</span><b>' + (rec.workMin ? U.duration(rec.workMin) : '—') + '</b></div>' +
        '<div class="stat-line"><span>迟到 / 早退</span><b>' + (rec.lateMin || 0) + ' / ' + (rec.earlyMin || 0) + ' 分钟</b></div>' +
        '<div class="stat-line"><span>记录来源</span><b>' +
        (rec.source === 'makeup' ? '补卡申请' : rec.source === 'manual' ? '管理员修正' : '自助打卡') + '</b></div>' +
        (rec.makeup
          ? '<div class="stat-line"><span>审核状态</span><b>' +
            (rec.makeup.status === 'pending' ? '待审核' : rec.makeup.status === 'approved' ? '已通过' : '已驳回') +
            '</b></div>' +
            (rec.makeup.reason ? '<p class="tiny muted" style="margin-top:8px">原因：' + U.esc(rec.makeup.reason) + '</p>' : '') +
            (rec.makeup.reviewNote ? '<p class="tiny muted">审核意见：' + U.esc(rec.makeup.reviewNote) + '</p>' : '')
          : '') +
        (rec.note ? '<p class="tiny muted" style="margin-top:8px">备注：' + U.esc(rec.note) + '</p>' : '');
    } else {
      rows = '<div class="empty" style="padding:26px 10px"><b>当日无打卡记录</b><p>' +
        (kind === 'work' ? '工作日未打卡将计为缺勤，可提交补卡申请' : '该日为' + U.dayKindLabel[kind]) +
        '</p></div>';
    }

    var canMakeup = kind === 'work' && !(rec && rec.checkIn && rec.checkOut) && !(rec && rec.makeup && rec.makeup.status === 'pending') && date <= U.today();

    var m = U.modal({
      title: date + ' · ' + U.weekNames[U.weekdayOf(date)],
      body:
        '<div class="row between" style="margin-bottom:10px">' +
        '<span class="tiny muted">' + U.dayKindLabel[kind] + '</span>' +
        U.badge(info.key === 'future' ? 'rest' : info.key, info.key === 'future' ? '未到日期' : info.label) +
        '</div>' + rows,
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>关闭</button>' +
        (canMakeup ? '<button type="button" class="btn" data-makeup>申请补卡</button>' : ''),
    });

    var mk = m.$('[data-makeup]');
    if (mk)
      mk.addEventListener('click', function () {
        m.close();
        FX.empMakeup(ctx, date);
      });
  }

  /* ================================================================== *
   * 3. 打卡记录
   * ================================================================== */

  V.empRecords = {
    title: '打卡记录',

    load: function (ctx) {
      var month = ctx.query.month || U.currentMonth();
      return FX.api.attendance.monthOf(ctx.user.id, month).then(function (records) {
        var calc = FX.payroll.compute(ctx.user, records || [], ctx.settings, month);
        return { records: records || [], month: month, calc: calc };
      });
    },

    html: function (d, ctx) {
      var c = d.calc;
      return (
        '<div class="page-head"><div><h1>打卡记录</h1>' +
        '<p class="sub">按月查看每日上下班时间、工时与考勤状态</p></div>' +
        '<div class="head-actions">' +
        '<input class="input" type="month" id="monthPicker" value="' + d.month + '" max="' + U.currentMonth() + '" style="width:auto" />' +
        '<button class="btn btn-ghost" data-act="export">' + U.icon('download', 15) + '导出</button>' +
        '</div></div>' +

        '<div class="grid grid-4" style="margin-bottom:16px">' +
        kpi('出勤天数', c.presentDays + '<small>天</small>', '应出勤 ' + c.requiredDays + ' 天', 'calendar', '') +
        kpi('正常工时', U.num(c.normalHours, 1) + '<small>h</small>', '标准 ' + ctx.settings.standardHours + ' h/天', 'timer', 'green') +
        kpi('加班工时', U.num(c.otHours, 1) + '<small>h</small>', '平日 ' + U.num(c.otWeekdayHours, 1) + ' / 周末 ' + U.num(c.otWeekendHours, 1), 'clock', 'orange') +
        kpi('异常次数', c.lateCount + c.earlyCount + c.absentDays + '<small>次</small>', '迟到 ' + c.lateCount + ' · 早退 ' + c.earlyCount + ' · 缺勤 ' + c.absentDays, 'alert', 'red') +
        '</div>' +

        '<div class="card flush">' +
        '<div class="card-head" style="padding:18px 20px 12px;margin:0">' +
        '<h2>' + U.icon('list', 16) + U.monthLabel(d.month) + ' 明细</h2>' +
        '<span class="hint">共 ' + d.records.length + ' 条记录</span></div>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
        '<th>日期</th><th>上班</th><th>下班</th><th>工时</th><th>加班</th><th>状态</th><th>备注</th>' +
        '</tr></thead><tbody>' + recordRows(d.records, false, ctx.settings) + '</tbody></table></div>' +
        '<div class="table-foot"><span>迟到 ' + c.lateMin + ' 分钟 · 早退 ' + c.earlyMin +
        ' 分钟，合计扣款 ' + U.money(c.lateDeduct + c.earlyDeduct) + '</span>' +
        '<span class="tiny">数据每月自动归档，如需修正请联系管理员</span></div>' +
        '</div>'
      );
    },

    mount: function (root, d, ctx) {
      root.querySelector('#monthPicker').addEventListener('change', function (e) {
        if (!e.target.value) return;
        FX.app.go('#/e/records?month=' + e.target.value);
      });
      root.querySelector('[data-act="export"]').addEventListener('click', function () {
        var rows = [['日期', '星期', '上班', '下班', '工时(小时)', '加班(小时)', '状态', '备注']];
        d.records.forEach(function (r) {
          rows.push([
            r.date,
            U.weekNames[U.weekdayOf(r.date)],
            r.checkIn || '',
            r.checkOut || '',
            U.hours(r.workMin),
            U.hours(overtimeOf(r, ctx.settings)),
            r.makeup && r.makeup.status === 'pending' ? '待审核' : U.statusMeta[r.status] ? U.statusMeta[r.status].label : r.status,
            r.note || '',
          ]);
        });
        U.csv(ctx.user.name + '_打卡记录_' + d.month, rows);
        U.toast('已导出打卡记录', 'success');
      });
    },
  };

  function kpi(label, value, sub, ico, color) {
    return (
      '<div class="kpi"><div class="kpi-top"><span class="kpi-label">' + label + '</span>' +
      '<span class="kpi-ico ' + (color || '') + '">' + U.icon(ico, 16) + '</span></div>' +
      '<div class="kpi-value">' + value + '</div>' +
      '<div class="kpi-sub">' + sub + '</div></div>'
    );
  }
  FX.kpi = kpi;

  /* ================================================================== *
   * 4. 工资条
   * ================================================================== */

  V.empPayroll = {
    title: '我的工资',

    load: function (ctx) {
      var month = ctx.query.month || U.currentMonth();
      return Promise.all([
        FX.api.attendance.monthOf(ctx.user.id, month),
        FX.api.payroll.get(ctx.user.id, month),
      ]).then(function (res) {
        var calc = FX.payroll.compute(ctx.user, res[0] || [], ctx.settings, month);
        return { month: month, calc: calc, official: res[1], records: res[0] || [] };
      });
    },

    html: function (d, ctx) {
      var p = d.official || d.calc;
      var isOfficial = !!d.official;
      var s = ctx.settings;

      var lines = '';
      var display = [
        { l: p.salaryType === 'monthly' ? '基本工资（按出勤折算）' : '计时工资', d: p.salaryType === 'monthly' ? '底薪 ' + U.money(p.baseSalary) + ' × 出勤 ' + p.presentDays + '/' + p.requiredDays + ' 天' : '时薪 ' + U.money(p.hourlyRate) + ' × ' + U.num(p.normalHours, 1) + ' 工时', a: p.basePay },
        { l: '加班费', d: '平日 ' + U.num(p.otWeekdayHours, 1) + 'h · 周末 ' + U.num(p.otWeekendHours, 1) + 'h · 节假日 ' + U.num(p.otHolidayHours, 1) + 'h', a: p.otPay },
        { l: '全勤奖', d: p.fullAttendanceBonus > 0 ? '本月无迟到早退缺勤' : '未满足全勤条件', a: p.fullAttendanceBonus },
        { l: '迟到扣款', d: p.lateMin + ' 分钟 × ' + U.money(s.lateDeductPerMin) + '/分钟', a: -p.lateDeduct },
        { l: '早退扣款', d: p.earlyMin + ' 分钟 × ' + U.money(s.earlyDeductPerMin) + '/分钟', a: -p.earlyDeduct },
        { l: '缺勤扣款', d: p.absentDays + ' 天 × 日工资 × ' + s.absentDeductDays, a: -p.absentDeduct },
      ];
      display.forEach(function (it) {
        if (it.a === 0) return;
        lines +=
          '<div class="pline"><div class="l">' + it.l + '<span>' + it.d + '</span></div>' +
          '<div class="a ' + (it.a > 0 ? 'plus' : 'minus') + '">' +
          (it.a > 0 ? '+' : '−') + U.money(Math.abs(it.a)) + '</div></div>';
      });
      if (!lines) lines = '<div class="empty" style="padding:24px"><b>本月暂无薪资数据</b><p>完成打卡后工资将自动测算</p></div>';

      return (
        '<div class="page-head"><div><h1>我的工资</h1>' +
        '<p class="sub">工资按月生成，出勤数据实时同步，最终金额以管理员核定为准</p></div>' +
        '<div class="head-actions">' +
        '<input class="input" type="month" id="monthPicker" value="' + d.month + '" max="' + U.currentMonth() + '" style="width:auto" />' +
        '<button class="btn btn-ghost" data-act="export">' + U.icon('download', 15) + '导出工资条</button>' +
        '</div></div>' +

        '<div class="grid grid-2" style="align-items:start">' +
        '<div class="payslip">' +
        '<div class="payslip-hero">' +
        '<div><div class="label">' + U.monthLabel(d.month) + ' 实发工资</div>' +
        '<div class="amount">' + U.money(p.netPay) + '</div>' +
        '<div class="label" style="margin-top:4px">' + (isOfficial ? '已核定工资单' : '系统测算（未核定）') + '</div></div>' +
        '<div class="aside">' + U.esc(ctx.user.name) + ' · ' + U.esc(ctx.user.department || '-') +
        '<br/>' + (p.salaryType === 'monthly' ? '月薪制' : '时薪制') +
        '<br/>' + (isOfficial ? '生成于 ' + (p.generatedAt || '').slice(0, 10) : '实时测算') + '</div>' +
        '</div>' +
        '<div class="payslip-body">' + lines +
        '<div class="pline total"><div class="l"><b>应发合计</b></div><div class="a">' + U.money(p.grossPay) + '</div></div>' +
        '<div class="pline"><div class="l muted">扣款合计</div><div class="a minus">-' + U.money(p.deductions) + '</div></div>' +
        '<div class="pline total"><div class="l"><b>实发工资</b></div>' +
        '<div class="a" style="color:#1d4ed8;font-size:19px">' + U.money(p.netPay) + '</div></div>' +
        '</div>' +
        '<div class="payslip-stats">' +
        '<div><span>出勤天数</span><b>' + p.presentDays + '</b></div>' +
        '<div><span>正常工时</span><b>' + U.num(p.normalHours, 1) + '</b></div>' +
        '<div><span>加班工时</span><b>' + U.num(p.otHours, 1) + '</b></div>' +
        '<div><span>异常次数</span><b>' + (p.lateCount + p.earlyCount + p.absentDays) + '</b></div>' +
        '</div>' +
        '</div>' +

        '<div class="stack">' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('info', 16) + '薪酬参数</h2></div>' +
        '<div class="stat-line"><span>计薪方式</span><b>' + (p.salaryType === 'monthly' ? '月薪制' : '时薪制') + '</b></div>' +
        '<div class="stat-line"><span>底薪</span><b>' + U.money(p.baseSalary) + '</b></div>' +
        '<div class="stat-line"><span>时薪</span><b>' + (p.hourlyRate ? U.money(p.hourlyRate) : '未设置') + '</b></div>' +
        '<div class="stat-line"><span>加班基数</span><b>' + U.money(p.otBase) + ' / 小时</b></div>' +
        '<div class="stat-line"><span>加班倍率</span><b>' + s.overtimeWeekday + ' / ' + s.overtimeWeekend + ' / ' + s.overtimeHoliday + '</b></div>' +
        '<div class="stat-line"><span>全勤奖</span><b>' + U.money(s.fullAttendanceBonus) + '</b></div>' +
        '<p class="tiny muted" style="margin-top:10px">如需调整底薪 / 时薪，请联系管理员在「员工管理」中修改。</p>' +
        '</div>' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('clipboard', 16) + '考勤构成</h2></div>' +
        '<div class="stat-line"><span>应出勤</span><b>' + p.requiredDays + ' 天</b></div>' +
        '<div class="stat-line"><span>实际出勤</span><b>' + p.presentDays + ' 天' + (p.makeupDays ? '（含补卡 ' + p.makeupDays + '）' : '') + '</b></div>' +
        '<div class="stat-line"><span>缺勤</span><b>' + p.absentDays + ' 天</b></div>' +
        '<div class="stat-line"><span>迟到 / 早退</span><b>' + p.lateCount + ' 次 / ' + p.earlyCount + ' 次</b></div>' +
        '<div class="stat-line"><span>旷工 / 缺卡</span><b>' + p.incompleteDays + ' 天</b></div>' +
        '</div>' +
        (isOfficial
          ? '<div class="notice">' + U.icon('check', 16) + '<div>该月工资单已由管理员核定，如有疑问请在一个月内提出申诉。</div></div>'
          : '<div class="notice warn">' + U.icon('info', 16) + '<div>当前为系统实时测算结果，管理员批量生成工资单后将显示核定金额。</div></div>') +
        '</div></div>'
      );
    },

    mount: function (root, d, ctx) {
      root.querySelector('#monthPicker').addEventListener('change', function (e) {
        if (!e.target.value) return;
        FX.app.go('#/e/payroll?month=' + e.target.value);
      });
      root.querySelector('[data-act="export"]').addEventListener('click', function () {
        var p = d.official || d.calc;
        var rows = [
          ['梵欣考勤 · 工资条'],
          ['姓名', ctx.user.name, '部门', ctx.user.department, '月份', d.month],
          ['计薪方式', p.salaryType === 'monthly' ? '月薪制' : '时薪制', '底薪', p.baseSalary, '时薪', p.hourlyRate],
          ['应出勤(天)', p.requiredDays, '实际出勤(天)', p.presentDays, '缺勤(天)', p.absentDays],
          ['正常工时(h)', p.normalHours, '加班工时(h)', p.otHours, '迟到次数', p.lateCount],
          [],
          ['项目', '金额(元)'],
        ];
        p.lines.forEach(function (l) {
          rows.push([l.label, l.amount]);
        });
        rows.push(['应发合计', p.grossPay]);
        rows.push(['扣款合计', -p.deductions]);
        rows.push(['实发工资', p.netPay]);
        U.csv(ctx.user.name + '_工资条_' + d.month, rows);
        U.toast('工资条已导出', 'success');
      });
    },
  };

  /* ================================================================== *
   * 5. 个人中心
   * ================================================================== */

  V.empProfile = {
    title: '个人中心',

    load: function (ctx) {
      var cur = U.currentMonth();
      var prev = U.shiftMonth(cur, -1);
      return Promise.all([
        FX.api.attendance.stats(ctx.user.id, cur),
        FX.api.attendance.stats(ctx.user.id, prev),
      ]).then(function (res) {
        return { cur: res[0], prev: res[1], curMonth: cur, prevMonth: prev };
      });
    },

    html: function (d, ctx) {
      var u = ctx.user;
      var s = ctx.settings;
      function statBlock(title, st) {
        return (
          '<div class="card">' +
          '<div class="card-head"><h3>' + title + '</h3></div>' +
          '<div class="stat-line"><span>出勤天数</span><b>' + st.present + ' 天</b></div>' +
          '<div class="stat-line"><span>正常工时</span><b>' + U.num(U.hours(st.workMin), 1) + ' h</b></div>' +
          '<div class="stat-line"><span>加班工时</span><b>' + U.num(U.hours(st.otWeekdayMin + st.otWeekendMin + st.otHolidayMin), 1) + ' h</b></div>' +
          '<div class="stat-line"><span>迟到 / 早退</span><b>' + st.late + ' / ' + st.early + ' 次</b></div>' +
          '<div class="stat-line"><span>待审补卡</span><b>' + st.pendingMakeup + ' 条</b></div>' +
          '</div>'
        );
      }

      return (
        '<div class="page-head"><div><h1>个人中心</h1>' +
        '<p class="sub">维护个人资料与登录密码，查看考勤统计</p></div></div>' +

        '<div class="grid grid-3" style="align-items:start">' +
        '<div class="card" style="text-align:center">' +
        '<div class="avatar lg" style="margin:6px auto 12px">' + U.esc((u.name || '?').slice(0, 1)) + '</div>' +
        '<h2 style="font-size:18px">' + U.esc(u.name) + '</h2>' +
        '<p class="tiny muted" style="margin-top:2px">' + U.esc(u.position || '员工') + ' · ' + U.esc(u.department || '-') + '</p>' +
        '<div style="margin:12px 0"><span class="badge badge-role">' +
        (u.salaryType === 'monthly' ? '月薪制' : '时薪制') + '</span></div>' +
        '<div class="divider"></div>' +
        '<div class="stat-line"><span>登录账号</span><b>' + U.esc(u.username) + '</b></div>' +
        '<div class="stat-line"><span>入职时间</span><b>' + U.esc(u.hireDate || '-') + '</b></div>' +
        '<div class="stat-line"><span>底薪</span><b>' + U.money(u.baseSalary) + '</b></div>' +
        '<div class="stat-line"><span>时薪</span><b>' + (u.hourlyRate ? U.money(u.hourlyRate) : '—') + '</b></div>' +
        '<div class="stat-line"><span>上下班</span><b>' + s.workStart + ' - ' + s.workEnd + '</b></div>' +
        '</div>' +

        '<div class="stack span-2">' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('user', 16) + '基本资料</h2></div>' +
        '<form id="profileForm">' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">姓名</span><input class="input" name="name" value="' + U.esc(u.name) + '" /></label>' +
        '<label class="field"><span class="field-label">岗位</span><input class="input" name="position" value="' + U.esc(u.position || '') + '" /></label>' +
        '<label class="field"><span class="field-label">手机号</span><input class="input" name="phone" value="' + U.esc(u.phone || '') + '" /></label>' +
        '<label class="field"><span class="field-label">邮箱</span><input class="input" name="email" value="' + U.esc(u.email || '') + '" /></label>' +
        '<label class="field"><span class="field-label">部门</span><input class="input" value="' + U.esc(u.department || '') + '" disabled /></label>' +
        '<label class="field"><span class="field-label">入职时间</span><input class="input" value="' + U.esc(u.hireDate || '') + '" disabled /></label>' +
        '</div>' +
        '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
        '<button class="btn" type="submit">保存资料</button></div>' +
        '</form></div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('lock', 16) + '修改密码</h2></div>' +
        '<form id="pwdForm">' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">原密码</span><input class="input" type="password" name="oldPwd" autocomplete="current-password" /></label>' +
        '<label class="field"><span class="field-label">新密码</span><input class="input" type="password" name="newPwd" autocomplete="new-password" placeholder="至少 6 位" /></label>' +
        '<label class="field"><span class="field-label">确认新密码</span><input class="input" type="password" name="newPwd2" autocomplete="new-password" /></label>' +
        '</div>' +
        '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
        '<button class="btn btn-ghost" type="submit">更新密码</button></div>' +
        '</form></div>' +

        '<div class="grid grid-2">' +
        statBlock(U.monthLabel(d.curMonth), d.cur) +
        statBlock(U.monthLabel(d.prevMonth), d.prev) +
        '</div>' +
        '</div></div>'
      );
    },

    mount: function (root, d, ctx) {
      var form = root.querySelector('#profileForm');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = form.querySelector('button[type=submit]');
        btn.disabled = true;
        FX.api.auth
          .updateProfile({
            name: form.elements.name.value,
            position: form.elements.position.value,
            phone: form.elements.phone.value,
            email: form.elements.email.value,
          })
          .then(function (u) {
            U.toast('资料已更新', 'success');
            FX.app.setUser(u);
            FX.app.refresh();
          })
          .catch(function (err) {
            U.toast(err.message, 'error');
          })
          .then(function () {
            btn.disabled = false;
          });
      });

      var pwd = root.querySelector('#pwdForm');
      pwd.addEventListener('submit', function (e) {
        e.preventDefault();
        if (pwd.elements.newPwd.value !== pwd.elements.newPwd2.value) {
          U.toast('两次输入的新密码不一致', 'error');
          return;
        }
        var btn = pwd.querySelector('button[type=submit]');
        btn.disabled = true;
        FX.api.auth
          .changePassword(pwd.elements.oldPwd.value, pwd.elements.newPwd.value)
          .then(function () {
            U.toast('密码已更新，请牢记新密码', 'success');
            pwd.reset();
          })
          .catch(function (err) {
            U.toast(err.message, 'error');
          })
          .then(function () {
            btn.disabled = false;
          });
      });
    },
  };
})();
