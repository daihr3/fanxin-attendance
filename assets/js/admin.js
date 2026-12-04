/**
 * admin.js —— B 端管理员视图
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;
  var V = FX.views;
  var kpi = FX.kpi;

  /* ================================================================== *
   * 1. 数据概览
   * ================================================================== */

  V.aDashboard = {
    title: '数据概览',

    load: function (ctx) {
      return Promise.all([
        FX.api.stats.overview(),
        FX.api.attendance.makeupList('pending'),
        FX.api.attendance.all({ month: U.currentMonth() }),
        FX.api.payroll.list(U.currentMonth()),
        FX.api.employees.list(''),
        FX.api.stats.monthSummary(U.currentMonth()),
      ]).then(function (res) {
        var today = U.today();
        return {
          ov: res[0],
          pending: res[1] || [],
          todayList: (res[2] || []).filter(function (r) {
            return r.date === today;
          }),
          payrolls: res[3] || [],
          employees: (res[4] || []).filter(function (u) {
            return u.status === 'active';
          }),
          summary: res[5] || [],
          today: today,
        };
      });
    },

    html: function (d, ctx) {
      var ov = d.ov;
      var maxRate = 1;
      ov.departments.forEach(function (x) {
        maxRate = Math.max(maxRate, x.attendanceRate);
      });

      var deptRows = ov.departments
        .map(function (x) {
          return (
            '<div style="padding:10px 0;border-bottom:1px dashed #eef2f8">' +
            '<div class="row between" style="margin-bottom:6px">' +
            '<b style="font-size:13px">' + U.esc(x.name) + '</b>' +
            '<span class="tiny muted">' + x.present + ' 人次 · 成本 ' + U.moneyShort(x.cost) + '</span></div>' +
            '<div class="progress ' + (x.attendanceRate < 70 ? 'orange' : 'green') + '"><i style="width:' + x.attendanceRate + '%"></i></div>' +
            '<div class="row between" style="margin-top:4px"><span class="tiny muted">出勤率</span>' +
            '<span class="tiny" style="font-weight:600">' + x.attendanceRate + '%</span></div>' +
            '</div>'
          );
        })
        .join('');

      var pendingHtml = d.pending.length
        ? d.pending
            .slice(0, 5)
            .map(function (r) {
              return (
                '<div class="list-row">' +
                '<div class="avatar">' + U.esc((r.user.name || '?').slice(0, 1)) + '</div>' +
                '<div class="grow"><b>' + U.esc(r.user.name) + '</b>' +
                '<span>' + r.date + ' · ' + (r.checkIn || '') + '-' + (r.checkOut || '') + '</span></div>' +
                '<button class="btn btn-sm btn-soft" data-review="' + r.id + '">审核</button>' +
                '</div>'
              );
            })
            .join('')
        : '<div class="empty" style="padding:28px 10px">' +
          '<div class="empty-ico">' + U.icon('check', 20) + '</div><b>没有待审核的补卡</b><p>所有补卡申请均已处理</p></div>';

      var sumRows = (d.summary || [])
        .map(function (x) {
          return (
            '<tr>' +
            '<td data-l="员工"><div class="cell-user"><div class="avatar">' +
            U.esc((x.user.name || '?').slice(0, 1)) + '</div>' +
            '<div class="meta"><b>' + U.esc(x.user.name) + '</b><span>' + U.esc(x.user.department || '') + '</span></div></div></td>' +
            '<td data-l="应出勤" class="num">' + x.required + '</td>' +
            '<td data-l="实出勤" class="num">' + x.present + '</td>' +
            '<td data-l="迟到" class="num">' + x.late + '</td>' +
            '<td data-l="早退" class="num">' + x.early + '</td>' +
            '<td data-l="缺勤" class="num">' + x.absent + '</td>' +
            '<td data-l="出勤率" class="num strong">' + x.rate + '%</td>' +
            '</tr>'
          );
        })
        .join('');

      var summaryCard =
        '<div class="card flush" style="margin-top:16px">' +
        '<div class="card-head" style="padding:18px 20px 12px;margin:0">' +
        '<h2>' + U.icon('clipboard', 16) + '本月员工出勤统计</h2>' +
        '<span class="hint">' + ov.month + ' · 应出勤统计截至今日</span></div>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
        '<th>员工</th><th class="num">应出勤</th><th class="num">实出勤</th><th class="num">迟到</th>' +
        '<th class="num">早退</th><th class="num">缺勤</th><th class="num">出勤率</th>' +
        '</tr></thead><tbody>' +
        (sumRows || '<tr><td colspan="7"><div class="empty"><b>暂无统计数据</b></div></td></tr>') +
        '</tbody></table></div></div>';

      var todayMap = {};
      d.todayList.forEach(function (r) {
        todayMap[r.userId] = r;
      });
      var todayRows = d.employees.length
        ? d.employees
            .map(function (u) {
              var r = todayMap[u.id];
              return (
                '<div class="list-row">' +
                '<div class="avatar">' + U.esc((u.name || '?').slice(0, 1)) + '</div>' +
                '<div class="grow"><b>' + U.esc(u.name) + '</b><span>' + U.esc(u.department || '') + '</span></div>' +
                '<div class="tiny nowrap" style="text-align:right">' +
                (r ? (r.checkIn || '--:--') + ' → ' + (r.checkOut || '--:--') : '—') + '</div>' +
                '<div style="margin-left:8px">' +
                (r ? U.badge(r.status, U.statusMeta[r.status] && U.statusMeta[r.status].label) : U.badge('none', '未打卡')) +
                '</div></div>'
              );
            })
            .join('')
        : '<div class="empty" style="padding:28px 10px"><b>暂无在职员工</b><p>请在员工管理中新增员工</p></div>';

      return (
        '<div class="page-head"><div><h1>数据概览</h1>' +
        '<p class="sub">' + ov.month + ' · 实时汇总全员考勤与人工成本</p></div>' +
        '<div class="head-actions">' +
        '<button class="btn btn-ghost" data-act="refresh">' + U.icon('refresh', 15) + '刷新</button>' +
        '<button class="btn" data-go="#/a/payroll">' + U.icon('wallet', 15) + '工资管理</button>' +
        '</div></div>' +

        '<div class="grid grid-4">' +
        kpi('在职员工', ov.activeCount + '<small>人</small>', '共 ' + ov.employeeCount + ' 名员工档案', 'users', '') +
        kpi('今日出勤率', ov.todayRate + '<small>%</small>', '已打卡 ' + ov.todayIn + ' / ' + ov.activeCount + ' 人', 'target', 'green') +
        kpi('待审补卡', ov.pendingMakeup + '<small>条</small>', '需管理员处理', 'clipboard', ov.pendingMakeup ? 'orange' : '') +
        kpi('本月人工成本', U.moneyShort(ov.monthCost), d.payrolls.length ? '已生成 ' + d.payrolls.length + ' 份工资单' : '实时测算（未核定）', 'banknote', 'red') +
        '</div>' +

        '<div class="grid grid-2" style="margin-top:16px;align-items:start">' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('chart', 16) + '部门考勤汇总</h2>' +
        '<span class="hint">' + ov.month + '</span></div>' +
        (deptRows || '<div class="empty"><b>暂无部门数据</b></div>') +
        '</div>' +

        '<div class="stack">' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('bell', 16) + '待审核补卡</h2>' +
        '<a class="tiny" href="#/a/attendance?tab=makeup">全部 →</a></div>' +
        pendingHtml +
        '</div>' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('clock', 16) + '今日出勤</h2>' +
        '<span class="hint">' + ov.todayIn + ' / ' + ov.activeCount + ' 已打卡</span></div>' +
        todayRows +
        '</div>' +
        '</div></div>' +
        summaryCard
      );
    },

    mount: function (root, d, ctx) {
      root.querySelectorAll('[data-go]').forEach(function (b) {
        b.addEventListener('click', function () {
          FX.app.go(b.dataset.go);
        });
      });
      root.querySelector('[data-act="refresh"]').addEventListener('click', function () {
        FX.app.refresh();
      });
      root.querySelectorAll('[data-review]').forEach(function (b) {
        b.addEventListener('click', function () {
          FX.app.go('#/a/attendance?tab=makeup');
        });
      });
    },
  };

  /* ================================================================== *
   * 2. 员工管理
   * ================================================================== */

  V.aEmployees = {
    title: '员工管理',

    load: function (ctx) {
      var kw = ctx.query.q || '';
      return FX.api.employees.list(kw).then(function (list) {
        return { list: list, kw: kw };
      });
    },

    html: function (d, ctx) {
      var rows = d.list
        .map(function (u) {
          return (
            '<tr>' +
            '<td data-l="员工"><div class="cell-user"><div class="avatar">' + U.esc((u.name || '?').slice(0, 1)) + '</div>' +
            '<div class="meta"><b>' + U.esc(u.name) + '</b><span>@' + U.esc(u.username) + '</span></div></div></td>' +
            '<td data-l="部门">' + U.esc(u.department || '-') + '</td>' +
            '<td data-l="岗位">' + U.esc(u.position || '-') + '</td>' +
            '<td data-l="计薪方式"><span class="badge badge-role">' + (u.salaryType === 'hourly' ? '时薪制' : '月薪制') + '</span></td>' +
            '<td data-l="底薪" class="num">' + (u.baseSalary ? U.money(u.baseSalary) : '—') + '</td>' +
            '<td data-l="时薪" class="num">' + (u.hourlyRate ? U.money(u.hourlyRate) : '—') + '</td>' +
            '<td data-l="入职时间" class="nowrap">' + U.esc(u.hireDate || '-') + '</td>' +
            '<td data-l="状态">' + (u.status === 'active' ? U.badge('normal', '在职') : U.badge('rejected', '停用')) + '</td>' +
            '<td data-l="操作"><div class="row" style="gap:2px;justify-content:flex-end">' +
            '<button class="icon-btn" data-edit="' + u.id + '" title="编辑">' + U.icon('edit', 16) + '</button>' +
            '<button class="icon-btn danger" data-del="' + u.id + '" title="删除">' + U.icon('trash', 16) + '</button>' +
            '</div></td>' +
            '</tr>'
          );
        })
        .join('');

      return (
        '<div class="page-head"><div><h1>员工管理</h1>' +
        '<p class="sub">维护员工档案、薪资参数与账号状态</p></div>' +
        '<div class="head-actions"><button class="btn" data-act="add">' + U.icon('plus', 15) + '新增员工</button></div></div>' +

        '<div class="card flush">' +
        '<div class="toolbar" style="padding:16px 18px 0;margin-bottom:12px">' +
        '<div class="search-box grow">' + U.icon('search', 15) +
        '<input class="input" id="empSearch" placeholder="搜索姓名 / 账号 / 部门 / 手机号" value="' + U.esc(d.kw) + '" />' +
        '</div>' +
        '<span class="tiny muted">共 ' + d.list.length + ' 名员工</span>' +
        '</div>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
        '<th>员工</th><th>部门</th><th>岗位</th><th>计薪方式</th><th class="num">底薪</th><th class="num">时薪</th>' +
        '<th>入职时间</th><th>状态</th><th style="text-align:right">操作</th>' +
        '</tr></thead><tbody>' +
        (rows ||
          '<tr><td colspan="9"><div class="empty"><div class="empty-ico">' + U.icon('users', 22) + '</div>' +
          '<b>没有匹配的员工</b><p>调整搜索关键词，或点击右上角新增员工</p></div></td></tr>') +
        '</tbody></table></div></div>'
      );
    },

    mount: function (root, d, ctx) {
      var search = root.querySelector('#empSearch');
      var doSearch = U.debounce(function () {
        FX.app.go('#/a/employees?q=' + encodeURIComponent(search.value.trim()));
      }, 320);
      search.addEventListener('input', doSearch);

      root.querySelector('[data-act="add"]').addEventListener('click', function () {
        openEmpModal(ctx, null);
      });
      root.querySelectorAll('[data-edit]').forEach(function (b) {
        b.addEventListener('click', function () {
          var u = d.list.filter(function (x) {
            return x.id === b.dataset.edit;
          })[0];
          openEmpModal(ctx, u);
        });
      });
      root.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          var u = d.list.filter(function (x) {
            return x.id === b.dataset.del;
          })[0];
          U.confirm({
            title: '删除员工',
            body: '确定删除「' + u.name + '」吗？该员工的考勤记录与工资单会一并删除，此操作不可恢复。',
            okText: '确认删除',
            danger: true,
          }).then(function (ok) {
            if (!ok) return;
            FX.api.employees
              .remove(u.id)
              .then(function () {
                U.toast('员工已删除', 'success');
                FX.app.refresh();
              })
              .catch(function (e) {
                U.toast(e.message, 'error');
              });
          });
        });
      });
    },
  };

  function openEmpModal(ctx, user) {
    var isEdit = !!user;
    var u = user || {
      name: '',
      username: '',
      phone: '',
      email: '',
      department: ctx.settings.departments[0],
      position: '',
      salaryType: 'monthly',
      baseSalary: 6000,
      hourlyRate: 40,
      hireDate: U.today(),
      status: 'active',
    };
    var depts = ctx.settings.departments
      .map(function (d) {
        return '<option value="' + U.esc(d) + '"' + (d === u.department ? ' selected' : '') + '>' + U.esc(d) + '</option>';
      })
      .join('');

    var m = U.modal({
      title: isEdit ? '编辑员工 · ' + u.name : '新增员工',
      size: 'lg',
      body:
        '<form id="empForm">' +
        '<div class="section-title">基本信息</div>' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">姓名 *</span><input class="input" name="name" value="' + U.esc(u.name) + '" /></label>' +
        '<label class="field"><span class="field-label">登录账号 *</span><input class="input" name="username" value="' + U.esc(u.username) + '" ' + (isEdit ? 'disabled' : '') + ' placeholder="3-20 位字母数字" /></label>' +
        '<label class="field"><span class="field-label">部门</span><select class="select" name="department">' + depts + '</select></label>' +
        '<label class="field"><span class="field-label">岗位</span><input class="input" name="position" value="' + U.esc(u.position || '') + '" /></label>' +
        '<label class="field"><span class="field-label">手机号</span><input class="input" name="phone" value="' + U.esc(u.phone || '') + '" /></label>' +
        '<label class="field"><span class="field-label">邮箱</span><input class="input" name="email" value="' + U.esc(u.email || '') + '" /></label>' +
        '<label class="field"><span class="field-label">入职时间</span><input class="input" type="date" name="hireDate" value="' + U.esc(u.hireDate || '') + '" /></label>' +
        '<label class="field"><span class="field-label">账号状态</span><select class="select" name="status">' +
        '<option value="active"' + (u.status !== 'disabled' ? ' selected' : '') + '>在职启用</option>' +
        '<option value="disabled"' + (u.status === 'disabled' ? ' selected' : '') + '>停用</option></select></label>' +
        '</div>' +

        '<div class="section-title" style="margin-top:18px">薪资参数</div>' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">计薪方式</span><select class="select" name="salaryType">' +
        '<option value="monthly"' + (u.salaryType !== 'hourly' ? ' selected' : '') + '>月薪制（底薪为主）</option>' +
        '<option value="hourly"' + (u.salaryType === 'hourly' ? ' selected' : '') + '>时薪制（按工时计）</option></select></label>' +
        '<label class="field"><span class="field-label">底薪（元/月）</span><input class="input" type="number" min="0" step="100" name="baseSalary" value="' + Number(u.baseSalary || 0) + '" /></label>' +
        '<label class="field"><span class="field-label">时薪（元/小时）</span><input class="input" type="number" min="0" step="1" name="hourlyRate" value="' + Number(u.hourlyRate || 0) + '" />' +
        '<span class="field-hint">时薪同时作为加班费计算基数；为 0 时按底薪折算</span></label>' +
        '<label class="field"><span class="field-label">' + (isEdit ? '重置密码' : '初始密码 *') + '</span>' +
        '<input class="input" type="text" name="password" placeholder="' + (isEdit ? '留空则不修改' : '至少 6 位') + '" autocomplete="new-password" /></label>' +
        '</div>' +
        '</form>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn" data-submit>' + (isEdit ? '保存修改' : '创建员工') + '</button>',
    });

    m.$('[data-submit]').addEventListener('click', function () {
      var f = m.$('#empForm');
      var data = {
        name: f.elements.name.value,
        username: f.elements.username.value,
        phone: f.elements.phone.value,
        email: f.elements.email.value,
        department: f.elements.department.value,
        position: f.elements.position.value,
        hireDate: f.elements.hireDate.value,
        status: f.elements.status.value,
        salaryType: f.elements.salaryType.value,
        baseSalary: Number(f.elements.baseSalary.value) || 0,
        hourlyRate: Number(f.elements.hourlyRate.value) || 0,
        password: f.elements.password.value,
      };
      var btn = m.$('[data-submit]');
      btn.disabled = true;
      btn.textContent = '保存中…';
      var task = isEdit
        ? FX.api.employees.update(u.id, data)
        : FX.api.employees.create(data);
      task
        .then(function () {
          m.close();
          U.toast(isEdit ? '员工信息已更新' : '员工已创建', 'success');
          FX.app.refresh();
        })
        .catch(function (e) {
          U.toast(e.message || '保存失败', 'error');
          btn.disabled = false;
          btn.textContent = isEdit ? '保存修改' : '创建员工';
        });
    });
  }

  /* ================================================================== *
   * 3. 考勤管理
   * ================================================================== */

  V.aAttendance = {
    title: '考勤管理',

    load: function (ctx) {
      var tab = ctx.query.tab || 'records';
      var month = ctx.query.month || U.currentMonth();
      return Promise.all([
        FX.api.employees.list(''),
        FX.api.attendance.all({
          month: month,
          userId: ctx.query.uid || '',
          status: ctx.query.status || '',
          keyword: ctx.query.q || '',
        }),
        tab === 'makeup' ? FX.api.attendance.makeupList(ctx.query.mstatus || '') : Promise.resolve([]),
      ]).then(function (res) {
        return {
          tab: tab,
          month: month,
          employees: res[0] || [],
          list: res[1] || [],
          makeups: res[2] || [],
          q: ctx.query.q || '',
          uid: ctx.query.uid || '',
          status: ctx.query.status || '',
          mstatus: ctx.query.mstatus || '',
        };
      });
    },

    html: function (d, ctx) {
      var empOpts = d.employees
        .map(function (u) {
          return '<option value="' + u.id + '"' + (d.uid === u.id ? ' selected' : '') + '>' + U.esc(u.name) + ' · ' + U.esc(u.department) + '</option>';
        })
        .join('');
      var statusOpts = [
        ['', '全部状态'],
        ['normal', '正常'],
        ['late', '迟到'],
        ['early', '早退'],
        ['late_early', '迟到+早退'],
        ['makeup', '补卡'],
      ]
        .map(function (o) {
          return '<option value="' + o[0] + '"' + (d.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        })
        .join('');

      var rows = d.list
        .map(function (r) {
          var pending = r.makeup && r.makeup.status === 'pending';
          return (
            '<tr>' +
            '<td data-l="员工"><div class="cell-user"><div class="avatar">' + U.esc((r.user ? r.user.name : '?').slice(0, 1)) + '</div>' +
            '<div class="meta"><b>' + U.esc(r.user ? r.user.name : '未知') + '</b><span>' + U.esc(r.user ? r.user.department : '') + '</span></div></div></td>' +
            '<td data-l="日期" class="nowrap">' + r.date + ' <span class="muted tiny">' + U.weekNames[U.weekdayOf(r.date)] + '</span></td>' +
            '<td data-l="上班" class="nowrap">' + (r.checkIn || '—') + '</td>' +
            '<td data-l="下班" class="nowrap">' + (r.checkOut || '—') + '</td>' +
            '<td data-l="工时" class="nowrap">' + (r.workMin ? U.hours(r.workMin) + ' h' : '—') + '</td>' +
            '<td data-l="状态">' + (pending ? U.badge('pending') : U.badge(r.status, U.statusMeta[r.status] && U.statusMeta[r.status].label)) + '</td>' +
            '<td data-l="来源" class="tiny muted">' +
            (r.source === 'makeup' ? '补卡' : r.source === 'manual' ? '后台修正' : '自助打卡') + (r.manual ? ' · 已改' : '') + '</td>' +
            '<td data-l="操作"><div class="row" style="gap:2px;justify-content:flex-end">' +
            '<button class="btn btn-sm btn-ghost" data-fix="' + r.id + '">修正</button>' +
            '<button class="icon-btn danger" data-del="' + r.id + '" title="删除记录">' + U.icon('trash', 15) + '</button>' +
            '</div></td></tr>'
          );
        })
        .join('');

      var makeupHtml = d.makeups.length
        ? d.makeups
            .map(function (r) {
              var st = r.makeup.status;
              var reviewed = r.makeup.reviewedAt
                ? r.makeup.reviewedAt.slice(0, 16).replace('T', ' ')
                : '';
              return (
                '<div class="list-row">' +
                '<div class="avatar">' + U.esc((r.user.name || '?').slice(0, 1)) + '</div>' +
                '<div class="grow"><b>' + U.esc(r.user.name) + ' · ' + r.date + '</b>' +
                '<span>' + (r.checkIn || '') + ' - ' + (r.checkOut || '') + ' · ' +
                U.esc(r.makeup.reason || '未填写原因') + '</span>' +
                (st !== 'pending'
                  ? '<span class="tiny muted">审核：' + U.esc(r.makeup.reviewer || '管理员') +
                    (reviewed ? ' · ' + reviewed : '') +
                    (r.makeup.reviewNote ? ' · 意见：' + U.esc(r.makeup.reviewNote) : '') + '</span>'
                  : '<span class="tiny muted">提交于 ' + U.esc((r.makeup.appliedAt || '').slice(0, 16).replace('T', ' ')) + '</span>') +
                '</div>' +
                '<div class="row" style="gap:6px">' +
                (st === 'pending'
                  ? '<button class="btn btn-sm btn-ghost" data-reject="' + r.id + '">驳回</button>' +
                    '<button class="btn btn-sm" data-approve="' + r.id + '">通过</button>'
                  : U.badge(st, st === 'approved' ? '已通过' : '已驳回')) +
                '</div></div>'
              );
            })
            .join('')
        : '<div class="empty"><div class="empty-ico">' + U.icon('clipboard', 22) + '</div>' +
          '<b>暂无补卡申请</b><p>员工提交补卡后会出现在这里</p></div>';

      return (
        '<div class="page-head"><div><h1>考勤管理</h1>' +
        '<p class="sub">查看全员打卡记录，审核补卡申请，修正异常数据</p></div>' +
        '<div class="head-actions">' +
        '<button class="btn btn-ghost" data-act="manual">' + U.icon('plus', 15) + '补录记录</button>' +
        '<button class="btn btn-ghost" data-act="export">' + U.icon('download', 15) + '导出</button>' +
        '</div></div>' +

        '<div class="row between" style="margin-bottom:14px">' +
        '<div class="segmented" id="attTabs">' +
        '<button data-tab="records" class="' + (d.tab !== 'makeup' ? 'active' : '') + '">打卡记录</button>' +
        '<button data-tab="makeup" class="' + (d.tab === 'makeup' ? 'active' : '') + '">补卡审核' +
        (d.tab === 'makeup' ? '' : '') + '</button>' +
        '</div>' +
        (d.tab === 'makeup'
          ? '<div class="segmented" id="mkFilter">' +
            ['', 'pending', 'approved', 'rejected']
              .map(function (v) {
                var label = { '': '全部', pending: '待审核', approved: '已通过', rejected: '已驳回' }[v];
                return '<button data-mstatus="' + v + '" class="' + (d.mstatus === v ? 'active' : '') + '">' + label + '</button>';
              })
              .join('') +
            '</div>'
          : '') +
        '</div>' +

        (d.tab === 'makeup'
          ? '<div class="card">' + makeupHtml + '</div>'
          : '<div class="card flush">' +
            '<div class="toolbar" style="padding:16px 18px 0;margin-bottom:12px">' +
            '<input class="input" type="month" id="fMonth" value="' + d.month + '" />' +
            '<select class="select" id="fEmp"><option value="">全部员工</option>' + empOpts + '</select>' +
            '<select class="select" id="fStatus">' + statusOpts + '</select>' +
            '<div class="search-box grow">' + U.icon('search', 15) +
            '<input class="input" id="fKw" placeholder="搜索姓名 / 部门" value="' + U.esc(d.q) + '" /></div>' +
            '</div>' +
            '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
            '<th>员工</th><th>日期</th><th>上班</th><th>下班</th><th>工时</th><th>状态</th><th>来源</th><th style="text-align:right">操作</th>' +
            '</tr></thead><tbody>' +
            (rows || '<tr><td colspan="8"><div class="empty"><b>没有符合条件的记录</b><p>换个筛选条件试试</p></div></td></tr>') +
            '</tbody></table></div>' +
            '<div class="table-foot"><span>共 ' + d.list.length + ' 条记录</span>' +
            '<span class="tiny">数据来源：员工自助打卡 / 补卡审核 / 后台修正</span></div>' +
            '</div>')
      );
    },

    mount: function (root, d, ctx) {
      root.querySelectorAll('#attTabs [data-tab]').forEach(function (b) {
        b.addEventListener('click', function () {
          FX.app.go('#/a/attendance?tab=' + b.dataset.tab);
        });
      });
      var mkFilter = root.querySelector('#mkFilter');
      if (mkFilter)
        mkFilter.querySelectorAll('[data-mstatus]').forEach(function (b) {
          b.addEventListener('click', function () {
            FX.app.go('#/a/attendance?tab=makeup&mstatus=' + b.dataset.mstatus);
          });
        });

      var pushFilter = function (patch) {
        var q = {
          tab: 'records',
          month: d.month,
          uid: d.uid,
          status: d.status,
          q: d.q,
        };
        Object.keys(patch).forEach(function (k) {
          q[k] = patch[k];
        });
        var qs = Object.keys(q)
          .filter(function (k) {
            return q[k];
          })
          .map(function (k) {
            return k + '=' + encodeURIComponent(q[k]);
          })
          .join('&');
        FX.app.go('#/a/attendance?' + qs);
      };

      var fm = root.querySelector('#fMonth');
      if (fm) fm.addEventListener('change', function () { pushFilter({ month: fm.value }); });
      var fe = root.querySelector('#fEmp');
      if (fe) fe.addEventListener('change', function () { pushFilter({ uid: fe.value }); });
      var fs = root.querySelector('#fStatus');
      if (fs) fs.addEventListener('change', function () { pushFilter({ status: fs.value }); });
      var fk = root.querySelector('#fKw');
      if (fk)
        fk.addEventListener(
          'input',
          U.debounce(function () {
            pushFilter({ q: fk.value.trim() });
          }, 340)
        );

      root.querySelectorAll('[data-fix]').forEach(function (b) {
        b.addEventListener('click', function () {
          var rec = d.list.filter(function (r) {
            return r.id === b.dataset.fix;
          })[0];
          openFixModal(rec);
        });
      });
      root.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          U.confirm({
            title: '删除考勤记录',
            body: '删除后该日的出勤与工资计算将同步变化，确定继续吗？',
            okText: '删除',
            danger: true,
          }).then(function (ok) {
            if (!ok) return;
            FX.api.attendance.remove(b.dataset.del).then(function () {
              U.toast('记录已删除', 'success');
              FX.app.refresh();
            });
          });
        });
      });

      // 补卡审核
      root.querySelectorAll('[data-approve]').forEach(function (b) {
        b.addEventListener('click', function () {
          reviewMakeup(b.dataset.approve, 'approved');
        });
      });
      root.querySelectorAll('[data-reject]').forEach(function (b) {
        b.addEventListener('click', function () {
          reviewMakeup(b.dataset.reject, 'rejected');
        });
      });

      var manual = root.querySelector('[data-act="manual"]');
      if (manual)
        manual.addEventListener('click', function () {
          openManualModal(ctx, d.employees);
        });

      var exp = root.querySelector('[data-act="export"]');
      if (exp)
        exp.addEventListener('click', function () {
          var rows = [['员工', '部门', '日期', '星期', '上班', '下班', '工时(小时)', '状态', '来源', '备注']];
          d.list.forEach(function (r) {
            rows.push([
              r.user ? r.user.name : '',
              r.user ? r.user.department : '',
              r.date,
              U.weekNames[U.weekdayOf(r.date)],
              r.checkIn || '',
              r.checkOut || '',
              U.hours(r.workMin),
              U.statusMeta[r.status] ? U.statusMeta[r.status].label : r.status,
              r.source === 'makeup' ? '补卡' : r.source === 'manual' ? '后台修正' : '自助打卡',
              r.note || '',
            ]);
          });
          U.csv('全员考勤_' + d.month, rows);
          U.toast('已导出 ' + d.list.length + ' 条记录', 'success');
        });
    },
  };

  function reviewMakeup(id, status) {
    var isApprove = status === 'approved';
    var m = U.modal({
      title: isApprove ? '通过补卡申请' : '驳回补卡申请',
      size: 'sm',
      body:
        '<p class="confirm-text">' + (isApprove ? '通过后该日将计入正常出勤并参与工资核算。' : '驳回后该日仍计为缺勤，请填写驳回原因告知员工。') + '</p>' +
        '<label class="field" style="margin-top:12px"><span class="field-label">审核意见（可选）</span>' +
        '<textarea class="input" name="note" placeholder="' + (isApprove ? '如：情况属实，予以补卡' : '如：未提供有效证明') + '"></textarea></label>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn ' + (isApprove ? '' : 'btn-danger') + '" data-ok>' +
        (isApprove ? '确认通过' : '确认驳回') +
        '</button>',
    });
    m.$('[data-ok]').addEventListener('click', function () {
      var note = m.el.querySelector('[name=note]').value;
      var btn = m.$('[data-ok]');
      btn.disabled = true;
      FX.api.attendance
        .reviewMakeup(id, status, note)
        .then(function () {
          m.close();
          U.toast(isApprove ? '已通过补卡申请' : '已驳回补卡申请', 'success');
          FX.app.refresh();
        })
        .catch(function (e) {
          U.toast(e.message, 'error');
          btn.disabled = false;
        });
    });
  }

  function openFixModal(rec) {
    var m = U.modal({
      title: '修正考勤 · ' + (rec.user ? rec.user.name : '') + ' ' + rec.date,
      body:
        '<div class="notice warn">' + U.icon('alert', 16) +
        '<div>手动修正会标记为「后台修正」，并按当前考勤规则重新计算迟到、早退与工时。</div></div>' +
        '<div class="form-grid" style="margin-top:14px">' +
        '<label class="field"><span class="field-label">上班时间</span><input class="input" type="time" name="checkIn" value="' + (rec.checkIn || '') + '" /></label>' +
        '<label class="field"><span class="field-label">下班时间</span><input class="input" type="time" name="checkOut" value="' + (rec.checkOut || '') + '" /></label>' +
        '<label class="field full"><span class="field-label">备注</span><input class="input" name="note" value="' + U.esc(rec.note || '') + '" placeholder="修正原因，便于追溯" /></label>' +
        '</div>' +
        '<label class="row" style="margin-top:12px;gap:8px;cursor:pointer;font-size:13px">' +
        '<input type="checkbox" name="absent" style="accent-color:#dc2626" /> 将该日标记为缺勤（清空打卡时间）</label>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn" data-ok>保存修正</button>',
    });

    m.$('[data-ok]').addEventListener('click', function () {
      var body = m.el.querySelector('.modal-body');
      var absent = body.querySelector('[name=absent]').checked;
      var btn = m.$('[data-ok]');
      btn.disabled = true;
      FX.api.attendance
        .update(rec.id, {
          checkIn: absent ? '' : body.querySelector('[name=checkIn]').value,
          checkOut: absent ? '' : body.querySelector('[name=checkOut]').value,
          note: body.querySelector('[name=note]').value,
          status: absent ? 'absent' : undefined,
        })
        .then(function () {
          m.close();
          U.toast('考勤已修正', 'success');
          FX.app.refresh();
        })
        .catch(function (e) {
          U.toast(e.message, 'error');
          btn.disabled = false;
        });
    });
  }

  function openManualModal(ctx, employees) {
    var empOpts = employees
      .map(function (u) {
        return '<option value="' + u.id + '">' + U.esc(u.name) + ' · ' + U.esc(u.department) + '</option>';
      })
      .join('');
    var m = U.modal({
      title: '补录考勤记录',
      body:
        '<div class="form-grid">' +
        '<label class="field full"><span class="field-label">员工</span><select class="select" name="userId">' + empOpts + '</select></label>' +
        '<label class="field"><span class="field-label">日期</span><input class="input" type="date" name="date" value="' + U.today() + '" max="' + U.today() + '" /></label>' +
        '<label class="field"><span class="field-label">上班时间</span><input class="input" type="time" name="checkIn" value="' + ctx.settings.workStart + '" /></label>' +
        '<label class="field"><span class="field-label">下班时间</span><input class="input" type="time" name="checkOut" value="' + ctx.settings.workEnd + '" /></label>' +
        '<label class="field"><span class="field-label">备注</span><input class="input" name="note" placeholder="如：系统故障补录" /></label>' +
        '</div>' +
        '<p class="tiny muted" style="margin-top:10px">若该日期已有记录，补录将覆盖原有数据。</p>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn" data-ok>保存补录</button>',
    });
    m.$('[data-ok]').addEventListener('click', function () {
      var b = m.el.querySelector('.modal-body');
      var btn = m.$('[data-ok]');
      btn.disabled = true;
      FX.api.attendance
        .create({
          userId: b.querySelector('[name=userId]').value,
          date: b.querySelector('[name=date]').value,
          checkIn: b.querySelector('[name=checkIn]').value,
          checkOut: b.querySelector('[name=checkOut]').value,
          note: b.querySelector('[name=note]').value,
        })
        .then(function () {
          m.close();
          U.toast('补录成功', 'success');
          FX.app.refresh();
        })
        .catch(function (e) {
          U.toast(e.message, 'error');
          btn.disabled = false;
        });
    });
  }

  /* ================================================================== *
   * 4. 工资管理
   * ================================================================== */

  V.aPayroll = {
    title: '工资管理',

    load: function (ctx) {
      var month = ctx.query.month || U.currentMonth();
      return FX.api.payroll.list(month).then(function (list) {
        var sum = { gross: 0, net: 0, deduct: 0 };
        list.forEach(function (p) {
          sum.gross += p.grossPay;
          sum.net += p.netPay;
          sum.deduct += p.deductions;
        });
        return { month: month, list: list, sum: sum };
      });
    },

    html: function (d, ctx) {
      var rows = d.list
        .map(function (p) {
          return (
            '<tr>' +
            '<td data-l="员工"><div class="cell-user"><div class="avatar">' + U.esc((p.user.name || '?').slice(0, 1)) + '</div>' +
            '<div class="meta"><b>' + U.esc(p.user.name) + '</b><span>' + U.esc(p.department || '') + ' · ' +
            (p.salaryType === 'hourly' ? '时薪制' : '月薪制') + '</span></div></div></td>' +
            '<td data-l="出勤" class="num">' + p.presentDays + '/' + p.requiredDays + '</td>' +
            '<td data-l="正常工时" class="num">' + U.num(p.normalHours, 1) + ' h</td>' +
            '<td data-l="加班" class="num">' + U.num(p.otHours, 1) + ' h</td>' +
            '<td data-l="应发" class="num">' + U.money(p.grossPay) + '</td>' +
            '<td data-l="扣款" class="num" style="color:#dc2626">-' + U.money(p.deductions) + '</td>' +
            '<td data-l="实发" class="num strong">' + U.money(p.netPay) + '</td>' +
            '<td data-l="状态">' + (p.status === 'paid' ? U.badge('normal', '已发放') : U.badge('none', '待发放')) + '</td>' +
            '<td data-l="操作"><div class="row" style="gap:6px;justify-content:flex-end">' +
            '<button class="btn btn-sm btn-ghost" data-detail="' + p.id + '">明细</button>' +
            '<button class="btn btn-sm btn-soft" data-adjust="' + p.id + '">调整</button>' +
            '</div></td></tr>'
          );
        })
        .join('');

      return (
        '<div class="page-head"><div><h1>工资管理</h1>' +
        '<p class="sub">按月批量生成工资单，支持参数调整与工资表导出</p></div>' +
        '<div class="head-actions">' +
        '<button class="btn btn-ghost" data-act="export">' + U.icon('download', 15) + '导出工资表</button>' +
        '<button class="btn" data-act="generate">' + U.icon('refresh', 15) + '批量生成</button>' +
        '</div></div>' +

        '<div class="card" style="margin-bottom:16px">' +
        '<div class="row between">' +
        '<div class="row">' +
        '<input class="input" type="month" id="pMonth" value="' + d.month + '" style="width:auto" />' +
        '<span class="tiny muted">已生成 ' + d.list.length + ' 份工资单</span>' +
        '</div>' +
        '<div class="tiny muted">规则：底薪/时薪 + 加班倍率 + 全勤奖 − 迟到早退缺勤扣款</div>' +
        '</div></div>' +

        '<div class="grid grid-4" style="margin-bottom:16px">' +
        kpi('工资单数量', d.list.length + '<small>份</small>', U.monthLabel(d.month), 'file', '') +
        kpi('应发合计', U.moneyShort(d.sum.gross), '含基本工资、加班费与全勤奖', 'banknote', 'green') +
        kpi('扣款合计', U.moneyShort(d.sum.deduct), '迟到 / 早退 / 缺勤', 'alert', 'red') +
        kpi('实发合计', U.moneyShort(d.sum.net), '本月人工成本', 'wallet', 'orange') +
        '</div>' +

        '<div class="card flush">' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr>' +
        '<th>员工</th><th class="num">出勤</th><th class="num">正常工时</th><th class="num">加班</th>' +
        '<th class="num">应发</th><th class="num">扣款</th><th class="num">实发</th><th>状态</th><th style="text-align:right">操作</th>' +
        '</tr></thead><tbody>' +
        (rows ||
          '<tr><td colspan="9"><div class="empty"><div class="empty-ico">' + U.icon('wallet', 22) + '</div>' +
          '<b>' + U.monthLabel(d.month) + ' 还没有工资单</b><p>点击右上角「批量生成」按考勤记录自动核算</p></div></td></tr>') +
        '</tbody></table></div>' +
        (d.list.length
          ? '<div class="table-foot"><span>应发 ' + U.money(d.sum.gross) + ' · 扣款 ' + U.money(d.sum.deduct) + '</span>' +
            '<span class="strong" style="color:#1d4ed8">实发合计 ' + U.money(d.sum.net) + '</span></div>'
          : '') +
        '</div>'
      );
    },

    mount: function (root, d, ctx) {
      var pm = root.querySelector('#pMonth');
      pm.addEventListener('change', function () {
        FX.app.go('#/a/payroll?month=' + pm.value);
      });

      root.querySelector('[data-act="generate"]').addEventListener('click', function () {
        U.confirm({
          title: '批量生成工资单',
          body: '将按 ' + U.monthLabel(d.month) + ' 的考勤记录为全部在职员工核算工资。已存在的工资单会被覆盖（发放状态保留），确定继续吗？',
          okText: '开始生成',
        }).then(function (ok) {
          if (!ok) return;
          var btn = root.querySelector('[data-act="generate"]');
          btn.disabled = true;
          btn.textContent = '生成中…';
          FX.api.payroll
            .generate(d.month)
            .then(function (res) {
              U.toast('已生成 ' + res.count + ' 份工资单', 'success');
              FX.app.refresh();
            })
            .catch(function (e) {
              U.toast(e.message, 'error');
              btn.disabled = false;
              btn.textContent = '批量生成';
            });
        });
      });

      root.querySelector('[data-act="export"]').addEventListener('click', function () {
        if (!d.list.length) {
          U.toast('当前月份还没有工资单', 'error');
          return;
        }
        var rows = [
          ['姓名', '部门', '计薪方式', '底薪', '时薪', '应出勤', '实际出勤', '正常工时', '加班工时',
            '基本工资', '加班费', '全勤奖', '迟到扣款', '早退扣款', '缺勤扣款', '应发合计', '扣款合计', '实发工资', '状态'],
        ];
        d.list.forEach(function (p) {
          rows.push([
            p.user.name, p.department, p.salaryType === 'hourly' ? '时薪制' : '月薪制',
            p.baseSalary, p.hourlyRate, p.requiredDays, p.presentDays, p.normalHours, p.otHours,
            p.salaryType === 'hourly' ? p.hourPay : p.basePay, p.otPay, p.fullAttendanceBonus,
            -p.lateDeduct, -p.earlyDeduct, -p.absentDeduct, p.grossPay, -p.deductions, p.netPay,
            p.status === 'paid' ? '已发放' : '待发放',
          ]);
        });
        rows.push([]);
        rows.push(['合计', '', '', '', '', '', '', '', '', '', '', '', '', '', '', d.sum.gross, -d.sum.deduct, d.sum.net, '']);
        U.csv('工资表_' + d.month, rows);
        U.toast('工资表已导出', 'success');
      });

      root.querySelectorAll('[data-detail]').forEach(function (b) {
        b.addEventListener('click', function () {
          var p = d.list.filter(function (x) {
            return x.id === b.dataset.detail;
          })[0];
          openPayrollDetail(p);
        });
      });
      root.querySelectorAll('[data-adjust]').forEach(function (b) {
        b.addEventListener('click', function () {
          var p = d.list.filter(function (x) {
            return x.id === b.dataset.adjust;
          })[0];
          openAdjust(p);
        });
      });
    },
  };

  function openPayrollDetail(p) {
    var lines = p.lines
      .filter(function (l) {
        return l.amount !== 0;
      })
      .map(function (l) {
        return (
          '<div class="pline"><div class="l">' + l.label + '</div>' +
          '<div class="a ' + (l.amount > 0 ? 'plus' : 'minus') + '">' + U.money(l.amount) + '</div></div>'
        );
      })
      .join('');

    var m = U.modal({
      title: p.user.name + ' · ' + U.monthLabel(p.month),
      size: 'md',
      body:
        '<div class="grid grid-2" style="gap:12px;margin-bottom:6px">' +
        '<div class="card" style="padding:12px 14px"><div class="tiny muted">应发合计</div>' +
        '<div style="font-size:20px;font-weight:700">' + U.money(p.grossPay) + '</div></div>' +
        '<div class="card" style="padding:12px 14px"><div class="tiny muted">实发工资</div>' +
        '<div style="font-size:20px;font-weight:700;color:#1d4ed8">' + U.money(p.netPay) + '</div></div>' +
        '</div>' +
        '<div class="payslip-body" style="padding-left:0;padding-right:0">' + lines +
        '<div class="pline"><div class="l muted">扣款合计</div><div class="a minus">-' + U.money(p.deductions) + '</div></div></div>' +
        '<div class="divider"></div>' +
        '<div class="stat-line"><span>计薪方式</span><b>' + (p.salaryType === 'monthly' ? '月薪制' : '时薪制') + '</b></div>' +
        '<div class="stat-line"><span>底薪 / 时薪</span><b>' + U.money(p.baseSalary) + ' / ' + (p.hourlyRate ? U.money(p.hourlyRate) : '—') + '</b></div>' +
        '<div class="stat-line"><span>出勤</span><b>' + p.presentDays + ' / ' + p.requiredDays + ' 天（补卡 ' + p.makeupDays + '）</b></div>' +
        '<div class="stat-line"><span>工时</span><b>正常 ' + U.num(p.normalHours, 1) + ' h · 加班 ' + U.num(p.otHours, 1) + ' h</b></div>' +
        '<div class="stat-line"><span>加班构成</span><b>平日 ' + U.num(p.otWeekdayHours, 1) + ' / 周末 ' + U.num(p.otWeekendHours, 1) + ' / 节假日 ' + U.num(p.otHolidayHours, 1) + ' h</b></div>' +
        '<div class="stat-line"><span>异常</span><b>迟到 ' + p.lateCount + ' 次 / 早退 ' + p.earlyCount + ' 次 / 缺勤 ' + p.absentDays + ' 天</b></div>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>关闭</button>' +
        (p.status === 'paid'
          ? '<button type="button" class="btn btn-ghost" data-unpay>标记为待发放</button>'
          : '<button type="button" class="btn" data-pay>标记已发放</button>'),
    });

    m.$('[data-pay]') &&
      m.$('[data-pay]').addEventListener('click', function () {
        FX.api.payroll.updateParams(p.id, { status: 'paid' }).then(function () {
          m.close();
          U.toast('已标记为已发放', 'success');
          FX.app.refresh();
        });
      });
    m.$('[data-unpay]') &&
      m.$('[data-unpay]').addEventListener('click', function () {
        FX.api.payroll.updateParams(p.id, { status: 'draft' }).then(function () {
          m.close();
          U.toast('已改为待发放', 'success');
          FX.app.refresh();
        });
      });
  }

  function openAdjust(p) {
    var m = U.modal({
      title: '调整薪资参数 · ' + p.user.name,
      body:
        '<div class="notice">' + U.icon('info', 16) +
        '<div>修改后会自动重新核算该员工当月工资单。若为长期调整，建议同时在「员工管理」中修改档案。</div></div>' +
        '<div class="form-grid" style="margin-top:14px">' +
        '<label class="field"><span class="field-label">计薪方式</span><select class="select" name="salaryType">' +
        '<option value="monthly"' + (p.salaryType === 'monthly' ? ' selected' : '') + '>月薪制</option>' +
        '<option value="hourly"' + (p.salaryType === 'hourly' ? ' selected' : '') + '>时薪制</option></select></label>' +
        '<label class="field"><span class="field-label">底薪（元/月）</span>' +
        '<input class="input" type="number" min="0" step="100" name="baseSalary" value="' + Number(p.baseSalary) + '" /></label>' +
        '<label class="field"><span class="field-label">时薪（元/小时）</span>' +
        '<input class="input" type="number" min="0" step="1" name="hourlyRate" value="' + Number(p.hourlyRate) + '" /></label>' +
        '<label class="field"><span class="field-label">发放状态</span><select class="select" name="status">' +
        '<option value="draft"' + (p.status !== 'paid' ? ' selected' : '') + '>待发放</option>' +
        '<option value="paid"' + (p.status === 'paid' ? ' selected' : '') + '>已发放</option></select></label>' +
        '</div>',
      footer:
        '<button type="button" class="btn btn-ghost" data-modal-close>取消</button>' +
        '<button type="button" class="btn" data-ok>保存并重算</button>',
    });
    m.$('[data-ok]').addEventListener('click', function () {
      var b = m.el.querySelector('.modal-body');
      var btn = m.$('[data-ok]');
      btn.disabled = true;
      FX.api.payroll
        .updateParams(p.id, {
          salaryType: b.querySelector('[name=salaryType]').value,
          baseSalary: Number(b.querySelector('[name=baseSalary]').value) || 0,
          hourlyRate: Number(b.querySelector('[name=hourlyRate]').value) || 0,
        })
        .then(function () {
          if (b.querySelector('[name=status]').value !== p.status) {
            return FX.api.payroll.updateParams(p.id, { status: b.querySelector('[name=status]').value });
          }
        })
        .then(function () {
          m.close();
          U.toast('已保存并重新核算', 'success');
          FX.app.refresh();
        })
        .catch(function (e) {
          U.toast(e.message, 'error');
          btn.disabled = false;
        });
    });
  }

  /* ================================================================== *
   * 5. 系统设置
   * ================================================================== */

  V.aSettings = {
    title: '系统设置',

    load: function (ctx) {
      return Promise.all([FX.api.settings.get(), FX.api.data.info()]).then(function (res) {
        return { s: res[0], info: res[1] };
      });
    },

    html: function (d, ctx) {
      var s = d.s;
      var holidays = s.holidays
        .slice()
        .sort(function (a, b) {
          return a.date < b.date ? -1 : 1;
        })
        .map(function (h) {
          return (
            '<div class="list-row">' +
            '<div class="grow"><b>' + h.date + '</b><span>' + U.esc(h.name) + ' · ' +
            (h.type === 'workday' ? '调休上班' : '法定节假日') + '</span></div>' +
            '<button class="icon-btn danger" data-hdel="' + h.date + '" title="删除">' + U.icon('trash', 15) + '</button>' +
            '</div>'
          );
        })
        .join('');

      var depts = s.departments
        .map(function (x) {
          return (
            '<div class="list-row"><div class="grow"><b>' + U.esc(x) + '</b></div>' +
            '<button class="icon-btn danger" data-ddel="' + U.esc(x) + '" title="删除">' + U.icon('trash', 15) + '</button></div>'
          );
        })
        .join('');

      return (
        '<div class="page-head"><div><h1>系统设置</h1>' +
        '<p class="sub">考勤时间、加班规则、薪资参数与节假日配置，修改后对新生成数据生效</p></div>' +
        '<div class="head-actions"><button class="btn" data-act="save">' + U.icon('check', 15) + '保存设置</button></div></div>' +

        '<form id="setForm">' +
        '<div class="stack">' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('clock', 16) + '考勤时间与规则</h2></div>' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">上班时间</span><input class="input" type="time" name="workStart" value="' + s.workStart + '" /></label>' +
        '<label class="field"><span class="field-label">下班时间</span><input class="input" type="time" name="workEnd" value="' + s.workEnd + '" /></label>' +
        '<label class="field"><span class="field-label">每日标准工时（小时）</span><input class="input" type="number" min="1" max="24" step="0.5" name="standardHours" value="' + s.standardHours + '" /></label>' +
        '<label class="field"><span class="field-label">午休扣除（分钟）</span><input class="input" type="number" min="0" max="180" step="10" name="breakMinutes" value="' + s.breakMinutes + '" />' +
        '<span class="field-hint">工时超过 6 小时时自动扣除</span></label>' +
        '<label class="field"><span class="field-label">迟到宽限（分钟）</span><input class="input" type="number" min="0" max="60" name="lateGrace" value="' + s.lateGrace + '" /></label>' +
        '<label class="field"><span class="field-label">早退宽限（分钟）</span><input class="input" type="number" min="0" max="60" name="earlyGrace" value="' + s.earlyGrace + '" /></label>' +
        '<label class="field"><span class="field-label">允许补卡期限（月）</span><input class="input" type="number" min="0" max="12" name="allowMakeupMonths" value="' + s.allowMakeupMonths + '" /></label>' +
        '<label class="field"><span class="field-label">月计薪天数</span><input class="input" type="number" min="1" max="31" step="0.25" name="monthlyDays" value="' + s.monthlyDays + '" />' +
        '<span class="field-hint">用于日工资折算，常规为 21.75</span></label>' +
        '</div></div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('banknote', 16) + '薪资与加班规则</h2></div>' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">全勤奖（元/月）</span><input class="input" type="number" min="0" step="50" name="fullAttendanceBonus" value="' + s.fullAttendanceBonus + '" /></label>' +
        '<label class="field"><span class="field-label">缺勤扣款倍数（日工资）</span><input class="input" type="number" min="0" max="5" step="0.5" name="absentDeductDays" value="' + s.absentDeductDays + '" /></label>' +
        '<label class="field"><span class="field-label">工作日加班倍率</span><input class="input" type="number" min="1" max="5" step="0.1" name="overtimeWeekday" value="' + s.overtimeWeekday + '" /></label>' +
        '<label class="field"><span class="field-label">周末加班倍率</span><input class="input" type="number" min="1" max="5" step="0.1" name="overtimeWeekend" value="' + s.overtimeWeekend + '" /></label>' +
        '<label class="field"><span class="field-label">法定节假日倍率</span><input class="input" type="number" min="1" max="5" step="0.1" name="overtimeHoliday" value="' + s.overtimeHoliday + '" /></label>' +
        '<label class="field"><span class="field-label">迟到扣款（元/分钟）</span><input class="input" type="number" min="0" step="0.5" name="lateDeductPerMin" value="' + s.lateDeductPerMin + '" /></label>' +
        '<label class="field"><span class="field-label">早退扣款（元/分钟）</span><input class="input" type="number" min="0" step="0.5" name="earlyDeductPerMin" value="' + s.earlyDeductPerMin + '" /></label>' +
        '</div>' +
        '<div class="notice warn" style="margin-top:14px">' + U.icon('alert', 16) +
        '<div>法定节假日加班应按不低于 300% 另行支付（即当日合计不低于 400%），请结合实际用工制度与当地规定设置倍率。</div></div>' +
        '</div>' +

        '<div class="grid grid-2" style="align-items:start">' +
        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('calendar', 16) + '节假日配置</h2></div>' +
        '<div class="row" style="margin-bottom:10px">' +
        '<input class="input" type="date" name="hDate" style="flex:1;min-width:130px" />' +
        '<input class="input" name="hName" placeholder="节日名称" style="flex:1;min-width:100px" />' +
        '<select class="select" name="hType" style="width:120px">' +
        '<option value="holiday">法定节假日</option><option value="workday">调休上班</option></select>' +
        '<button class="btn btn-sm" type="button" data-addh>' + U.icon('plus', 14) + '</button>' +
        '</div>' +
        (holidays || '<p class="tiny muted">尚未配置节假日，所有周末按休息日计算。</p>') +
        '<p class="tiny muted" style="margin-top:8px">示例数据可在上线前按实际放假安排替换。</p>' +
        '</div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('building', 16) + '部门管理</h2></div>' +
        '<div class="row" style="margin-bottom:10px">' +
        '<input class="input" name="dName" placeholder="新增部门名称" style="flex:1" />' +
        '<button class="btn btn-sm" type="button" data-addd>' + U.icon('plus', 14) + '</button>' +
        '</div>' +
        (depts || '<p class="tiny muted">暂无部门</p>') +
        '</div>' +
        '</div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('shield', 16) + '数据管理</h2></div>' +
        '<div class="grid grid-3" style="align-items:center">' +
        '<div><div class="tiny muted">员工 / 考勤 / 工资单</div><b>' + d.info.users + ' / ' + d.info.attendance + ' / ' + d.info.payrolls + '</b></div>' +
        '<div><div class="tiny muted">本地存储占用</div><b>' + (d.info.size / 1024).toFixed(1) + ' KB</b></div>' +
        '<div class="row" style="justify-content:flex-end;gap:8px">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-act="dump">' + U.icon('download', 14) + '导出数据</button>' +
        '<button class="btn btn-danger-ghost btn-sm" type="button" data-act="reset">' + U.icon('refresh', 14) + '重置演示数据</button>' +
        '</div></div>' +
        '<p class="tiny muted" style="margin-top:10px">数据保存在浏览器 localStorage 中。清空浏览器缓存会导致数据丢失，重要数据请定期导出。</p>' +
        '</div>' +

        '</div></form>'
      );
    },

    mount: function (root, d, ctx) {
      var form = root.querySelector('#setForm');
      var holidays = d.s.holidays.slice();
      var depts = d.s.departments.slice();

      function collect() {
        var num = function (n) {
          return Number(form.elements[n].value) || 0;
        };
        return {
          workStart: form.elements.workStart.value || '09:00',
          workEnd: form.elements.workEnd.value || '18:00',
          standardHours: num('standardHours') || 8,
          breakMinutes: num('breakMinutes'),
          lateGrace: num('lateGrace'),
          earlyGrace: num('earlyGrace'),
          allowMakeupMonths: num('allowMakeupMonths'),
          monthlyDays: num('monthlyDays') || 21.75,
          fullAttendanceBonus: num('fullAttendanceBonus'),
          absentDeductDays: num('absentDeductDays'),
          overtimeWeekday: num('overtimeWeekday') || 1.5,
          overtimeWeekend: num('overtimeWeekend') || 2,
          overtimeHoliday: num('overtimeHoliday') || 3,
          lateDeductPerMin: num('lateDeductPerMin'),
          earlyDeductPerMin: num('earlyDeductPerMin'),
          holidays: holidays,
          departments: depts,
        };
      }

      root.querySelector('[data-act="save"]').addEventListener('click', function () {
        var btn = root.querySelector('[data-act="save"]');
        btn.disabled = true;
        FX.api.settings
          .save(collect())
          .then(function () {
            U.toast('设置已保存', 'success');
            FX.app.refreshSettings();
            FX.app.refresh();
          })
          .catch(function (e) {
            U.toast(e.message, 'error');
          })
          .then(function () {
            btn.disabled = false;
          });
      });

      root.querySelector('[data-addh]').addEventListener('click', function () {
        var date = form.elements.hDate.value;
        var name = form.elements.hName.value.trim();
        var type = form.elements.hType.value;
        if (!date) return U.toast('请选择日期', 'error');
        if (!name) return U.toast('请填写节日名称', 'error');
        if (holidays.some(function (h) { return h.date === date; })) return U.toast('该日期已配置', 'error');
        holidays.push({ date: date, name: name, type: type });
        FX.api.settings.save(Object.assign(collect(), { holidays: holidays })).then(function () {
          U.toast('已添加节假日', 'success');
          FX.app.refreshSettings();
          FX.app.refresh();
        });
      });

      root.querySelectorAll('[data-hdel]').forEach(function (b) {
        b.addEventListener('click', function () {
          holidays = holidays.filter(function (h) {
            return h.date !== b.dataset.hdel;
          });
          FX.api.settings.save(Object.assign(collect(), { holidays: holidays })).then(function () {
            U.toast('已删除', 'success');
            FX.app.refreshSettings();
            FX.app.refresh();
          });
        });
      });

      root.querySelector('[data-addd]').addEventListener('click', function () {
        var name = form.elements.dName.value.trim();
        if (!name) return U.toast('请输入部门名称', 'error');
        if (depts.indexOf(name) > -1) return U.toast('部门已存在', 'error');
        depts.push(name);
        FX.api.settings.save(Object.assign(collect(), { departments: depts })).then(function () {
          U.toast('已添加部门', 'success');
          FX.app.refreshSettings();
          FX.app.refresh();
        });
      });

      root.querySelectorAll('[data-ddel]').forEach(function (b) {
        b.addEventListener('click', function () {
          depts = depts.filter(function (x) {
            return x !== b.dataset.ddel;
          });
          FX.api.settings.save(Object.assign(collect(), { departments: depts })).then(function () {
            U.toast('已删除部门', 'success');
            FX.app.refreshSettings();
            FX.app.refresh();
          });
        });
      });

      root.querySelector('[data-act="dump"]').addEventListener('click', function () {
        FX.api.data.exportAll().then(function (json) {
          var blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'fanxin-attendance-backup-' + U.today() + '.json';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () {
            URL.revokeObjectURL(url);
          }, 1000);
          U.toast('数据已导出', 'success');
        });
      });

      root.querySelector('[data-act="reset"]').addEventListener('click', function () {
        U.confirm({
          title: '重置演示数据',
          body: '将清空当前所有员工、考勤与工资数据，并恢复为初始演示数据。此操作不可恢复，确定继续吗？',
          okText: '确认重置',
          danger: true,
        }).then(function (ok) {
          if (!ok) return;
          FX.api.data.reset().then(function () {
            U.toast('已重置为演示数据，请重新登录', 'success');
            setTimeout(function () {
              FX.store.clearToken();
              FX.app.go('#/login', true);
            }, 600);
          });
        });
      });
    },
  };

  /* ================================================================== *
   * 6. 账号设置（管理员本人）
   * ================================================================== */

  V.aAccount = {
    title: '账号设置',

    load: function (ctx) {
      return Promise.all([FX.api.settings.get(), FX.api.data.info()]).then(function (res) {
        var info = res[1];
        return { s: res[0], info: info, session: FX.store.sessionInfo() };
      });
    },

    html: function (d, ctx) {
      var u = ctx.user;
      var exp = d.session && d.session.exp ? new Date(d.session.exp) : null;
      var expTxt = exp
        ? U.dateStr(exp) + ' ' + U.pad(exp.getHours()) + ':' + U.pad(exp.getMinutes())
        : '—';
      var created = (u.createdAt || '').slice(0, 10) || '—';
      var ua = navigator.userAgent;
      var browser = /Edg\//.test(ua)
        ? 'Microsoft Edge'
        : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
        ? 'Safari'
        : /Firefox\//.test(ua)
        ? 'Firefox'
        : '未知浏览器';
      var isMobile = /Mobile|Android|iPhone/.test(ua);

      return (
        '<div class="page-head"><div><h1>账号设置</h1>' +
        '<p class="sub">维护本人资料与登录密码，查看当前登录状态</p></div>' +
        '<div class="head-actions">' +
        '<button class="btn btn-ghost" data-act="logout">' + U.icon('logout', 15) + '退出登录</button>' +
        '</div></div>' +

        '<div class="grid grid-3" style="align-items:start">' +

        /* 左：账号信息 */
        '<div class="card" style="text-align:center">' +
        '<div class="avatar lg" style="margin:6px auto 12px">' + U.esc((u.name || '?').slice(0, 1)) + '</div>' +
        '<h2 style="font-size:18px">' + U.esc(u.name) + '</h2>' +
        '<p class="tiny muted" style="margin-top:2px">' + U.esc(u.position || '管理员') + ' · ' + U.esc(u.department || '-') + '</p>' +
        '<div style="margin:12px 0"><span class="badge badge-role">' + U.icon('shield', 12) + ' 系统管理员</span></div>' +
        '<div class="divider"></div>' +
        '<div class="stat-line"><span>登录账号</span><b>' + U.esc(u.username) + '</b></div>' +
        '<div class="stat-line"><span>手机号</span><b>' + U.esc(u.phone || '未填写') + '</b></div>' +
        '<div class="stat-line"><span>邮箱</span><b>' + U.esc(u.email || '未填写') + '</b></div>' +
        '<div class="stat-line"><span>建档时间</span><b>' + created + '</b></div>' +
        '<div class="stat-line"><span>登录有效期至</span><b>' + expTxt + '</b></div>' +
        '<div class="divider"></div>' +
        '<div class="row between"><span class="tiny muted">系统账号</span><b>' + d.info.users + ' 个</b></div>' +
        '<div class="row between" style="margin-top:6px"><span class="tiny muted">考勤记录</span><b>' + d.info.attendance + ' 条</b></div>' +
        '</div>' +

        /* 右：资料 / 密码 / 会话 */
        '<div class="stack span-2">' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('user', 16) + '基本资料</h2>' +
        '<span class="hint">姓名会显示在操作记录中</span></div>' +
        '<form id="accProfile">' +
        '<div class="form-grid">' +
        '<label class="field"><span class="field-label">姓名</span>' +
        '<input class="input" name="name" value="' + U.esc(u.name) + '" /></label>' +
        '<label class="field"><span class="field-label">岗位</span>' +
        '<input class="input" name="position" value="' + U.esc(u.position || '') + '" /></label>' +
        '<label class="field"><span class="field-label">手机号</span>' +
        '<input class="input" name="phone" value="' + U.esc(u.phone || '') + '" placeholder="用于找回密码" /></label>' +
        '<label class="field"><span class="field-label">邮箱</span>' +
        '<input class="input" name="email" value="' + U.esc(u.email || '') + '" /></label>' +
        '<label class="field"><span class="field-label">所属部门</span>' +
        '<input class="input" value="' + U.esc(u.department || '') + '" disabled />' +
        '<span class="field-hint">部门与角色由超级管理员维护</span></label>' +
        '<label class="field"><span class="field-label">登录账号</span>' +
        '<input class="input" value="' + U.esc(u.username) + '" disabled />' +
        '<span class="field-hint">账号创建后不可修改</span></label>' +
        '</div>' +
        '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
        '<button class="btn" type="submit">保存资料</button></div>' +
        '</form></div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('lock', 16) + '修改密码</h2>' +
        '<span class="hint">修改后下次登录生效</span></div>' +
        '<form id="accPwd">' +
        '<div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
        '<label class="field"><span class="field-label">当前密码</span>' +
        '<input class="input" type="password" name="oldPwd" autocomplete="current-password" placeholder="请输入当前密码" /></label>' +
        '<label class="field"><span class="field-label">新密码</span>' +
        '<input class="input" type="password" name="newPwd" autocomplete="new-password" placeholder="至少 6 位" /></label>' +
        '<label class="field"><span class="field-label">确认新密码</span>' +
        '<input class="input" type="password" name="newPwd2" autocomplete="new-password" placeholder="再次输入新密码" /></label>' +
        '</div>' +
        '<div class="notice" style="margin-top:12px">' + U.icon('shield', 16) +
        '<div>建议使用字母 + 数字组合并定期更换；多人共用设备时请在使用完毕后退出登录。</div></div>' +
        '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
        '<button class="btn btn-ghost" type="submit">更新密码</button></div>' +
        '</form></div>' +

        '<div class="card">' +
        '<div class="card-head"><h2>' + U.icon('shield', 16) + '登录状态</h2></div>' +
        '<div class="stat-line"><span>当前设备</span><b>' + browser + (isMobile ? ' · 移动端' : ' · 桌面端') + '</b></div>' +
        '<div class="stat-line"><span>会话凭证</span><b>Token（7 天有效）</b></div>' +
        '<div class="stat-line"><span>有效期至</span><b>' + expTxt + '</b></div>' +
        '<div class="stat-line"><span>数据存储</span><b>浏览器本地（' + (d.info.size / 1024).toFixed(1) + ' KB）</b></div>' +
        '<p class="tiny muted" style="margin-top:10px">如需在其它设备登录，直接使用同一账号即可；退出登录会立即清除本机会话凭证。</p>' +
        '</div>' +

        '</div></div>'
      );
    },

    mount: function (root, d, ctx) {
      var form = root.querySelector('#accProfile');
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
            U.toast(err.message || '保存失败', 'error');
          })
          .then(function () {
            btn.disabled = false;
          });
      });

      var pwd = root.querySelector('#accPwd');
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
            U.toast('密码已更新，下次登录请使用新密码', 'success');
            pwd.reset();
          })
          .catch(function (err) {
            U.toast(err.message || '修改失败', 'error');
          })
          .then(function () {
            btn.disabled = false;
          });
      });

      root.querySelector('[data-act="logout"]').addEventListener('click', function () {
        U.confirm({ title: '退出登录', body: '确定要退出当前账号吗？', okText: '退出' }).then(function (ok) {
          if (ok) FX.app.logout();
        });
      });
    },
  };

})();
