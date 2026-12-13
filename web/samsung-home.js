/*
 * Experimental Samsung Tizen Home-button return module (samsung_home_button=true).
 *
 * Samsung Tizen reserves the physical HOME key at the OS/Smart Hub layer; third-party web apps cannot intercept it via
 * tizen.tvinputdevice.registerKey(). Instead, with background-support="enable" and reload="disable" in config.xml
 * (injected at build time by tizen/build.py), Free My TV remains running behind an app it opened and watches two
 * signals: the TV's local port 8001 app status endpoint (double-confirmed from the XHR callback) and the start of
 * Smart Hub's view (`com.samsung.tv.homeupdateview`) via tizen.application.getAppsContext().
 *
 * Plain ES5: compatible with Tizen 3+ (Chromium 47+) and Acorn --ecma5 checks.
 */
var SamsungHome = (function () {
  'use strict';

  var HOME_VIEW = 'com.samsung.tv.homeupdateview';
  var COOLDOWN_MS = 1500;
  var LOOP_WINDOW_MS = 15000;
  var MAX_RETURNS_IN_WINDOW = 3;
  var MAX_LOGS = 50;

  // Smart Hub app IDs for common Samsung apps (store + built-in + regional variants such as Brazil/Globoplay).
  // `0 vd_applist` over SDB lists every installed app's Smart Hub app_id on a given TV.
  var HUB_IDS = {
    'org.tizen.netflix-app': ['3201907018807', '11101200001'],
    'RN1MCdNq8t.Netflix': ['3201907018807', '11101200001'],
    'org.tizen.primevideo': '3201910019365',
    'evKhCgZelL.AmazonIgnitionLauncher2': '3201910019365',
    'com.samsung.tv.aria-video': '3201807016597',
    'org.tizen.globoplayapp': ['3202007021424', '3201908019022'],
    '9Ur5IzDKqV.TizenYouTube': '111299001912',
    'MCmYXNxgcu.DisneyPlus': '3201901017640',
    'rJeHak5zRg.Spotify': '3201606009684',
    'GHI3a0zMSx.XboxGamePass': '3202203026799',
    'IkWsFHtOY9.Stremio': '3202306031311',
    'OGLLvqej7u.CrunchyrollWebApp': '3202302030097',
    '5b8c3eb16b.BeamCTVDev': '3202301029760',
    'NvZ26VG9Yw.HBOGOLAG': '3202301029760',
    'DqEoaplKlw.bbchybrid': '3201601007670',
    'OEvCiupaFR.ITVHub': '121299000089',
    'OCaxbgg9v6.chfourctv': '111299002148'
  };

  function candidateIds(id) {
    var out = [];
    var mapped = HUB_IDS[id];
    var i;
    function pushUnique(v) {
      if (v && out.indexOf(v) < 0) out.push(v);
    }
    if (mapped instanceof Array) {
      for (i = 0; i < mapped.length; i++) pushUnique(mapped[i]);
    } else if (mapped) {
      pushUnique(mapped);
    }
    pushUnique(id);
    return out;
  }

  function create(options) {
    var opts = options || {};
    var selfId = opts.selfId || '';
    var supported = !!opts.supported;
    var lockHome = !!opts.lockHome;
    var nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };

    var back = {
      timer: null,
      selfTimer: null,
      intentionalExit: false,
      pendingSelfNotice: false,
      onSelfReturn: typeof opts.onSelfReturn === 'function' ? opts.onSelfReturn : null,
      appId: '',
      ids: [],
      seen: false,
      away: false,
      asks: 0,
      waits: 0,
      gone: 0,
      asking: false,
      wasUp: null,
      homeAsking: false,
      on: false,
      lastReturnAt: null,
      returnTimes: [],
      failedReturns: 0,
      loopTrippedUntil: 0,
      logs: []
    };

    function now() {
      return nowFn();
    }

    function log(level, event, detail) {
      var text = detail ? String(detail) : '';
      back.logs.push({at: now(), level: level, event: event, detail: text});
      if (back.logs.length > MAX_LOGS) back.logs.shift();
      try {
        if (typeof console !== 'undefined' && console && typeof console[level] === 'function') {
          console[level]('[FreeMyTV:HomeButton] ' + event + (text ? ' ' + text : ''));
        }
      } catch (e) {}
    }

    function clearSelfTimer() {
      if (back.selfTimer) clearTimeout(back.selfTimer);
      back.selfTimer = null;
    }

    function stop(reason) {
      clearSelfTimer();
      var hadTimer = !!back.timer;
      if (back.timer) clearInterval(back.timer);
      back.timer = null;
      if (hadTimer && reason) log('info', 'watch-stop', reason + (back.appId ? ' (' + back.appId + ')' : ''));
    }

    /** Marks an intentional exit (Smart Hub shortcut, TV Settings, Live TV/HDMI, BACK) so lockHome will not pull back. */
    function allowExit(reason) {
      back.intentionalExit = true;
      stop(reason || 'intentional-exit');
      log('info', 'allow-exit', reason || '');
    }

    /** done(true | false) for the first of ids the server knows, done(null) if none, done(undefined) on network error. */
    function visible(ids, done) {
      var i = 0;
      function next() {
        if (i >= ids.length) { done(null); return; }
        var x = new XMLHttpRequest(), over = false, id = ids[i++];
        x.open('GET', 'http://127.0.0.1:8001/api/v2/applications/' + encodeURIComponent(id), true);
        x.timeout = 1500;
        x.onreadystatechange = function () {
          if (x.readyState !== 4 || over) return;
          over = true;
          var r = null;
          try { r = JSON.parse(x.responseText); } catch (e) {}
          if (x.status === 200 && r && typeof r.visible === 'boolean') {
            ids.length = 0;
            ids.push(id);
            done(r.visible);
          } else if (x.status === 401 || x.status === 403) {
            log('warn', 'port8001-denied', 'HTTP ' + x.status + ' for ' + id);
            done(null);
          } else {
            next();
          }
        };
        x.ontimeout = x.onerror = function () {
          if (!over) { over = true; done(undefined); }
        };
        x.send();
      }
      next();
    }

    /** done(true | false) whether Smart Hub's view runs, done(null) if the list cannot be read. */
    function homeUp(done) {
      try {
        window.tizen.application.getAppsContext(function (contexts) {
          for (var i = 0; i < contexts.length; i++) {
            if (contexts[i].appId === HOME_VIEW) { done(true); return; }
          }
          done(false);
        }, function () { done(null); });
      } catch (e) {
        done(null);
      }
    }

    /** Brings Free My TV to the front with cooldown and loop-guard protection. */
    function comeBack(reason) {
      var t = now();
      if (back.lastReturnAt !== null && (t - back.lastReturnAt) < COOLDOWN_MS) {
        log('warn', 'comeback-cooldown', reason || '');
        return false;
      }
      var kept = [];
      for (var i = 0; i < back.returnTimes.length; i++) {
        if ((t - back.returnTimes[i]) < LOOP_WINDOW_MS) kept.push(back.returnTimes[i]);
      }
      back.returnTimes = kept;
      if (back.returnTimes.length >= MAX_RETURNS_IN_WINDOW) {
        back.loopTrippedUntil = t + LOOP_WINDOW_MS;
        log('warn', 'loop-guard', reason || '');
        return false;
      }
      back.lastReturnAt = t;
      back.returnTimes.push(t);
      log('info', 'comeback-start', reason || '');

      function onOk() {
        back.failedReturns = 0;
        log('info', 'comeback-ok', reason || '');
      }
      function onLaunchErr(err) {
        back.failedReturns++;
        log('warn', 'comeback-failed', (err && err.message) ? err.message : 'launch failed');
      }
      function launchFallback(err) {
        log('warn', 'appcontrol-fallback', (err && err.message) ? err.message : 'appcontrol failed');
        try {
          window.tizen.application.launch(selfId, onOk, onLaunchErr);
        } catch (e) {
          onLaunchErr(e);
        }
      }

      try {
        var control = new window.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/default', null, null, null, []);
        window.tizen.application.launchAppControl(control, selfId, onOk, launchFallback);
      } catch (e) {
        launchFallback(e);
      }
      return true;
    }

    function watch(id) {
      stop('restart');
      if (!supported || !back.on || !id) return;
      if (back.loopTrippedUntil > now()) {
        log('warn', 'loop-guard-active', id);
        return;
      }
      back.appId = id;
      back.ids = candidateIds(id);
      back.seen = false;
      back.away = false;
      back.asks = 0;
      back.waits = 0;
      back.gone = 0;
      back.asking = false;
      back.wasUp = null;
      back.homeAsking = false;
      log('info', 'watch-start', id + ' -> [' + back.ids.join(', ') + ']');

      function ask() {
        if (!back.timer || back.asking) return;
        if (!back.seen && back.asks >= 50) {
          if (back.wasUp === null) stop('unseen-limit');
          return;
        }
        back.asks++;
        back.asking = true;
        visible(back.ids, function (on) {
          back.asking = false;
          if (!back.timer) return;
          if (on === null) { stop('unknown-app'); return; }
          if (on === true) {
            if (!back.seen) log('info', 'app-visible', back.ids[0]);
            back.seen = true;
            back.gone = 0;
            return;
          }
          if (on === false && back.seen && document.hidden) {
            if (++back.gone >= 2) {
              stop('not-visible');
              comeBack('not-visible');
              return;
            }
            ask();
          }
        });
      }

      back.timer = setInterval(function () {
        if (!document.hidden) {
          if (back.away || ++back.waits > 50) stop(back.away ? 'returned' : 'launch-timeout');
          return;
        }
        back.away = true;
        if (!back.homeAsking) {
          back.homeAsking = true;
          homeUp(function (up) {
            back.homeAsking = false;
            if (!back.timer || up === null) return;
            if (up === true && back.wasUp === false && document.hidden) {
              stop('home-view');
              comeBack('home-view');
              return;
            }
            back.wasUp = up;
          });
        }
        ask();
      }, 400);
    }

    function onHidden() {
      if (!supported || !back.on || !lockHome) return;
      if (back.timer) return;   // watching an external app opened from Free My TV
      if (back.intentionalExit) {
        log('info', 'intentional-exit-stay', '');
        return;
      }
      if (back.loopTrippedUntil > now()) {
        log('warn', 'loop-guard-active', 'home-from-self');
        return;
      }
      clearSelfTimer();
      log('info', 'self-hidden', 'returning immediately');
      if (comeBack('home-from-self')) back.pendingSelfNotice = true;
    }

    function onVisible() {
      back.intentionalExit = false;
      clearSelfTimer();
      if (back.timer && back.away && !document.hidden) stop('visible');
      if (back.pendingSelfNotice && !document.hidden) {
        back.pendingSelfNotice = false;
        if (back.onSelfReturn) { try { back.onSelfReturn(); } catch (e) {} }
      }
    }

    function setOnSelfReturn(fn) {
      back.onSelfReturn = typeof fn === 'function' ? fn : null;
    }

    function isLocked() {
      return supported && back.on && lockHome;
    }

    function blockBack() {
      log('info', 'back-blocked', 'staying on Free My TV');
      if (back.onSelfReturn) { try { back.onSelfReturn(); } catch (e) {} }
    }

    function setEnabled(on) {
      back.on = supported && !!on;
      if (!back.on) stop('disabled');
      else back.loopTrippedUntil = 0;
    }

    function isWatching() {
      return !!back.timer;
    }

    function diagnostics() {
      return {
        supported: supported,
        enabled: back.on,
        lockHome: lockHome,
        intentionalExit: back.intentionalExit,
        watching: !!back.timer,
        appId: back.appId,
        ids: back.ids.slice(),
        seen: back.seen,
        away: back.away,
        asks: back.asks,
        gone: back.gone,
        lastReturnAt: back.lastReturnAt,
        recentReturns: back.returnTimes.length,
        failedReturns: back.failedReturns,
        loopGuardActive: back.loopTrippedUntil > now(),
        logs: back.logs.slice()
      };
    }

    return {
      watch: watch,
      stop: stop,
      allowExit: allowExit,
      onHidden: onHidden,
      onVisible: onVisible,
      setOnSelfReturn: setOnSelfReturn,
      isLocked: isLocked,
      blockBack: blockBack,
      setEnabled: setEnabled,
      isWatching: isWatching,
      diagnostics: diagnostics
    };
  }

  return {
    HOME_VIEW: HOME_VIEW,
    HUB_IDS: HUB_IDS,
    COOLDOWN_MS: COOLDOWN_MS,
    LOOP_WINDOW_MS: LOOP_WINDOW_MS,
    MAX_RETURNS_IN_WINDOW: MAX_RETURNS_IN_WINDOW,
    candidateIds: candidateIds,
    create: create
  };
})();

if (typeof window !== 'undefined') window.SamsungHome = SamsungHome;
