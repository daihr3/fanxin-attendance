/**
 * auth.js —— 登录、注册、找回密码
 * 页面为全屏独立布局，不走后台侧边栏
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;

  var mode = 'login'; // login | register | forgot
  var role = 'employee'; // employee | admin

  function shell(inner) {
    return (
      '<div class="auth">' +
      '<aside class="auth-side">' +
      '<div class="brand">' +
      '<div class="brand-mark">梵</div>' +
      '<div class="brand-text"><b>梵欣考勤</b><span>FANXIN ATTENDANCE</span></div>' +
      '</div>' +
      '<div class="auth-hero">' +
      '<h2>让考勤与薪资核算<br/>回归简单</h2>' +
      '<p>一站式员工打卡、排班考勤、工资核算与成本统计。数据实时同步，规则灵活配置，让每一分钟的工作都被准确记录。</p>' +
      '<div class="auth-feats">' +
      feat('clock', '一键上下班打卡', '自动记录精确时间，迟到早退实时判定') +
      feat('calendar', '月历考勤视图', '每日状态一目了然，支持历史补卡') +
      feat('wallet', '工资自动核算', '底薪时薪 + 加班倍率 + 全勤扣款，一键出表') +
      '</div>' +
      '</div>' +
      '<div class="foot">© 2026 梵欣科技 · 员工考勤与工资核算系统</div>' +
      '</aside>' +
      '<main class="auth-main"><div class="auth-box">' +
      inner +
      '</div></main>' +
      '</div>'
    );
  }

  function feat(ico, title, desc) {
    return (
      '<div class="auth-feat"><span class="fi">' +
      U.icon(ico, 14) +
      '</span><div><b>' +
      U.esc(title) +
      '</b><br/><span style="opacity:.72">' +
      U.esc(desc) +
      '</span></div></div>'
    );
  }

  /* ------------------------------------------------------------------ *
   * 登录
   * ------------------------------------------------------------------ */
  function loginView() {
    return (
      '<h1>欢迎回来</h1>' +
      '<p class="desc">请选择身份并登录你的工作台</p>' +
      '<div class="auth-tabs" id="roleTabs">' +
      '<button type="button" data-role="employee" class="' +
      (role === 'employee' ? 'active' : '') +
      '">' + U.icon('user', 15) + '员工登录</button>' +
      '<button type="button" data-role="admin" class="' +
      (role === 'admin' ? 'active' : '') +
      '">' + U.icon('shield', 15) + '管理员登录</button>' +
      '</div>' +
      '<form class="auth-form" id="loginForm" novalidate>' +
      '<div class="auth-error" id="authError">' + U.icon('alert', 15) + '<span></span></div>' +
      U.field('账号', '<input class="input" name="username" autocomplete="username" placeholder="请输入登录账号" />') +
      U.field('密码', '<input class="input" name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" />') +
      '<div class="auth-links"><label class="row" style="gap:6px;font-size:12.5px;cursor:pointer">' +
      '<input type="checkbox" name="remember" checked style="accent-color:#2563eb" /> 记住账号</label>' +
      '<a data-go="forgot">忘记密码？</a></div>' +
      '<button class="btn btn-lg btn-block" type="submit">登 录</button>' +
      '</form>' +
      '<div class="row between" style="margin-top:16px;font-size:12.5px">' +
      '<span class="muted">还没有账号？</span>' +
      '<a data-go="register">员工自助注册 →</a>' +
      '</div>' +
      '<div class="auth-tip">' +
      '<b>演示账号</b><br/>' +
      '管理员：<code>admin</code> / <code>admin123</code><br/>' +
      '员工：<code>zhangwei</code> / <code>123456</code>（张伟 · 技术部）<br/>' +
      '员工：<code>wangqiang</code> / <code>123456</code>（王强 · 时薪制）' +
      '</div>'
    );
  }

  /* ------------------------------------------------------------------ *
   * 注册
   * ------------------------------------------------------------------ */
  function registerView() {
    var settings = FX.store.settings();
    var depts = settings.departments
      .map(function (d) {
        return '<option value="' + U.esc(d) + '">' + U.esc(d) + '</option>';
      })
      .join('');
    return (
      '<h1>员工注册</h1>' +
      '<p class="desc">创建员工账号，注册后可直接登录打卡</p>' +
      '<form class="auth-form" id="registerForm" novalidate>' +
      '<div class="auth-error" id="authError">' + U.icon('alert', 15) + '<span></span></div>' +
      '<div class="form-grid">' +
      U.field('姓名', '<input class="input" name="name" placeholder="真实姓名" />') +
      U.field('部门', '<select class="select" name="department">' + depts + '</select>') +
      '</div>' +
      U.field('登录账号', '<input class="input" name="username" placeholder="3-20 位字母、数字或下划线" />') +
      '<div class="form-grid">' +
      U.field('登录密码', '<input class="input" name="password" type="password" placeholder="至少 6 位" />') +
      U.field('确认密码', '<input class="input" name="password2" type="password" placeholder="再次输入" />') +
      '</div>' +
      '<div class="form-grid">' +
      U.field('手机号', '<input class="input" name="phone" placeholder="用于找回密码" />') +
      U.field('岗位', '<input class="input" name="position" placeholder="如：前端工程师" />') +
      '</div>' +
      '<p class="tiny muted">注册后薪资参数由管理员在「员工管理」中设置，默认按 6000 元底薪 / 40 元时薪建档。</p>' +
      '<button class="btn btn-lg btn-block" type="submit">创建账号</button>' +
      '</form>' +
      '<div class="row" style="margin-top:16px;font-size:12.5px;justify-content:center">' +
      '<a data-go="login">← 返回登录</a></div>'
    );
  }

  /* ------------------------------------------------------------------ *
   * 找回密码
   * ------------------------------------------------------------------ */
  function forgotView() {
    return (
      '<h1>找回密码</h1>' +
      '<p class="desc">验证账号绑定的手机号后重置密码</p>' +
      '<form class="auth-form" id="forgotForm" novalidate>' +
      '<div class="auth-error" id="authError">' + U.icon('alert', 15) + '<span></span></div>' +
      U.field('登录账号', '<input class="input" name="username" placeholder="请输入账号" />') +
      U.field('预留手机号', '<input class="input" name="phone" placeholder="请输入账号绑定的手机号" />') +
      U.field('新密码', '<input class="input" name="password" type="password" placeholder="至少 6 位" />') +
      U.field('确认新密码', '<input class="input" name="password2" type="password" placeholder="再次输入新密码" />') +
      '<button class="btn btn-lg btn-block" type="submit">重置密码</button>' +
      '</form>' +
      '<div class="row" style="margin-top:16px;font-size:12.5px;justify-content:center">' +
      '<a data-go="login">← 返回登录</a></div>' +
      '<div class="auth-tip">找回密码需要校验账号预留手机号。若手机号已变更，请联系管理员在后台重置。</div>'
    );
  }

  /* ------------------------------------------------------------------ *
   * 渲染与事件
   * ------------------------------------------------------------------ */
  function render(root) {
    var html =
      mode === 'login' ? loginView() : mode === 'register' ? registerView() : forgotView();
    root.innerHTML = shell(html);
    bind(root);
  }

  function showError(root, msg) {
    var box = root.querySelector('#authError');
    if (!box) return;
    box.querySelector('span').textContent = msg;
    box.classList.add('show');
  }

  function hideError(root) {
    var box = root.querySelector('#authError');
    if (box) box.classList.remove('show');
  }

  function val(form, name) {
    var el = form.elements[name];
    return el ? String(el.value || '') : '';
  }

  function bind(root) {
    // 身份切换
    var tabs = root.querySelector('#roleTabs');
    if (tabs) {
      tabs.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-role]');
        if (!btn) return;
        role = btn.dataset.role;
        tabs.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('active', b.dataset.role === role);
        });
        hideError(root);
      });
    }

    // 视图跳转
    root.querySelectorAll('[data-go]').forEach(function (a) {
      a.addEventListener('click', function () {
        mode = a.dataset.go;
        render(root);
      });
    });

    // 登录
    var loginForm = root.querySelector('#loginForm');
    if (loginForm) {
      var remembered = localStorage.getItem('fxatt_last_user') || '';
      if (remembered) loginForm.elements.username.value = remembered;

      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideError(root);
        var btn = loginForm.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.textContent = '登录中…';
        FX.api.auth
          .login({
            username: val(loginForm, 'username'),
            password: val(loginForm, 'password'),
            role: role,
          })
          .then(function (res) {
            if (loginForm.elements.remember.checked) {
              localStorage.setItem('fxatt_last_user', val(loginForm, 'username').trim());
            } else {
              localStorage.removeItem('fxatt_last_user');
            }
            U.toast('登录成功，欢迎回来', 'success');
            FX.app.enter(res.user);
          })
          .catch(function (err) {
            showError(root, err.message || '登录失败');
            btn.disabled = false;
            btn.textContent = '登 录';
          });
      });
    }

    // 注册
    var regForm = root.querySelector('#registerForm');
    if (regForm) {
      regForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideError(root);
        if (val(regForm, 'password') !== val(regForm, 'password2')) {
          showError(root, '两次输入的密码不一致');
          return;
        }
        var btn = regForm.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.textContent = '创建中…';
        FX.api.auth
          .register({
            name: val(regForm, 'name'),
            username: val(regForm, 'username'),
            password: val(regForm, 'password'),
            phone: val(regForm, 'phone'),
            department: val(regForm, 'department'),
            position: val(regForm, 'position'),
          })
          .then(function (res) {
            U.toast('注册成功，已自动登录', 'success');
            FX.app.enter(res.user);
          })
          .catch(function (err) {
            showError(root, err.message || '注册失败');
            btn.disabled = false;
            btn.textContent = '创建账号';
          });
      });
    }

    // 找回密码
    var forgotForm = root.querySelector('#forgotForm');
    if (forgotForm) {
      forgotForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideError(root);
        if (val(forgotForm, 'password') !== val(forgotForm, 'password2')) {
          showError(root, '两次输入的新密码不一致');
          return;
        }
        var btn = forgotForm.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.textContent = '提交中…';
        FX.api.auth
          .resetPassword({
            username: val(forgotForm, 'username'),
            phone: val(forgotForm, 'phone'),
            password: val(forgotForm, 'password'),
          })
          .then(function () {
            U.toast('密码已重置，请使用新密码登录', 'success');
            mode = 'login';
            render(root);
          })
          .catch(function (err) {
            showError(root, err.message || '重置失败');
            btn.disabled = false;
            btn.textContent = '重置密码';
          });
      });
    }
  }

  FX.authView = { render: render, reset: function () { mode = 'login'; } };
})();
