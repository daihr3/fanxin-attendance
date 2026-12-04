/**
 * sync-ui.js —— 同步状态指示与冲突解决界面
 *
 * · 顶部状态徽标：在线/离线、待同步条数、冲突条数，点击可手动重试或立即同步
 * · 冲突弹窗：逐字段对比「我的版本 / 服务器版本」，由人选择保留哪一版
 *   —— 这是乐观锁策略里唯一需要人工介入的地方，其余情况全自动合并
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;

  var ENTITY_LABEL = {
    users: '员工档案',
    attendance: '打卡记录',
    payrolls: '工资单',
    settings: '系统设置',
  };

  /* ------------------------------------------------------------------ *
   * 冲突对比
   * ------------------------------------------------------------------ */

  function pick(obj) {
    var out = {};
    if (!obj) return out;
    Object.keys(obj).forEach(function (k) {
      if (k === '_rev' || k === '_dirty' || k === '_conflict' || k === 'passwordHash') return;
      out[k] = obj[k];
    });
    return out;
  }

  function fmt(v) {
    if (v === null || v === undefined || v === '') return '（空）';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  function diffRows(local, server) {
    var a = pick(local);
    var b = pick(server);
    var keys = Object.keys(Object.assign({}, a, b));
    var rows = [];
    keys.forEach(function (k) {
      if (JSON.stringify(a[k]) === JSON.stringify(b[k])) return;
      rows.push(
        '<tr>' +
          '<td class="strong">' + U.esc(k) + '</td>' +
          '<td style="color:#0f9d6f">' + U.esc(fmt(a[k])) + '</td>' +
          '<td style="color:#dc2626">' + U.esc(fmt(b[k])) + '</td>' +
          '</tr>'
      );
    });
    return rows;
  }

  function titleOf(c) {
    var label = ENTITY_LABEL[c.entity] || c.entity;
    var name =
      (c.local && (c.local.name || c.local.userName)) ||
      (c.server && (c.server.name || c.server.userName)) ||
      c.id;
    var date = (c.local && c.local.date) || (c.server && c.server.date) || '';
    return label + ' · ' + name + (date ? ' · ' + date : '');
  }

  var opened = false;

  function openConflictModal() {
    var list = FX.sync.conflicts();
    if (!list.length) return;
    if (opened || document.querySelector('.modal-overlay')) return; // 不叠弹窗
    opened = true;

    var blocks = list
      .map(function (c, i) {
        var rows = diffRows(c.local, c.server);
        var table =
          rows.length > 0
            ? '<div class="table-wrap" style="margin-top:8px"><table class="table" style="font-size:12px">' +
              '<thead><tr><th>字段</th><th>我的版本</th><th>服务器版本</th></tr></thead>' +
              '<tbody>' + rows.slice(0, 12).join('') + '</tbody></table></div>'
            : '<p class="tiny muted" style="margin-top:8px">该记录已在其它设备被删除。</p>';

        return (
          '<div class="card" style="padding:14px 16px;margin-bottom:12px" data-c="' + i + '">' +
          '<div class="row between">' +
          '<b style="font-size:13.5px">' + U.esc(titleOf(c)) + '</b>' +
          '<span class="badge badge-warn">版本冲突</span></div>' +
          '<p class="tiny muted" style="margin-top:4px">服务器版本 rev ' + c.serverRev +
          '，这条记录在你编辑期间被其它设备改过。</p>' +
          table +
          '<div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px">' +
          '<button class="btn btn-sm btn-ghost" data-pick="server" data-i="' + i + '">采用服务器版本</button>' +
          '<button class="btn btn-sm" data-pick="local" data-i="' + i + '">保留我的改动</button>' +
          '</div></div>'
        );
      })
      .join('');

    var m = U.modal({
      title: '检测到 ' + list.length + ' 处数据冲突',
      size: 'lg',
      body:
        '<div class="notice warn">' + U.icon('alert', 16) +
        '<div>同一记录在两台设备上被同时修改。为避免静默丢数据，需要你决定保留哪一版；未处理的记录会一直保留在冲突列表里。</div></div>' +
        '<div style="margin-top:14px">' + blocks + '</div>',
      footer: '<button type="button" class="btn btn-ghost" data-modal-close>稍后处理</button>',
      onClose: function () {
        opened = false;
        renderBadge();
      },
    });

    m.el.querySelectorAll('[data-pick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var c = list[Number(btn.dataset.i)];
        opened = false;
        FX.sync.resolveConflict(c.entity, c.id, btn.dataset.pick);
        U.toast(btn.dataset.pick === 'local' ? '已保留你的改动并重新提交' : '已采用服务器版本', 'success');
        m.close();
        setTimeout(openConflictModal, 120); // 还有其它冲突就继续弹
      });
    });
  }

  FX.syncUI = { open: openConflictModal };

  /* ------------------------------------------------------------------ *
   * 状态徽标
   * ------------------------------------------------------------------ */

  function renderBadge() {
    var hosts = Array.prototype.slice.call(document.querySelectorAll('.sync-badge'));
    if (!hosts.length) return;
    var st = FX.sync.state;
    var cls = !st.online ? 'badge-bad' : st.conflicts ? 'badge-warn' : st.pending ? 'badge-info' : 'badge-ok';
    var text = !st.online
      ? '离线' + (st.pending ? ' · 待同步 ' + st.pending : '')
      : st.conflicts
      ? '冲突 ' + st.conflicts
      : st.pending
      ? '同步中 ' + st.pending
      : '已同步';
    hosts.forEach(function (host) {
      host.innerHTML =
        '<span class="badge ' + cls + '" style="cursor:pointer" title="点击立即同步">' +
        U.icon(st.online ? 'refresh' : 'alert', 12) + text + '</span>';
      if (!host.dataset.bound) {
        host.dataset.bound = '1';
        host.addEventListener('click', function () {
          if (FX.sync.conflicts().length) return openConflictModal();
          FX.sync.pull().then(function () {
            return FX.sync.push();
          });
          U.toast('正在同步…', 'info');
        });
      }
    });
  }

  FX.syncBadge = { render: renderBadge };

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  FX.sync.on('state', renderBadge);
  FX.sync.on('conflict', function () {
    renderBadge();
    if (FX.app && FX.app.user) openConflictModal();
  });
  FX.sync.on('changed', function (e) {
    renderBadge();
    // 只有在没有弹窗、没有输入焦点时才自动刷新，避免打断正在填写的表单
    var busy = document.querySelector('.modal-overlay') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if (!busy && FX.app && FX.app.refresh) FX.app.refresh();
  });
  FX.sync.on('unauthorized', function () {
    U.toast('登录状态已失效，请重新登录', 'error');
    if (FX.app && FX.app.logout) FX.app.logout();
  });
  FX.sync.on('resolved', renderBadge);

  document.addEventListener('DOMContentLoaded', renderBadge);
})();
