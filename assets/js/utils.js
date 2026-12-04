/**
 * utils.js —— 通用工具库
 * 包含：日期/时间计算、金额格式化、HTML 转义、图标、Toast、Modal、CSV 导出
 * 全局命名空间：window.FX.utils
 */
(function () {
  'use strict';

  var FX = (window.FX = window.FX || {});
  var U = (FX.utils = {});

  /* ------------------------------------------------------------------ *
   * 1. 基础格式
   * ------------------------------------------------------------------ */

  U.pad = function (n) {
    return String(n).padStart(2, '0');
  };

  /** Date -> 'YYYY-MM-DD' */
  U.dateStr = function (d) {
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  };

  /** Date -> 'YYYY-MM' */
  U.monthStr = function (d) {
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1);
  };

  U.today = function () {
    return U.dateStr(new Date());
  };

  U.currentMonth = function () {
    return U.monthStr(new Date());
  };

  /** 'YYYY-MM-DD' -> Date（本地时区零点，避免 new Date('YYYY-MM-DD') 的 UTC 偏移） */
  U.parseDate = function (s) {
    var p = String(s).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  };

  /** 某月天数 */
  U.daysInMonth = function (month) {
    var p = month.split('-').map(Number);
    return new Date(p[0], p[1], 0).getDate();
  };

  /** 某月 1 号是星期几（0=周日） */
  U.firstWeekday = function (month) {
    var p = month.split('-').map(Number);
    return new Date(p[0], p[1] - 1, 1).getDay();
  };

  /** 月份增减，返回 'YYYY-MM' */
  U.shiftMonth = function (month, delta) {
    var p = month.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1 + delta, 1);
    return U.monthStr(d);
  };

  /** 'YYYY-MM' -> '2026 年 12 月' */
  U.monthLabel = function (month) {
    var p = month.split('-');
    return p[0] + ' 年 ' + Number(p[1]) + ' 月';
  };

  U.weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  U.weekShort = ['日', '一', '二', '三', '四', '五', '六'];

  U.weekdayOf = function (dateStr) {
    return U.parseDate(dateStr).getDay();
  };

  /** 'HH:mm' -> 分钟数 */
  U.toMinutes = function (t) {
    if (!t) return 0;
    var p = String(t).split(':');
    return Number(p[0]) * 60 + Number(p[1] || 0);
  };

  /** 分钟数 -> 'HH:mm' */
  U.toTime = function (mins) {
    mins = Math.max(0, Math.round(mins));
    return U.pad(Math.floor(mins / 60) % 24) + ':' + U.pad(mins % 60);
  };

  /** 分钟 -> '8 小时 30 分' */
  U.duration = function (mins) {
    mins = Math.max(0, Math.round(mins || 0));
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    if (!h) return m + ' 分';
    return h + ' 小时' + (m ? ' ' + m + ' 分' : '');
  };

  /** 分钟 -> 8.5（小时，保留 2 位） */
  U.hours = function (mins) {
    return Math.round(((mins || 0) / 60) * 100) / 100;
  };

  /* ------------------------------------------------------------------ *
   * 2. 金额
   * ------------------------------------------------------------------ */

  U.round2 = function (n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  };

  U.money = function (n) {
    var v = U.round2(n);
    return (
      '¥' +
      v.toLocaleString('zh-CN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  };

  U.moneyShort = function (n) {
    var v = U.round2(n);
    if (Math.abs(v) >= 10000) return '¥' + (v / 10000).toFixed(2) + ' 万';
    return U.money(v);
  };

  U.num = function (n, d) {
    if (d === undefined) d = 2;
    return (Number(n) || 0).toFixed(d);
  };

  /* ------------------------------------------------------------------ *
   * 3. 杂项
   * ------------------------------------------------------------------ */

  U.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  U.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  /** 字符串哈希（仅用于本地演示的密码摘要，非安全加密） */
  U.hash = function (str) {
    var h = 5381;
    var s = 'fx::' + String(str);
    for (var i = 0; i < s.length; i++) {
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    }
    return 'h' + h.toString(16);
  };

  U.clamp = function (n, min, max) {
    return Math.min(max, Math.max(min, n));
  };

  U.debounce = function (fn, wait) {
    var t = null;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(t);
      t = setTimeout(function () {
        fn.apply(self, args);
      }, wait || 200);
    };
  };

  /** 判断某个日期是工作日 / 周末 / 法定节假日（结合自定义节假日配置） */
  U.dayKind = function (dateStr, settings) {
    var holidays = (settings && settings.holidays) || [];
    for (var i = 0; i < holidays.length; i++) {
      if (holidays[i].date === dateStr) return holidays[i].type === 'workday' ? 'work' : 'holiday';
    }
    var wd = U.weekdayOf(dateStr);
    return wd === 0 || wd === 6 ? 'weekend' : 'work';
  };

  U.dayKindLabel = { work: '工作日', weekend: '周末', holiday: '法定节假日' };

  /* ------------------------------------------------------------------ *
   * 4. 图标（内联 SVG，无 emoji、无外部依赖）
   * ------------------------------------------------------------------ */

  var PATHS = {
    home: '<path d="M3 10.6 12 3.2l9 7.4V20a1 1 0 0 1-1 1h-5v-6.4H9V21H4a1 1 0 0 1-1-1z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.2V12l3.4 2.1"/>',
    calendar:
      '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3.2v3.6M16 3.2v3.6"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.6 6h.01M3.6 12h.01M3.6 18h.01"/>',
    wallet:
      '<rect x="2.5" y="6" width="19" height="13" rx="3"/><path d="M2.5 10.5h19M16 15h1.8"/>',
    user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.6 20.6a7.6 7.6 0 0 1 14.8 0"/>',
    users:
      '<circle cx="9.2" cy="8" r="3.4"/><path d="M2.6 20.4a6.6 6.6 0 0 1 13.2 0"/><path d="M15.8 5.2a3.4 3.4 0 0 1 0 6.6M17.4 20.4a6.7 6.7 0 0 0-1.6-4.4"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8.2 17v-5M12.6 17V7.6M17 17v-3.4"/>',
    settings:
      '<path d="M3.5 7.5h8M16 7.5h4.5M3.5 16.5h4M11.5 16.5h9"/><circle cx="13.6" cy="7.5" r="2.1"/><circle cx="8.6" cy="16.5" r="2.1"/>',
    logout:
      '<path d="M14 3.8h4.2a2 2 0 0 1 2 2v12.4a2 2 0 0 1-2 2H14"/><path d="M10.2 8 6 12l4.2 4M6 12h8.6"/>',
    check: '<path d="m4.6 12.6 4.9 4.9L19.4 6.6"/>',
    x: '<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    edit: '<path d="M4 20h4.3L20 8.3 15.7 4 4 15.7z"/><path d="M14.4 5.3 18.7 9.6"/>',
    trash: '<path d="M4 7h16M9.2 7V4.8h5.6V7M6.2 7l1 13h9.6l1-13"/><path d="M10.2 11v5M13.8 11v5"/>',
    download: '<path d="M12 3.8v10.8m0 0 4-4m-4 4-4-4"/><path d="M4 19.4h16"/>',
    search: '<circle cx="11" cy="11" r="6.6"/><path d="m15.8 15.8 4.6 4.6"/>',
    left: '<path d="m14.4 5.6-6.4 6.4 6.4 6.4"/>',
    right: '<path d="m9.6 5.6 6.4 6.4-6.4 6.4"/>',
    down: '<path d="m5.6 9.4 6.4 6.4 6.4-6.4"/>',
    alert: '<path d="M12 3.6 2.8 20.2h18.4z"/><path d="M12 9.8v4.4M12 17.4h.01"/>',
    shield: '<path d="M12 3 5 6v6c0 4.2 2.9 7.6 7 9 4.1-1.4 7-4.8 7-9V6z"/><path d="m9 12 2.2 2.2L15.6 9.8"/>',
    lock: '<rect x="5" y="10.4" width="14" height="10.2" rx="2.6"/><path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4"/>',
    phone:
      '<path d="M7 3.4h10a1.6 1.6 0 0 1 1.6 1.6v14a1.6 1.6 0 0 1-1.6 1.6H7A1.6 1.6 0 0 1 5.4 19V5A1.6 1.6 0 0 1 7 3.4z"/><path d="M10.4 17.4h3.2"/>',
    mail: '<rect x="3" y="5.4" width="18" height="13.2" rx="2.6"/><path d="m4.2 7.2 7.8 5.8 7.8-5.8"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4.2v4.2h-4.2"/>',
    building:
      '<rect x="4" y="3.4" width="16" height="17.2" rx="2"/><path d="M8.4 7.8h2.2M13.4 7.8h2.2M8.4 12h2.2M13.4 12h2.2M10.4 20.6v-4.2h3.2v4.2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.4v2.2M12 19.4v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.4 12h2.2M19.4 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/>',
    moon: '<path d="M20 14.6A8.6 8.6 0 0 1 9.4 4 8.6 8.6 0 1 0 20 14.6z"/>',
    award: '<circle cx="12" cy="9" r="4.8"/><path d="m8.6 13.4-1 7.2 4.4-2.5 4.4 2.5-1-7.2"/>',
    banknote:
      '<rect x="2.4" y="6.4" width="19.2" height="11.2" rx="2.6"/><circle cx="12" cy="12" r="2.4"/><path d="M6 12h.01M18 12h.01"/>',
    clipboard:
      '<rect x="5" y="4.4" width="14" height="16.2" rx="2.2"/><path d="M9 4.4V3.2h6v1.2M9 10h6M9 14h4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 10.8v5.6M12 7.8h.01"/>',
    filter: '<path d="M4 6h16l-6 7.2v6l-4 2.2v-8.2z"/>',
    bell: '<path d="M6 10.2a6 6 0 0 1 12 0c0 4 1.6 5.6 2 6.2H4c.4-.6 2-2.2 2-6.2z"/><path d="M10 19.2a2 2 0 0 0 4 0"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    target: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1"/>',
    timer: '<circle cx="12" cy="13.6" r="7"/><path d="M12 10.6v3.2l2 1.3M9 2.6h6"/>',
    key: '<circle cx="8" cy="11.8" r="3.4"/><path d="M11.4 11.8H21M18 11.8v3.2M15 11.8v2.2"/>',
    file: '<path d="M13.4 3.4H7a2 2 0 0 0-2 2v13.2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M13.4 3.4V9H19M8.6 13h6.4M8.6 16.6h4.4"/>',
    coffee: '<path d="M4 8.4h12.6v6a4.8 4.8 0 0 1-4.8 4.8H8.8A4.8 4.8 0 0 1 4 14.4z"/><path d="M16.6 9.4h2a2.2 2.2 0 0 1 0 4.4h-2"/><path d="M4 21h12.6"/>',
    arrowUp: '<path d="M12 19.4V4.8m0 0 5.6 5.6M12 4.8 6.4 10.4"/>',
    arrowDown: '<path d="M12 4.6v14.6m0 0 5.6-5.6M12 19.2 6.4 13.6"/>',
  };

  /**
   * 生成内联 SVG 图标
   * @param {string} name 图标名
   * @param {number} size 尺寸（px）
   * @param {string} cls  额外 class
   */
  U.icon = function (name, size, cls) {
    var body = PATHS[name] || PATHS.info;
    return (
      '<svg class="ic ' +
      (cls || '') +
      '" width="' +
      (size || 18) +
      '" height="' +
      (size || 18) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      body +
      '</svg>'
    );
  };

  /* ------------------------------------------------------------------ *
   * 5. Toast
   * ------------------------------------------------------------------ */

  U.toast = function (msg, type) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    var ico = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info';
    el.innerHTML = U.icon(ico, 16) + '<span>' + U.esc(msg) + '</span>';
    root.appendChild(el);
    requestAnimationFrame(function () {
      el.classList.add('in');
    });
    setTimeout(function () {
      el.classList.remove('in');
      setTimeout(function () {
        el.remove();
      }, 220);
    }, 2600);
  };

  /* ------------------------------------------------------------------ *
   * 6. Modal
   * ------------------------------------------------------------------ */

  /**
   * 打开弹窗
   * @param {object} opts {title, body, footer, size:'sm'|'md'|'lg', onClose}
   * @returns {{el:HTMLElement, close:Function, $:Function}}
   */
  U.modal = function (opts) {
    opts = opts || {};
    var root = document.getElementById('modal-root');
    var wrap = document.createElement('div');
    wrap.className = 'modal-overlay';
    wrap.innerHTML =
      '<div class="modal ' +
      (opts.size || 'md') +
      '" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' +
      U.esc(opts.title || '') +
      '</h3>' +
      '<button type="button" class="icon-btn" data-modal-close aria-label="关闭">' +
      U.icon('x', 18) +
      '</button></div>' +
      '<div class="modal-body">' +
      (opts.body || '') +
      '</div>' +
      (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    document.body.classList.add('no-scroll');

    function close() {
      wrap.classList.remove('in');
      document.removeEventListener('keydown', onKey);
      setTimeout(function () {
        wrap.remove();
        if (!root.querySelector('.modal-overlay')) document.body.classList.remove('no-scroll');
      }, 180);
      if (opts.onClose) opts.onClose();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
    }
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.closest('[data-modal-close]')) close();
    });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(function () {
      wrap.classList.add('in');
    });

    return {
      el: wrap,
      close: close,
      $: function (sel) {
        return wrap.querySelector(sel);
      },
      $$: function (sel) {
        return Array.prototype.slice.call(wrap.querySelectorAll(sel));
      },
    };
  };

  /** 确认框，返回 Promise<boolean> */
  U.confirm = function (opts) {
    opts = typeof opts === 'string' ? { body: opts } : opts || {};
    return new Promise(function (resolve) {
      var m = U.modal({
        title: opts.title || '请确认',
        size: 'sm',
        body: '<p class="confirm-text">' + U.esc(opts.body || '') + '</p>',
        footer:
          '<button type="button" class="btn btn-ghost" data-no>取消</button>' +
          '<button type="button" class="btn ' +
          (opts.danger ? 'btn-danger' : 'btn-primary') +
          '" data-yes>' +
          U.esc(opts.okText || '确定') +
          '</button>',
        onClose: function () {
          resolve(false);
        },
      });
      m.$('[data-no]').addEventListener('click', function () {
        m.close();
        resolve(false);
      });
      m.$('[data-yes]').addEventListener('click', function () {
        resolve(true);
        m.close();
      });
    });
  };

  /* ------------------------------------------------------------------ *
   * 7. CSV 导出
   * ------------------------------------------------------------------ */

  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  /**
   * 导出 CSV（带 BOM，Excel 打开不乱码）
   * @param {string} filename 文件名（不含扩展名）
   * @param {Array<Array>} rows 二维数组，第一行为表头
   */
  U.csv = function (filename, rows) {
    var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  /* ------------------------------------------------------------------ *
   * 8. 状态样式映射
   * ------------------------------------------------------------------ */

  U.statusMeta = {
    normal: { label: '正常', cls: 'ok' },
    late: { label: '迟到', cls: 'warn' },
    early: { label: '早退', cls: 'warn' },
    late_early: { label: '迟到+早退', cls: 'warn' },
    absent: { label: '缺勤', cls: 'bad' },
    makeup: { label: '补卡', cls: 'info' },
    pending: { label: '待审核', cls: 'info' },
    approved: { label: '已通过', cls: 'ok' },
    rejected: { label: '已驳回', cls: 'bad' },
    rest: { label: '休息', cls: 'mute' },
    none: { label: '未打卡', cls: 'mute' },
  };

  U.badge = function (key, text) {
    var meta = U.statusMeta[key] || { label: text || key, cls: 'mute' };
    return '<span class="badge badge-' + meta.cls + '">' + U.esc(text || meta.label) + '</span>';
  };

  /* ------------------------------------------------------------------ *
   * 9. 表单辅助
   * ------------------------------------------------------------------ */

  U.field = function (label, inner, hint) {
    return (
      '<label class="field"><span class="field-label">' +
      U.esc(label) +
      '</span>' +
      inner +
      (hint ? '<span class="field-hint">' + U.esc(hint) + '</span>' : '') +
      '</label>'
    );
  };

  U.input = function (name, value, attrs) {
    return (
      '<input class="input" name="' + name + '" value="' + U.esc(value) + '" ' + (attrs || '') + ' />'
    );
  };
})();
