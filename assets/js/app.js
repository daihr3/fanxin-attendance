/**
 * app.js —— 应用入口：布局壳层 + 哈希路由 + 登录态守卫
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;
  var V = FX.views;

  /* ---------------- 导航配置 ---------------- */

  var NAV = {
    employee: [
      { path: '/e/home', label: '打卡中心', icon: 'home', title: '打卡中心' },
      { path: '/e/calendar', label: '月历考勤', icon: 'calendar', title: '月历考勤' },
      { path: '/e/records', label: '打卡记录', icon: 'list', title: '打卡记录' },
      { path: '/e/payroll', label: '我的工资', icon: 'wallet', title: '我的工资' },
      { path: '/e/profile', label: '个人中心', icon: 'user', title: '个人中心' },
    ],
    admin: [
      { path: '/a/dashboard', label: '数据概览', icon: 'chart', title: '数据概览' },
      { path: '/a/employees', label: '员工管理', icon: 'users', title: '员工管理' },
      { path: '/a/attendance', label: '考勤管理', icon: 'clipboard', title: '考勤管理' },
      { path: '/a/payroll', label: '工资管理', icon: 'wallet', title: '工资管理' },
      { path: '/a/settings', label: '系统设置', icon: 'settings', title: '系统设置' },
      { path: '/a/account', label: '账号设置', icon: 'user', title: '账号设置' },
    ],
  };

  var VIEWS = {
    '/e/home': V.empHome,
    '/e/calendar': V.empCalendar,
    '/e/records': V.empRecords,
    '/e/payroll': V.empPayroll,
    '/e/profile': V.empProfile,
    '/a/dashboard': V.aDashboard,
    '/a/employees': V.aEmployees,
    '/a/attendance': V.aAttendance,
    '/a/payroll': V.aPayroll,
    '/a/settings': V.aSettings,
    '/a/account': V.aAccount,
  };

  /* ---------------- 应用状态 ---------------- */

  var App = (FX.app = {
    user: null,
    settings: null,
    route: { path: '/login', query: {} },
    cleanup: null,
    busy: false,
  });

  function homeOf(user) {
    return user && user.role === 'admin' ? '#/a/dashboard' : '#/e/home';
  }

  /* ---------------- 哈希解析 ---------------- */

  function parseHash() {
    var raw = location.hash.replace(/^#/, '') || '/login';
    var qi = raw.indexOf('?');
    var path = qi > -1 ? raw.slice(0, qi) : raw;
    var query = {};
    if (qi > -1) {
      raw
        .slice(qi + 1)
        .split('&')
        .forEach(function (kv) {
          if (!kv) return;
          var i = kv.indexOf('=');
          var k = i > -1 ? kv.slice(0, i) : kv;
          var v = i > -1 ? kv.slice(i + 1) : '';
          try {
            query[decodeURIComponent(k)] = decodeURIComponent(v);
          } catch (e) {
            query[k] = v;
          }
        });
    }
    return { path: path, query: query };
  }

  /* ---------------- 布局 ---------------- */

  function layoutHtml(user, activePath) {
    var nav = NAV[user.role] || [];
    var items = nav
      .map(function (n) {
        return (
          '<a class="nav-item' + (n.path === activePath ? ' active' : '') + '" href="#' + n.path + '">' +
          U.icon(n.icon, 18) +
          '<span class="nav-label">' + n.label + '</span>' +
          '</a>'
        );
      })
      .join('');

    return (
      '<div class="app">' +
      '<aside class="sidebar">' +
      '<div class="brand"><div class="brand-mark">梵</div>' +
      '<div class="brand-text"><b>梵欣考勤</b><span>' + (user.role === 'admin' ? '管理后台' : '员工工作台') + '</span></div></div>' +
      '<nav class="sidebar-nav">' + items + '</nav>' +
      '<div class="sidebar-foot">' +
      '<div class="sync-badge" style="padding:0 8px 8px"></div>' +
      '<div class="side-user">' +
      '<div class="avatar">' + U.esc((user.name || '?').slice(0, 1)) + '</div>' +
      '<div class="meta"><b>' + U.esc(user.name) + '</b><span>' +
      (user.role === 'admin' ? '管理员' : U.esc(user.position || '员工')) + '</span></div>' +
      '<button class="icon-btn" data-act="logout" title="退出登录">' + U.icon('logout', 17) + '</button>' +
      '</div></div>' +
      '</aside>' +
      '<div class="main">' +
      '<header class="topbar">' +
      '<div class="brand"><div class="brand-mark" style="width:30px;height:30px;border-radius:9px;font-size:13px">梵</div>' +
      '<div class="brand-text"><b style="font-size:14px">梵欣考勤</b></div></div>' +
      '<div class="row" style="gap:6px">' +
      '<div class="sync-badge"></div>' +
      '<button class="icon-btn" data-act="logout" title="退出登录" aria-label="退出登录">' + U.icon('logout', 18) + '</button>' +
      '</div>' +
      '</header>' +
      '<main class="content" id="view"><div class="boot"><div><div class="spinner"></div>加载中…</div></div></main>' +
      '</div>' +
      '</div>'
    );
  }

  /* ---------------- 渲染 ---------------- */

  App.render = function () {
    var appRoot = document.getElementById('app');
    var route = parseHash();
    App.route = route;

    // 未登录 → 登录页
    if (!App.user) {
      if (route.path !== '/login') {
        location.replace('#/login');
        return;
      }
      FX.authView.reset();
      appRoot.innerHTML = '';
      FX.authView.render(appRoot);
      return;
    }

    // 已登录访问登录页 → 回首页
    if (route.path === '/login') {
      location.replace(homeOf(App.user));
      return;
    }

    var prefix = App.user.role === 'admin' ? '/a/' : '/e/';
    if (route.path.indexOf(prefix) !== 0 || !VIEWS[route.path]) {
      location.replace(homeOf(App.user));
      return;
    }

    // 布局只渲染一次，随后替换内容区
    var shell = appRoot.querySelector('.app');
    if (!shell) {
      appRoot.innerHTML = layoutHtml(App.user, route.path);
      bindShell(appRoot);
      if (App.renderSyncBadge) App.renderSyncBadge();
    } else {
      appRoot.querySelectorAll('.nav-item').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('href') === '#' + route.path);
      });
    }

    var view = VIEWS[route.path];
    var content = appRoot.querySelector('#view');
    document.title = (view.title || '工作台') + ' · 梵欣考勤';

    if (typeof App.cleanup === 'function') {
      try {
        App.cleanup();
      } catch (e) {
        /* ignore */
      }
      App.cleanup = null;
    }

    var ctx = {
      user: App.user,
      settings: App.settings,
      query: route.query,
    };

    var seq = (App._seq = (App._seq || 0) + 1);
    content.innerHTML =
      '<div class="boot" style="min-height:220px"><div><div class="spinner"></div>加载中…</div></div>';

    Promise.resolve(view.load(ctx))
      .then(function (data) {
        // 加载期间用户可能已切换路由，过期响应直接丢弃
        if (seq !== App._seq) return;
        content.innerHTML = view.html(data, ctx);
        var ret = view.mount ? view.mount(content, data, ctx) : null;
        App.cleanup = typeof ret === 'function' ? ret : null;
        window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
        content.querySelectorAll('[data-go]').forEach(function (b) {
          if (b.dataset.bound) return;
          b.dataset.bound = '1';
          b.addEventListener('click', function () {
            App.go(b.dataset.go);
          });
        });
      })
      .catch(function (err) {
        if (err && (err.code === 'UNAUTHORIZED' || err.code === 'FORBIDDEN')) {
          U.toast(err.message || '登录状态已失效', 'error');
          App.logout();
          return;
        }
        content.innerHTML =
          '<div class="card" style="margin-top:20px"><div class="empty">' +
          '<div class="empty-ico">' + U.icon('alert', 22) + '</div>' +
          '<b>数据加载失败</b><p>' + U.esc((err && err.message) || '请稍后重试') + '</p>' +
          '<button class="btn btn-ghost btn-sm" style="margin-top:12px" onclick="location.reload()">重新加载</button>' +
          '</div></div>';
      });
  };

  function bindShell(appRoot) {
    appRoot.querySelectorAll('[data-act="logout"]').forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirm({
          title: '退出登录',
          body: '确定要退出当前账号吗？',
          okText: '退出',
        }).then(function (ok) {
          if (ok) App.logout();
        });
      });
    });
  }

  /* ---------------- 跳转 / 刷新 ---------------- */

  App.go = function (hash, force) {
    var target = hash.charAt(0) === '#' ? hash : '#' + hash;
    if (force || location.hash === target) {
      if (location.hash !== target) location.hash = target;
      else App.render();
    } else {
      location.hash = target;
    }
  };

  App.refresh = function () {
    App.render();
  };

  App.refreshSettings = function () {
    App.settings = JSON.parse(JSON.stringify(FX.store.settings()));
  };

  App.setUser = function (user) {
    App.user = user;
  };

  App.enter = function (user) {
    App.user = user;
    App.refreshSettings();
    if (App.mode === 'remote') FX.sync.start();
    var target = homeOf(user);
    // 布局壳层需要重建（登录页与后台布局结构不同）
    document.getElementById('app').innerHTML = '';
    if (location.hash === target) App.render();
    else location.hash = target; // 触发 hashchange → render
  };

  App.logout = function () {
    FX.api.auth.logout().then(function () {
      App.user = null;
      App.cleanup = null;
      location.hash = '/login';
      var appRoot = document.getElementById('app');
      appRoot.innerHTML = '';
      FX.authView.reset();
      FX.authView.render(appRoot);
    });
  };

  /* ---------------- 启动 ---------------- */

  App.renderSyncBadge = function () {
    if (FX.syncBadge) FX.syncBadge.render();
  };

  /** 探测是否部署在带 Functions 的环境：有 /api/health 就是远程同步模式 */
  function detectMode() {
    if (location.protocol === 'file:') return Promise.resolve('local');
    return fetch('/api/health', { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) return false;
        // 有些静态托管会把未知路径回退成 index.html，必须校验响应确实是我们的 JSON
        return r.text().then(function (t) {
          try {
            return JSON.parse(t).ok === true;
          } catch (e) {
            return false;
          }
        });
      })
      .catch(function () {
        return false;
      })
      .then(function (ok) {
        return ok ? 'remote' : 'local';
      });
  }

  function boot() {
    FX.store.init();

    detectMode().then(function (mode) {
      App.mode = mode;
      FX.store.setMode(mode);
      if (mode === 'local') FX.store.ensureDemo();
      App.settings = JSON.parse(JSON.stringify(FX.store.settings()));

      var user = FX.store.currentUser();
      if (user) {
        App.user = user;
        if (!location.hash || location.hash === '#/login') {
          location.replace(homeOf(user));
        }
      } else if (!location.hash) {
        location.replace('#/login');
      }

      window.addEventListener('hashchange', function () {
        App.render();
      });

      // 远程模式：先拉一次增量，再渲染，避免首屏空白
      if (mode === 'remote' && user) {
        FX.sync.start().then(function () {
          App.settings = JSON.parse(JSON.stringify(FX.store.settings()));
          App.render();
        });
      } else {
        App.render();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
