/*
 * Comprehensive tests for the isolated Samsung Home button module (web/samsung-home.js) and its integration with
 * web/tv.js and web/data.js, covering all 8 test scenarios for Samsung The Frame QN55LS03D (Tizen 9 / T-PTMDUABC):
 *  1. Normal startup (default disabled vs enabled, Tizen 2 excluded, no background polling on startup)
 *  2. Auto-startup / reopen & Prefs persistence
 *  3. External apps (Globoplay, Netflix, YouTube, Prime Video, multi-ID fallback)
 *  4. Return to Free My TV (port 8001 double-confirmation, homeupdateview, diagnostics)
 *  5. Repeated HOME presses (cooldown and loop-guard circuit breaker)
 *  6. BACK button navigation (inside app, exiting app to Free My TV, and on Free My TV)
 *  7. Launcher failure handling (launchAppControl -> launch fallback, and total failure without loop/crash)
 *  8. Recovery after unexpected termination & corrupted prefs
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');

var SELF = 'FreeMyTVio.FreeMyTV';
var HOME_VIEW = 'com.samsung.tv.homeupdateview';

function loadTv(opts) {
  opts = opts || {};
  var now = 0, queue = [], timers = {}, nextTimer = 1;
  var listeners = {};
  var storage = opts.storage || {};
  var out = {
    asked: [],
    listed: 0,
    back: [],
    appControlCalls: [],
    launchFallbackCalls: [],
    hiddenCalls: 0,
    hidden: false,
    logs: []
  };

  function later(ms, fn) { queue.push({at: now + ms, fn: fn}); }

  function XMLHttpRequest() {}
  XMLHttpRequest.prototype.open = function (method, url) {
    this.method = method;
    this.id = decodeURIComponent(url.split('/').pop());
  };
  XMLHttpRequest.prototype.setRequestHeader = function () {};
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    out.asked.push(x.id);
    var answer = opts.server ? opts.server(x.id, now) : null;
    if (answer === undefined) { later(x.timeout || 1500, function () { if (x.ontimeout) x.ontimeout(); }); return; }
    later(25, function () {
      x.readyState = 4;
      if (answer === 401 || answer === 403) {
        x.status = answer;
        x.responseText = '{"code":' + answer + '}';
      } else if (answer === null) {
        x.status = 404;
        x.responseText = '{"code":404}';
      } else {
        x.status = 200;
        x.responseText = JSON.stringify({id: x.id, running: true, visible: answer});
      }
      if (x.onreadystatechange) x.onreadystatechange();
    });
  };

  var document = {
    documentElement: {className: ''},
    addEventListener: function (ev, fn) {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    }
  };
  Object.defineProperty(document, 'hidden', {get: function () { return out.hidden; }});

  function emit(ev) {
    var list = listeners[ev] || [];
    for (var i = 0; i < list.length; i++) list[i]();
  }

  var application = {
    getCurrentApplication: function () {
      return {
        appInfo: {id: SELF, version: '2.0.0'},
        hide: function () { out.hiddenCalls++; }
      };
    },
    launch: function (id, ok, err) {
      if (id === SELF) {
        out.launchFallbackCalls.push(now);
        if (opts.launchFails) { if (err) err(new Error('launch denied')); return; }
        out.back.push({at: now, via: 'launch'});
        out.hidden = false;
        if (ok) ok();
        return;
      }
      later(1, function () { if (ok) ok(); });
      later(500, function () { if (opts.opens !== false) out.hidden = true; });
    },
    launchAppControl: function (control, id, ok, err) {
      if (id === SELF) {
        out.appControlCalls.push({at: now, op: control.operation});
        if (opts.appControlThrows) throw new Error('appControl threw');
        if (opts.appControlFails) { if (err) err(new Error('appControl failed')); return; }
        out.back.push({at: now, via: 'appcontrol'});
        out.hidden = false;
        if (ok) ok();
      }
    },
    getAppsContext: function (ok, failed) {
      out.listed++;
      var up = opts.homeView ? opts.homeView(now) : false;
      later(5, function () {
        if (up === null) { if (failed) failed(new Error('denied')); }
        else ok(up ? [{appId: 'org.tizen.other'}, {appId: HOME_VIEW}] : [{appId: 'org.tizen.other'}]);
      });
    }
  };

  var ua = opts.ua || 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.0.0 TV Safari/537.36';
  var cfg = opts.config || {homeButton: true};
  cfg.homeNow = function () { return now; };

  var sandbox = {
    window: {
      tizen: opts.noTizen ? undefined : {
        application: application,
        ApplicationControl: function (op) { this.operation = op; }
      },
      CONFIG: cfg
    },
    navigator: {userAgent: ua, language: 'pt-BR'},
    document: document,
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem: function (k, v) { storage[k] = String(v); }
    },
    I18N: {},
    XMLHttpRequest: XMLHttpRequest,
    console: {
      info: function (m) { out.logs.push('INFO ' + m); },
      warn: function (m) { out.logs.push('WARN ' + m); },
      error: function (m) { out.logs.push('ERROR ' + m); }
    },
    setTimeout: function (fn, ms) { later(ms || 0, fn); return 0; },
    clearTimeout: function () {},
    setInterval: function (fn, ms) {
      var id = nextTimer++;
      timers[id] = true;
      (function tick() {
        later(out.hidden ? Math.max(ms, 1000) : ms, function () { if (timers[id]) { fn(); tick(); } });
      })();
      return id;
    },
    clearInterval: function (id) { delete timers[id]; }
  };
  sandbox.window.document = document;
  if (opts.noTizen) delete sandbox.window.tizen;

  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'samsung-home.js'), 'utf8'), sandbox,
    {filename: 'web/samsung-home.js'});
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'tv.js'), 'utf8'), sandbox,
    {filename: 'web/tv.js'});
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'data.js'), 'utf8'), sandbox,
    {filename: 'web/data.js'});

  out.TV = sandbox.TV;
  out.Prefs = sandbox.Prefs;
  out.SamsungHome = sandbox.SamsungHome;
  out.emit = emit;
  out.setHidden = function (v) { out.hidden = v; };
  out.now = function () { return now; };
  out.run = function (until) {
    for (;;) {
      var first = -1;
      for (var i = 0; i < queue.length; i++) if (queue[i].at <= until && (first < 0 || queue[i].at < queue[first].at)) first = i;
      if (first < 0) break;
      var next = queue.splice(first, 1)[0];
      now = next.at;
      next.fn();
    }
    now = until;
  };
  return out;
}

var failures = 0;
function expect(actual, want, label) {
  if (actual === want) return;
  failures++;
  console.error('FAIL ' + label + ': got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(want));
}

function hasEvent(diag, eventName) {
  if (!diag || !diag.logs) return false;
  for (var i = 0; i < diag.logs.length; i++) if (diag.logs[i].event === eventName) return true;
  return false;
}

// 1. Normal startup: disabled by default, excluded on Tizen 2, idle until app launched.
(function () {
  var off = loadTv({config: {}});
  expect(off.TV.canReturnHome, false, '1a. disabled by default (release / samsung_home_button=false)');
  expect(off.TV.homeButtonDiagnostics(), null, '1b. no diagnostics when disabled');
  off.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  off.run(10000);
  expect(off.asked.length + off.listed, 0, '1c. disabled build asks nothing');

  var t2 = loadTv({
    ua: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 2.4.0) AppleWebKit/538.1',
    config: {homeButton: true}
  });
  expect(t2.TV.canReturnHome, false, '1d. Tizen 2 excluded even if flag set');

  var on = loadTv({config: {homeButton: true}});
  expect(on.TV.canReturnHome, true, '1e. enabled on Tizen 9 QN55LS03D');
  on.TV.returnHome(on.Prefs.homeReturns());
  on.run(10000);
  expect(on.asked.length + on.listed, 0, '1f. zero polling on normal startup before launching an external app');
  expect(on.TV.homeButtonDiagnostics().watching, false, '1g. not watching on startup');
})();

// 2. Auto-startup / reopen & Prefs persistence.
(function () {
  var store = {};
  var t = loadTv({config: {homeButton: true}, storage: store});
  expect(t.Prefs.homeReturns(), true, '2a. Prefs.homeReturns defaults to true when built with samsung_home_button');
  t.Prefs.set('homeReturns', false);
  var tRestart = loadTv({config: {homeButton: true}, storage: store});
  expect(tRestart.Prefs.homeReturns(), false, '2b. turning Home button off on TV persists across restarts');
  tRestart.TV.returnHome(tRestart.Prefs.homeReturns());
  tRestart.TV.launch('org.tizen.netflix-app', null, function () {});
  tRestart.run(5000);
  expect(tRestart.asked.length, 0, '2c. persisted off setting performs zero polling');
})();

// 3. External apps: Globoplay (primary + fallback ID), Netflix (both Tizen IDs), YouTube, Prime Video.
(function () {
  // Globoplay primary ID 3202007021424
  var g1 = loadTv({
    server: function (id, now) { return id === '3202007021424' ? now < 10000 : null; }
  });
  g1.TV.returnHome(true);
  g1.TV.launch('org.tizen.globoplayapp', null, function () {});
  g1.run(15000);
  expect(g1.back.length, 1, '3a. Globoplay primary Hub ID returns on Home');

  // Globoplay fallback ID 3201908019022 when primary 404s
  var g2 = loadTv({
    server: function (id, now) { return id === '3201908019022' ? now < 10000 : null; }
  });
  g2.TV.returnHome(true);
  g2.TV.launch('org.tizen.globoplayapp', null, function () {});
  g2.run(15000);
  expect(g2.back.length, 1, '3b. Globoplay fallback Hub ID (3201908019022) returns on Home');

  // Netflix store & alternate IDs
  var nf1 = loadTv({
    server: function (id, now) { return id === '3201907018807' ? now < 8000 : null; }
  });
  nf1.TV.returnHome(true);
  nf1.TV.launch('RN1MCdNq8t.Netflix', null, function () {});
  nf1.run(15000);
  expect(nf1.back.length, 1, '3c. RN1MCdNq8t.Netflix returns via Hub ID 3201907018807');

  var nf2 = loadTv({
    server: function (id, now) { return id === '11101200001' ? now < 8000 : null; }
  });
  nf2.TV.returnHome(true);
  nf2.TV.launch('org.tizen.netflix-app', null, function () {});
  nf2.run(15000);
  expect(nf2.back.length, 1, '3d. org.tizen.netflix-app falls back to 11101200001 when 3201907018807 returns 404');

  // YouTube
  var yt = loadTv({
    server: function (id, now) { return id === '111299001912' ? now < 8000 : null; }
  });
  yt.TV.returnHome(true);
  yt.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  yt.run(15000);
  expect(yt.back.length, 1, '3e. YouTube returns via 111299001912');

  // Prime Video (both IDs)
  var pv = loadTv({
    server: function (id, now) { return id === '3201910019365' ? now < 8000 : null; }
  });
  pv.TV.returnHome(true);
  pv.TV.launch('evKhCgZelL.AmazonIgnitionLauncher2', null, function () {});
  pv.run(15000);
  expect(pv.back.length, 1, '3f. Prime Video (AmazonIgnitionLauncher2) returns via 3201910019365');
})();

// 4. Return to Free My TV: appControl operation/default & diagnostics.
(function () {
  var t = loadTv({
    server: function () { return true; },
    homeView: function (now) { return now >= 6000 && now < 9000; }
  });
  t.TV.returnHome(true);
  t.TV.launch('org.tizen.primevideo', null, function () {});
  t.run(12000);
  expect(t.appControlCalls.length, 1, '4a. launchAppControl called once');
  expect(t.appControlCalls[0].op, 'http://tizen.org/appcontrol/operation/default', '4b. uses default appcontrol operation');
  var diag = t.TV.homeButtonDiagnostics();
  expect(hasEvent(diag, 'watch-start'), true, '4c. diagnostics logged watch-start');
  expect(hasEvent(diag, 'comeback-start'), true, '4d. diagnostics logged comeback-start');
  expect(hasEvent(diag, 'comeback-ok'), true, '4e. diagnostics logged comeback-ok');
})();

// 5. Repeated HOME button presses: cooldown + loop-guard circuit breaker prevent infinite loops.
(function () {
  var returnAt = [5000, 7500, 10000, 12500];
  var step = 0;
  var t = loadTv({
    server: function (id, now) { return now < returnAt[step]; }
  });
  t.TV.returnHome(true);
  // Cycle 1: returns at ~5000ms
  t.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  t.run(6500);
  // Cycle 2: returns at ~7500ms
  step = 1;
  t.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  t.run(9000);
  // Cycle 3: returns at ~10000ms
  step = 2;
  t.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  t.run(11500);
  // Cycle 4 within 15s window: loop guard trips
  step = 3;
  t.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  t.run(14000);
  expect(t.back.length, 3, '5a. loop guard caps rapid returns at 3 within 15s window');
  var diag = t.TV.homeButtonDiagnostics();
  expect(hasEvent(diag, 'loop-guard'), true, '5b. loop-guard event logged');
  expect(diag.loopGuardActive, true, '5c. loopGuardActive reported');

  // After loop window expires, launching works again
  t.run(30000);
  returnAt[3] = 34000;
  t.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  t.run(38000);
  expect(t.back.length, 4, '5d. recovers automatically after loop-guard window');
})();

// 6. BACK button navigation: inside external app, exiting to Free My TV, and on Free My TV itself.
(function () {
  var t = loadTv({
    server: function () { return true; },
    homeView: function () { return false; }
  });
  t.TV.returnHome(true);
  t.TV.launch('org.tizen.netflix-app', null, function () {});
  t.run(5000);
  expect(t.TV.homeButtonDiagnostics().watching, true, '6a. watching while inside external app');
  // User navigates BACK inside Netflix -> Netflix stays visible -> Free My TV stays hidden
  t.run(10000);
  expect(t.back.length, 0, '6b. BACK inside external app does not trigger comeBack');
  // User presses BACK to exit external app -> TV brings Free My TV back to foreground -> visibilitychange fires
  t.setHidden(false);
  t.emit('visibilitychange');
  expect(t.TV.homeButtonDiagnostics().watching, false, '6c. visibilitychange immediately stops watch on BACK return');
  expect(t.back.length, 0, '6d. natural BACK return does not issue comeBack');
  // User presses BACK on Free My TV home screen -> TV.back() hides Free My TV normally
  t.TV.back();
  expect(t.hiddenCalls, 1, '6e. TV.back() calls tizen.application.getCurrentApplication().hide()');
})();

// 7. Launcher failure handling: appControl fallback to launch, and total failure without throw/loop.
(function () {
  var fb = loadTv({
    appControlFails: true,
    server: function (id, now) { return now < 4000; }
  });
  fb.TV.returnHome(true);
  fb.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  fb.run(8000);
  expect(fb.back.length, 1, '7a. launch() fallback succeeds when launchAppControl fails');
  expect(fb.back[0].via, 'launch', '7b. returned via fallback launch()');
  expect(hasEvent(fb.TV.homeButtonDiagnostics(), 'appcontrol-fallback'), true, '7c. logged appcontrol-fallback');

  var failAll = loadTv({
    appControlThrows: true,
    launchFails: true,
    server: function (id, now) { return now < 4000; }
  });
  failAll.TV.returnHome(true);
  failAll.TV.launch('9Ur5IzDKqV.TizenYouTube', null, function () {});
  failAll.run(10000);
  expect(failAll.back.length, 0, '7d. total launcher failure yields 0 returns');
  var dFail = failAll.TV.homeButtonDiagnostics();
  expect(dFail.failedReturns, 1, '7e. failedReturns incremented cleanly without throwing');
  expect(dFail.watching, false, '7f. watch stopped cleanly after failure');
  expect(hasEvent(dFail, 'comeback-failed'), true, '7g. logged comeback-failed');
})();

// 8. Recovery after unexpected termination & corrupted preferences.
(function () {
  var store = {'fmtv.prefs': '{corrupted-json'};
  var crashed = loadTv({
    config: {homeButton: true},
    storage: store,
    server: function (id, now) { return now < 20000; }
  });
  expect(crashed.Prefs.homeReturns(), true, '8a. corrupted prefs JSON recovers safely to CONFIG.homeButton');
  crashed.TV.returnHome(crashed.Prefs.homeReturns());
  crashed.TV.launch('org.tizen.globoplayapp', null, function () {});
  crashed.run(3000);
  expect(crashed.TV.homeButtonDiagnostics().watching, true, '8b. watch active before simulated crash');

  // Simulated unexpected termination: fresh app instance with same localStorage, nothing watching at boot.
  var recovered = loadTv({
    config: {homeButton: true},
    storage: store,
    server: function (id, now) { return now < 6000; }
  });
  recovered.TV.returnHome(recovered.Prefs.homeReturns());
  recovered.run(5000);
  expect(recovered.back.length, 0, '8c. clean cold restart causes zero phantom returns');
  expect(recovered.TV.homeButtonDiagnostics().watching, false, '8d. not watching after restart');
  // Subsequent app launch + Home works normally
  recovered.TV.launch('org.tizen.globoplayapp', null, function () {});
  recovered.run(10000);
  expect(recovered.back.length, 1, '8e. normal Home return works after recovery');
})();

// 9. Home lock mode (samsung_home_lock=true): pressing HOME on Free My TV returns unless intentional exit.
(function () {
  var t = loadTv({config: {homeButton: true, homeLock: true, smartHub: true}});
  var notices = 0;
  t.TV.onHomeLockReturn(function () { notices++; });
  t.TV.returnHome(true);

  // 9a. Pressing HOME while on Free My TV hides the page unexpectedly -> returns immediately (no hidden-tab timer throttle).
  t.setHidden(true);
  t.emit('visibilitychange');
  expect(t.back.length, 1, '9a. returns immediately when HOME pressed on Free My TV');
  expect(hasEvent(t.TV.homeButtonDiagnostics(), 'self-hidden'), true, '9b. logs self-hidden');
  t.setHidden(false);
  t.emit('visibilitychange');
  expect(notices, 1, '9c. onHomeLockReturn notice fires once when Free My TV becomes visible again');

  // 9d. Explicit Smart Hub button in the drawer stays on Smart Hub (intentional exit).
  t.TV.smartHub(function () {});
  t.setHidden(true);
  t.emit('visibilitychange');
  t.run(3000);
  expect(t.back.length, 1, '9d. explicit Smart Hub button does NOT pull Free My TV back');
  expect(notices, 1, '9d2. intentional exit does not fire notice');

  // 9e. Pressing BACK on Free My TV root screen stays on Free My TV (does NOT hide to Smart Hub) and shows notice.
  t.setHidden(false);
  t.emit('visibilitychange');
  t.TV.back();
  expect(t.hiddenCalls, 0, '9e. TV.back() does not hide Free My TV when homeLock is active');
  expect(notices, 2, '9e2. TV.back() fires onHomeLockReturn notice');
  expect(hasEvent(t.TV.homeButtonDiagnostics(), 'back-blocked'), true, '9e3. logs back-blocked');

  // 9f. Turning Home button OFF in Home Settings disables homeLock and restores normal BACK hide().
  t.TV.returnHome(false);
  t.TV.back();
  expect(t.hiddenCalls, 1, '9f. TV.back() hides normally once Home button is turned OFF');
  t.setHidden(true);
  t.emit('visibilitychange');
  t.run(8000);
  expect(t.back.length, 1, '9g. turning Home button OFF disables homeLock pullback');
})();

if (failures) process.exit(1);
console.log('SamsungHomeModuleTest: all checks passed.');
