// ============================================================
// Drop-in replacement for `google.script.run` that talks to the
// Vercel API routes (/api/auth, /api/modules, /api/admin).
//
// To switch Index.html from Apps Script to Vercel + Supabase:
//   1. Load this file BEFORE the main <script> in Index.html:
//        <script src="lib/client.js"></script>
//   2. That's it — the existing `google.script.run.withSuccessHandler(...)`
//      calls keep working, now hitting your Vercel deployment.
// ============================================================
(function () {
  // methodName -> [route, action]
  var ROUTES = {
    getCurrentUserEmail: ['auth', 'session'],
    getDashboardData: ['auth', 'login'],
    registerStudent: ['auth', 'register'],
    getActivities: ['activities', 'list'],
    getActivityDefinition: ['activities', 'get'],
    startModule: ['modules', 'start'],
    validateMethodStep: ['modules', 'validate'],
    validateAllSteps: ['modules', 'validate'],
    finalizeLab: ['modules', 'finalize'],
    giveUpLab: ['modules', 'giveup'],
    getAdminData: ['admin', 'data'],
    adminApprove: ['admin', 'approve'],
    adminAddAccount: ['admin', 'add'],
    adminResetPassword: ['admin', 'resetpwd'],
    adminResetModule: ['admin', 'resetmodule'],
    adminListActivities: ['admin', 'listactivities'],
    adminAddActivity: ['admin', 'addactivity'],
    adminArchiveActivity: ['admin', 'archiveactivity']
  };

  var API_BASE = window.API_BASE || '';

  function mapArgs(name, args) {
    var p = {};
    switch (name) {
      case 'getDashboardData': p.id = args[0]; p.password = args[1]; break;
      case 'registerStudent': p.id = args[0]; p.firstName = args[1]; p.lastName = args[2]; p.password = args[3]; break;
      case 'getActivities': p.id = args[0]; break;
      case 'getActivityDefinition': p.slug = args[0]; break;
      case 'startModule': p.id = args[0]; p.method = args[1]; break;
      case 'validateMethodStep': p.id = args[0]; p.method = args[1]; p.stepNum = args[2]; p.answers = {}; p.answers[args[2]] = args[3]; break;
      case 'validateAllSteps': p.id = args[0]; p.method = args[1]; p.answers = args[2]; break;
      case 'finalizeLab': p.id = args[0]; p.method = args[1]; p.answers = args[2]; p.fileData = args[3]; p.oldName = args[4]; p.mimeType = args[5]; break;
      case 'giveUpLab': p.id = args[0]; p.method = args[1]; p.answers = args[2]; break;
      case 'getAdminData': p.pin = args[0]; break;
      case 'adminApprove': p.pin = args[0]; p.id = args[1]; p.approve = args[2] === 'approve'; break;
      case 'adminAddAccount': p.pin = args[0]; p.id = args[1]; p.firstName = args[2]; p.lastName = args[3]; p.email = args[4]; p.role = args[5]; p.password = args[6]; break;
      case 'adminResetPassword': p.pin = args[0]; p.id = args[1]; p.password = args[2]; break;
      case 'adminResetModule': p.pin = args[0]; p.id = args[1]; p.method = args[2]; break;
      case 'adminListActivities': p.pin = args[0]; break;
      case 'adminAddActivity': p.pin = args[0]; p.slug = args[1]; p.title = args[2]; p.description = args[3]; p.icon = args[4]; p.color = args[5]; p.kind = args[6]; p.definition = args[7]; break;
      case 'adminArchiveActivity': p.pin = args[0]; p.slug = args[1]; p.archive = args[2] !== false; break;
    }
    return p;
  }

  function build() {
    var run = { _s: null, _f: null };
    run.withSuccessHandler = function (fn) { run._s = fn; return run; };
    run.withFailureHandler = function (fn) { run._f = fn; return run; };

    Object.keys(ROUTES).forEach(function (name) {
      run[name] = function () {
        var route = ROUTES[name][0];
        var payload = mapArgs(name, Array.prototype.slice.call(arguments));
        payload.action = ROUTES[name][1];
        fetch(API_BASE + '/api/' + route, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
          .then(function (r) { return r.json(); })
          .then(function (data) { if (run._s) run._s(data); })
          .catch(function (err) { if (run._f) run._f(err); });
        return run;
      };
    });
    return run;
  }

  window.google = { script: { run: build() } };
})();
