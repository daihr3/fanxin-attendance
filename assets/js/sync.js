/**
 * sync.js —— 多端同步引擎（本地优先 + 增量同步 + 乐观锁冲突处理）
 *
 * 工作模型
 *   1. 读：永远先读本地缓存（即 store.js 里的 db），所以界面永远不等待网络。
 *   2. 写：先改本地（乐观更新）→ 写入待同步队列 → 后台批量推送到服务端。
 *   3. 同步：每 4 秒（页面可见时）拉一次 changes?since=cursor，把别的设备的改动合并进来；
 *      推送成功后广播 BroadcastChannel，让同浏览器的其它标签页立刻拉取。
 *   4. 冲突：推送时携带 baseRev，服务端 rev 已变则返回 409 与最新版本；
 *      本地不覆盖自己的改动，弹出对比窗口，由人选择「保留我的」或「采用服务器版本」。
 *   5. 离线：队列持久化在 localStorage，恢复网络后自动补传。
 *
 * 对外接口：FX.sync.*（引擎） / FX.remote.*（HTTP）
 */
(function () {
  'use strict';

  var FX = window.FX;
  var U = FX.utils;

  var TOKEN_KEY = 'fxatt_token';
  var CURSOR_KEY = 'fxatt_cursor';
  var QUEUE_KEY = 'fxatt_queue';
  var USER_KEY = 'fxatt_user';
  var POLL_MS = 4000;
  var CONFLICT_KEY = 'fxatt_conflicts';

  /* ================================================================== *
   * 一、状态与事件
   * ================================================================== */

  var state = (FX.syncState = {
    online: true,
    syncing: false,
    pending: 0,
    conflicts: 0,
    lastSyncAt: '',
    cursor: 0,
    error: '',
  });

  var listeners = {};
  function on(evt, fn) {
    (listeners[evt] = listeners[evt] || []).push(fn);
  }
  function emit(evt, payload) {
    (listeners[evt] || []).forEach(function (fn) {
      try {
        fn(payload);
      } catch (e) {
        /* 单个监听器异常不影响同步 */
      }
    });
  }

  function readJSON(key, dft) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : dft;
    } catch (e) {
      return dft;
    }
  }
  function writeJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      /* ignore */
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

  function cachedUser() {
    return readJSON(USER_KEY, null);
  }
  function setCachedUser(u) {
    if (u) writeJSON(USER_KEY, u);
    else {
      try {
        localStorage.removeItem(USER_KEY);
      } catch (e) {}
    }
  }

  function refreshState() {
    var q = readJSON(QUEUE_KEY, []);
    state.pending = q.length;
    state.conflicts = readJSON(CONFLICT_KEY, []).length;
    state.cursor = Number(localStorage.getItem(CURSOR_KEY) || 0);
    emit('state', state);
    if (FX.app && FX.app.renderSyncBadge) FX.app.renderSyncBadge();
  }

  /* ================================================================== *
   * 二、HTTP
   * ================================================================== */

  function request(path, opts) {
    opts = opts || {};
    var headers = { 'content-type': 'application/json' };
    var token = getToken();
    if (token && !opts.noAuth) headers.Authorization = 'Bearer ' + token;

    return fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    })
      .then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch (e) {
            data = null;
          }
          if (!res.ok) {
            var err = new Error((data && data.message) || '请求失败（HTTP ' + res.status + '）');
            err.code = (data && data.code) || 'HTTP_' + res.status;
            err.status = res.status;
            err.details = data && data.details;
            throw err;
          }
          return data || {};
        });
      })
      .catch(function (e) {
        if (e.code) throw e;
        state.online = false;
        var netErr = new Error('网络不可用，改动已暂存，联网后会自动同步');
        netErr.code = 'OFFLINE';
        throw netErr;
      });
  }

  var remote = (FX.remote = {
    login: function (payload) {
      return request('/auth/login', { method: 'POST', body: payload, noAuth: true });
    },
    register: function (payload) {
      return request('/auth/register', { method: 'POST', body: payload, noAuth: true });
    },
    resetPassword: function (payload) {
      return request('/auth/reset-password', { method: 'POST', body: payload, noAuth: true });
    },
    me: function () {
      return request('/auth/me');
    },
    logout: function () {
      return request('/auth/logout', { method: 'POST' });
    },
    changePassword: function (oldPassword, newPassword) {
      return request('/auth/change-password', { method: 'POST', body: { oldPassword: oldPassword, newPassword: newPassword } });
    },
    sessions: function () {
      return request('/auth/sessions');
    },
    updateProfile: function (patch) {
      return request('/auth/profile', { method: 'POST', body: patch });
    },
    health: function () {
      return request('/health', { noAuth: true });
    },
  });

  /* ================================================================== *
   * 三、待同步队列
   * ================================================================== */

  function loadQueue() {
    return readJSON(QUEUE_KEY, []);
  }
  function saveQueue(q) {
    writeJSON(QUEUE_KEY, q);
    refreshState();
  }

  /**
   * 把一次本地修改放进队列
   * @param {string} entity users|attendance|payrolls|settings
   * @param {string} id
   * @param {object|null} data 记录快照；删除时传 null
   * @param {number} baseRev 本地已知的服务器版本号
   * @param {boolean} isDelete
   */
  function enqueue(entity, id, data, baseRev, isDelete, force) {
    var q = loadQueue();
    // 同一记录合并：只保留最后一次改动，baseRev 取最早的那个（用于正确检测冲突）
    var existing = null;
    for (var i = 0; i < q.length; i++) {
      if (q[i].entity === entity && q[i].id === id) {
        existing = q[i];
        break;
      }
    }
    // 默认沿用最早一次改动的基线（这样连续编辑能正确检测冲突）；
    // 冲突解决后需要以服务器最新 rev 重新提交，此时传 force=true 覆盖基线
    var base = existing && !force ? existing.baseRev : Number(baseRev || 0);
    q = q.filter(function (m) {
      return !(m.entity === entity && m.id === id);
    });
    q.push({
      qid: U.uid('q'),
      entity: entity,
      id: id,
      data: data ? JSON.parse(JSON.stringify(data)) : null,
      deleted: !!isDelete,
      baseRev: base,
      at: new Date().toISOString(),
      tries: 0,
    });
    saveQueue(q);
    // 立即尝试推送（失败也无妨，轮询会重试）
    setTimeout(function () {
      push();
    }, 30);
  }

  /** 清掉某条记录的待传队列（冲突「采用服务器版本」时使用） */
  function dropFromQueue(entity, id) {
    saveQueue(
      loadQueue().filter(function (m) {
        return !(m.entity === entity && m.id === id);
      })
    );
  }

  /* ================================================================== *
   * 四、推送
   * ================================================================== */

  var pushing = false;

  function push() {
    if (pushing) return Promise.resolve();
    var q = loadQueue();
    if (!q.length) return Promise.resolve();
    if (!getToken()) return Promise.resolve();

    // 已进入冲突列表的记录暂停重推，等用户决定后再处理
    var held = {};
    conflicts().forEach(function (c) {
      held[c.entity + '|' + c.id] = true;
    });
    q = q.filter(function (m) {
      return !held[m.entity + '|' + m.id];
    });
    if (!q.length) {
      refreshState();
      return Promise.resolve();
    }

    pushing = true;
    state.syncing = true;
    var batch = q.slice(0, 50);

    return request('/sync', {
      method: 'POST',
      body: {
        mutations: batch.map(function (m) {
          return {
            qid: m.qid,
            entity: m.entity,
            id: m.id,
            baseRev: m.baseRev,
            data: m.data,
            deleted: m.deleted,
          };
        }),
      },
    })
      .then(function (res) {
        state.online = true;
        state.error = '';
        // 成功：更新本地 rev，清队列
        (res.applied || []).forEach(function (a) {
          var rec = FX.store.findById(a.entity, a.id);
          if (rec) {
            rec._rev = a.rev;
            FX.store.persistLocal();
          }
        });
        var appliedQids = {};
        (res.applied || []).forEach(function (a) {
          appliedQids[a.qid] = true;
        });
        var errIds = {};
        (res.errors || []).forEach(function (e) {
          errIds[e.entity + '|' + e.id] = e.message;
        });

        var remaining = loadQueue().filter(function (m) {
          if (appliedQids[m.qid]) return false;
          if (errIds[m.entity + '|' + m.id]) return false; // 无权限/非法：丢弃并提示
          return true;
        });
        saveQueue(remaining);

        (res.errors || []).forEach(function (e) {
          U.toast(e.message || '部分改动未通过校验', 'error');
        });

        // 冲突：交给 UI 处理
        (res.conflicts || []).forEach(function (c) {
          registerConflict(c);
        });

        // 拉一次，把自己的写入也纳入游标
        return pull();
      })
      .catch(function (e) {
        if (e.code === 'OFFLINE') {
          state.online = false;
          refreshState();
          return;
        }
        if (e.code === 'UNAUTHORIZED') {
          emit('unauthorized', e);
          return;
        }
        state.error = e.message;
        // 其它错误：增加重试次数，超过 5 次丢弃，避免死循环
        var qq = loadQueue().map(function (m) {
          m.tries = (m.tries || 0) + 1;
          return m;
        });
        saveQueue(
          qq.filter(function (m) {
            return m.tries < 5;
          })
        );
      })
      .then(function () {
        pushing = false;
        state.syncing = false;
        refreshState();
      });
  }

  /* ================================================================== *
   * 五、拉取与合并
   * ================================================================== */

  var pulling = false;

  function pull() {
    if (pulling || !getToken()) return Promise.resolve();
    pulling = true;
    var since = Number(localStorage.getItem(CURSOR_KEY) || 0);

    return request('/sync?since=' + since)
      .then(function (res) {
        state.online = true;
        state.lastSyncAt = new Date().toISOString();
        var queued = {};
        loadQueue().forEach(function (m) {
          queued[m.entity + '|' + m.id] = m;
        });

        var appliedCount = 0;
        (res.changes || []).forEach(function (c) {
          var key = c.entity + '|' + c.id;
          var pending = queued[key];

          // 本地有未推送改动，且服务器版本已经变了 → 冲突（不覆盖本地）
          if (pending && c.rev > pending.baseRev) {
            registerConflict({
              entity: c.entity,
              id: c.id,
              serverRev: c.rev,
              server: c.data,
              deleted: c.op === 'delete',
              from: 'pull',
            });
            return;
          }
          // 本地有未推送改动但服务器版本未变 → 保留本地，等推送
          if (pending) return;

          FX.store.applyRemote(c.entity, c.id, c.data, c.rev, c.op === 'delete');
          appliedCount++;
        });

        try {
          localStorage.setItem(CURSOR_KEY, String(res.cursor || since));
        } catch (e) {}
        state.cursor = Number(res.cursor || since);
        refreshState();

        if (appliedCount > 0) {
          emit('changed', { count: appliedCount });
          broadcast('changed');
        }
        if (res.hasMore) setTimeout(pull, 50);
      })
      .catch(function (e) {
        if (e.code === 'UNAUTHORIZED') emit('unauthorized', e);
        else if (e.code === 'OFFLINE') state.online = false;
        else state.error = e.message;
        refreshState();
      })
      .then(function () {
        pulling = false;
      });
  }

  /* ================================================================== *
   * 六、冲突
   * ================================================================== */

  function registerConflict(c) {
    var list = readJSON(CONFLICT_KEY, []);
    var key = c.entity + '|' + c.id;
    var known = list.filter(function (x) {
      return x.entity + '|' + x.id === key;
    })[0];
    list = list.filter(function (x) {
      return x.entity + '|' + x.id !== key;
    });
    var local = FX.store.findById(c.entity, c.id);
    list.push({
      entity: c.entity,
      id: c.id,
      serverRev: c.serverRev,
      server: c.server,
      deleted: !!c.deleted,
      local: local ? JSON.parse(JSON.stringify(local)) : null,
      at: new Date().toISOString(),
      from: c.from || 'push',
    });
    writeJSON(CONFLICT_KEY, list);
    refreshState();
    // 已知同一版本的冲突不重复提示
    if (known && known.serverRev === c.serverRev) return;
    emit('conflict', c);
    if (FX.syncUI) FX.syncUI.open();
  }

  function resolveConflict(entity, id, choice) {
    var list = readJSON(CONFLICT_KEY, []);
    var item = list.filter(function (x) {
      return x.entity === entity && x.id === id;
    })[0];
    if (!item) return;
    list = list.filter(function (x) {
      return !(x.entity === entity && x.id === id);
    });
    writeJSON(CONFLICT_KEY, list);

    if (choice === 'server') {
      // 采用服务器版本：丢弃本地改动
      dropFromQueue(entity, id);
      FX.store.applyRemote(entity, id, item.server, item.serverRev, item.deleted);
    } else {
      // 保留我的：以服务器最新版本为基线重新提交
      var local = item.local;
      if (local) {
        local._rev = item.serverRev;
        FX.store.applyRemote(entity, id, local, item.serverRev, false);
        enqueue(entity, id, local, item.serverRev, false, true);
      }
    }
    refreshState();
    emit('resolved', { entity: entity, id: id, choice: choice });
    push();
  }

  function conflicts() {
    return readJSON(CONFLICT_KEY, []);
  }

  /* ================================================================== *
   * 七、跨标签页广播
   * ================================================================== */

  var channel = null;
  try {
    channel = new BroadcastChannel('fxatt-sync');
  } catch (e) {
    channel = null;
  }

  function broadcast(type) {
    if (channel) {
      try {
        channel.postMessage({ type: type, at: Date.now() });
      } catch (e) {}
    }
  }

  if (channel) {
    channel.onmessage = function (ev) {
      if (ev.data && ev.data.type === 'changed') pull();
      if (ev.data && ev.data.type === 'conflicted') refreshState();
    };
  }

  // 同一浏览器的 storage 事件兜底（BroadcastChannel 不可用时）
  window.addEventListener('storage', function (e) {
    if (e.key === CURSOR_KEY) pull();
  });

  /* ================================================================== *
   * 八、生命周期
   * ================================================================== */

  var timer = null;

  function tick() {
    if (!getToken()) return;
    if (document.hidden) return;
    pull().then(function () {
      if (loadQueue().length) push();
    });
  }

  function start() {
    stop();
    refreshState();
    var first = pull().then(function () {
      return push();
    });
    timer = setInterval(tick, POLL_MS);
    return first;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) tick();
  });
  window.addEventListener('online', function () {
    state.online = true;
    tick();
  });
  window.addEventListener('offline', function () {
    state.online = false;
    refreshState();
  });

  /* ================================================================== *
   * 九、对外
   * ================================================================== */

  FX.sync = {
    start: start,
    stop: stop,
    pull: pull,
    push: push,
    enqueue: enqueue,
    conflicts: conflicts,
    resolveConflict: resolveConflict,
    on: on,
    state: state,
    getToken: getToken,
    setToken: setToken,
    cachedUser: cachedUser,
    setCachedUser: setCachedUser,
    reset: function () {
      stop();
      setToken('');
      setCachedUser(null);
      try {
        localStorage.removeItem(CURSOR_KEY);
        localStorage.removeItem(QUEUE_KEY);
        localStorage.removeItem(CONFLICT_KEY);
      } catch (e) {}
      refreshState();
    },
    /** 手动触发一次完整对齐：清游标后重新拉取全部可见数据 */
    resync: function () {
      try {
        localStorage.setItem(CURSOR_KEY, '0');
      } catch (e) {}
      return pull();
    },
  };
})();
