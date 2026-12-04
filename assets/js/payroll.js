/**
 * payroll.js —— 工资核算引擎
 *
 * 计薪口径（可在「系统设置」中调整参数）：
 *   · 月薪制（salaryType = monthly）
 *       出勤工资 = 底薪 × min(1, 实际出勤天数 / 应出勤天数)
 *       加班基数 = 时薪 > 0 ? 时薪 : 底薪 / (月计薪天数 × 标准工时)
 *   · 时薪制（salaryType = hourly）
 *       出勤工资 = 时薪 × 正常工时
 *       加班基数 = 时薪
 *   加班费 = 加班基数 × (工作日加班时数 × 1.5 + 周末加班时数 × 2 + 节假日加班时数 × 3)
 *   全勤奖 = 当月无迟到、无早退、无缺勤且出勤满应出勤天数
 *   扣款   = 迟到分钟 × 每分钟扣款 + 早退分钟 × 每分钟扣款 + 缺勤天数 × 日工资 × 倍数
 *   实发   = 应发 - 扣款
 *
 * 说明：
 *   1. 工作日超出标准工时的部分计为「工作日加班」，按 1.5 倍计；
 *      周末/法定节假日出勤全部计入对应倍率的加班。
 *   2. 当月（未结束）只统计到今天，应出勤天数同步截断，避免出现「未到月末就扣缺勤」。
 *   3. 补卡记录必须审核通过才计入；待审核 / 已驳回不计发工资。
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;

  /**
   * @param {object} user 员工
   * @param {Array}  records 该员工该月考勤记录
   * @param {object} settings 系统设置
   * @param {string} month 'YYYY-MM'
   * @returns {object} 工资明细
   */
  function compute(user, records, settings, month) {
    var s = settings;
    var stdMin = Number(s.standardHours || 8) * 60;
    var dim = U.daysInMonth(month);
    var todayStr = U.today();
    var isCurrent = month === todayStr.slice(0, 7);
    var isFuture = month > todayStr.slice(0, 7);
    var todayDay = isCurrent ? Number(todayStr.slice(8, 10)) : dim;

    var recMap = {};
    (records || []).forEach(function (r) {
      recMap[r.date] = r;
    });

    var stats = {
      requiredDays: 0,
      presentDays: 0,
      absentDays: 0,
      incompleteDays: 0,
      lateCount: 0,
      earlyCount: 0,
      lateMin: 0,
      earlyMin: 0,
      normalMin: 0,
      otWeekdayMin: 0,
      otWeekendMin: 0,
      otHolidayMin: 0,
      makeupDays: 0,
      weekendWorkDays: 0,
    };

    for (var d = 1; d <= dim; d++) {
      var dateStr = month + '-' + U.pad(d);
      if (isFuture) break;
      if (isCurrent && d > todayDay) break;
      // 入职之前的日期不计入出勤与缺勤
      if (user.hireDate && dateStr < user.hireDate) continue;

      var kind = U.dayKind(dateStr, s);
      var rec = recMap[dateStr];
      var effective = FX.store.isEffective(rec);
      var hasMakeupPending = rec && rec.makeup && rec.makeup.status === 'pending';

      if (kind === 'work') {
        stats.requiredDays++;
        if (effective) {
          stats.presentDays++;
          if (rec.source === 'makeup') stats.makeupDays++;
          var normal = Math.min(rec.workMin, stdMin);
          stats.normalMin += normal;
          if (rec.workMin > stdMin) stats.otWeekdayMin += rec.workMin - stdMin;
          if (rec.lateMin > 0) {
            stats.lateCount++;
            stats.lateMin += rec.lateMin;
          }
          if (rec.earlyMin > 0) {
            stats.earlyCount++;
            stats.earlyMin += rec.earlyMin;
          }
        } else if (hasMakeupPending) {
          // 待审核：既不计出勤，也不计缺勤（避免误扣）
        } else if (rec && rec.checkIn && !rec.checkOut && dateStr === todayStr) {
          // 今天已上班未下班，属于进行中，不计缺勤
        } else if (rec && (rec.checkIn || rec.checkOut) && !rec.checkOut) {
          stats.incompleteDays++;
          stats.absentDays++;
        } else {
          stats.absentDays++;
        }
      } else if (effective) {
        if (kind === 'weekend') {
          stats.otWeekendMin += rec.workMin;
          stats.weekendWorkDays++;
        } else {
          stats.otHolidayMin += rec.workMin;
        }
      }
    }

    /* ---------------- 金额计算 ---------------- */
    var monthlyDays = Number(s.monthlyDays || 21.75);
    var isMonthly = user.salaryType !== 'hourly';
    var base = Number(user.baseSalary) || 0;
    var rate = Number(user.hourlyRate) || 0;
    var otBase = isMonthly ? (rate > 0 ? rate : base / (monthlyDays * Number(s.standardHours || 8))) : rate;

    var basePay = 0;
    var hourPay = 0;
    if (isMonthly) {
      var ratio = stats.requiredDays ? Math.min(1, stats.presentDays / stats.requiredDays) : 0;
      basePay = U.round2(base * ratio);
    } else {
      hourPay = U.round2(rate * (stats.normalMin / 60));
    }

    var otPay = U.round2(
      otBase *
        ((stats.otWeekdayMin / 60) * Number(s.overtimeWeekday || 1.5) +
          (stats.otWeekendMin / 60) * Number(s.overtimeWeekend || 2) +
          (stats.otHolidayMin / 60) * Number(s.overtimeHoliday || 3))
    );

    var fullBonus =
      stats.requiredDays > 0 &&
      stats.lateMin === 0 &&
      stats.earlyMin === 0 &&
      stats.absentDays === 0 &&
      stats.presentDays >= stats.requiredDays
        ? Number(s.fullAttendanceBonus) || 0
        : 0;

    var lateDeduct = U.round2(stats.lateMin * Number(s.lateDeductPerMin || 0));
    var earlyDeduct = U.round2(stats.earlyMin * Number(s.earlyDeductPerMin || 0));
    var dayWage = isMonthly
      ? base / monthlyDays
      : rate * Number(s.standardHours || 8);
    var absentDeduct = U.round2(
      dayWage * stats.absentDays * Number(s.absentDeductDays === undefined ? 1 : s.absentDeductDays)
    );

    var gross = U.round2(basePay + hourPay + otPay + fullBonus);
    var deduct = U.round2(lateDeduct + earlyDeduct + absentDeduct);
    // 扣款不超过应发，避免出现负数工资
    if (deduct > gross) {
      absentDeduct = Math.max(0, U.round2(gross - lateDeduct - earlyDeduct));
      deduct = U.round2(lateDeduct + earlyDeduct + absentDeduct);
    }
    var net = U.round2(gross - deduct);

    var lines = [
      { label: isMonthly ? '基本工资（按出勤折算）' : '计时工资', amount: isMonthly ? basePay : hourPay, type: 'add' },
      { label: '加班费', amount: otPay, type: 'add' },
      { label: '全勤奖', amount: fullBonus, type: 'add' },
      { label: '迟到扣款', amount: -lateDeduct, type: 'sub' },
      { label: '早退扣款', amount: -earlyDeduct, type: 'sub' },
      { label: '缺勤扣款', amount: -absentDeduct, type: 'sub' },
    ];

    return {
      userId: user.id,
      userName: user.name,
      month: month,
      department: user.department,
      salaryType: isMonthly ? 'monthly' : 'hourly',
      baseSalary: base,
      hourlyRate: rate,
      otBase: U.round2(otBase),
      requiredDays: stats.requiredDays,
      presentDays: stats.presentDays,
      absentDays: stats.absentDays,
      incompleteDays: stats.incompleteDays,
      makeupDays: stats.makeupDays,
      lateCount: stats.lateCount,
      earlyCount: stats.earlyCount,
      lateMin: stats.lateMin,
      earlyMin: stats.earlyMin,
      normalHours: U.hours(stats.normalMin),
      otWeekdayHours: U.hours(stats.otWeekdayMin),
      otWeekendHours: U.hours(stats.otWeekendMin),
      otHolidayHours: U.hours(stats.otHolidayMin),
      otHours: U.hours(stats.otWeekdayMin + stats.otWeekendMin + stats.otHolidayMin),
      basePay: basePay,
      hourPay: hourPay,
      otPay: otPay,
      fullAttendanceBonus: U.round2(fullBonus),
      lateDeduct: lateDeduct,
      earlyDeduct: earlyDeduct,
      absentDeduct: absentDeduct,
      grossPay: gross,
      deductions: deduct,
      netPay: net,
      lines: lines,
    };
  }

  FX.payroll = { compute: compute };
})();
