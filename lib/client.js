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
    forgotPassword: ['auth', 'forgot'],
    resetPassword: ['auth', 'resetpassword'],
    resetPasswordSupabase: ['auth', 'resetpassword'],
    resetPasswordAccess: ['auth', 'resetpassword'],
    changePassword: ['auth', 'changepassword'],
    updateProfile: ['auth', 'updateprofile'],
    uploadAvatar: ['auth', 'uploadavatar'],
    listReviews: ['auth', 'listreviews'],
    submitReview: ['auth', 'submitreview'],
    getActivities: ['activities', 'list'],
    getActivityDefinition: ['activities', 'get'],
    startModule: ['modules', 'start'],
    validateMethodStep: ['modules', 'validate'],
    validateAllSteps: ['modules', 'validate'],
    finalizeLab: ['modules', 'finalize'],
    giveUpLab: ['modules', 'giveup'],
    stopTimer: ['modules', 'stoptimer'],
    practiceStart: ['modules', 'practice-start'],
    practiceValidate: ['modules', 'practice-validate'],
    practiceFinish: ['modules', 'practice-finish'],
    getAdminData: ['admin', 'data'],
    adminLogin: ['admin', 'adminlogin'],
    adminApprove: ['admin', 'approve'],
    adminAddAccount: ['admin', 'add'],
    adminResetPassword: ['admin', 'resetpwd'],
    adminResetModule: ['admin', 'resetmodule'],
    adminListActivities: ['admin', 'listactivities'],
    adminAddActivity: ['admin', 'addactivity'],
    adminArchiveActivity: ['admin', 'archiveactivity'],
    adminDeleteReview: ['admin', 'deletereview'],
    getActivityResult: ['modules', 'result']
  };

  var API_BASE = window.API_BASE || '';

  function mapArgs(name, args) {
    var p = {};
    switch (name) {
      case 'getDashboardData': p.id = args[0]; p.password = args[1]; break;
      case 'registerStudent': p.id = args[0]; p.firstName = args[1]; p.lastName = args[2]; p.password = args[3]; break;
      case 'forgotPassword': p.q = args[0]; break;
      case 'resetPassword': p.token = args[0]; p.id = args[1]; p.password = args[2]; break;
      case 'resetPasswordSupabase': p.tokenHash = args[0]; p.password = args[1]; break;
      case 'resetPasswordAccess': p.accessToken = args[0]; p.password = args[1]; break;
      case 'changePassword': p.id = args[0]; p.currentPassword = args[1]; p.newPassword = args[2]; break;
      case 'updateProfile': p.id = args[0]; p.password = args[1]; p.firstName = args[2]; p.lastName = args[3]; p.email = args[4]; break;
      case 'uploadAvatar': p.id = args[0]; p.password = args[1]; p.fileData = args[2]; p.oldName = args[3]; p.mimeType = args[4]; break;
      case 'submitReview': p.id = args[0]; p.rating = args[1]; p.comment = args[2]; break;
      case 'stopTimer': p.id = args[0]; p.method = args[1]; break;
      case 'practiceStart': p.id = args[0]; p.method = args[1]; break;
      case 'practiceValidate': p.id = args[0]; p.method = args[1]; p.stepNum = args[2]; p.answers = {}; p.answers[args[2]] = args[3]; p.matrixA = args[4]; p.vectorB = args[5]; p.targetN = args[6]; break;
      case 'practiceFinish': p.id = args[0]; p.method = args[1]; p.answers = args[2]; p.matrixA = args[3]; p.vectorB = args[4]; p.targetN = args[5]; break;
      case 'getActivities': p.id = args[0]; break;
      case 'getActivityDefinition': p.slug = args[0]; break;
      case 'startModule': p.id = args[0]; p.method = args[1]; break;
      case 'validateMethodStep': p.id = args[0]; p.method = args[1]; p.stepNum = args[2]; p.answers = {}; p.answers[args[2]] = args[3]; break;
      case 'validateAllSteps': p.id = args[0]; p.method = args[1]; p.answers = args[2]; break;
      case 'finalizeLab': p.id = args[0]; p.method = args[1]; p.answers = args[2]; p.fileData = args[3]; p.oldName = args[4]; p.mimeType = args[5]; p.tabSwitches = args[6] || 0; break;
      case 'giveUpLab': p.id = args[0]; p.method = args[1]; p.answers = args[2]; p.tabSwitches = args[3] || 0; break;
      case 'getActivityResult': p.id = args[0]; p.method = args[1]; break;
      // Admin actions: args = (username, password, ...)
      case 'adminLogin': p.username = args[0]; p.authPassword = args[1]; break;
      case 'getAdminData': p.username = args[0]; p.authPassword = args[1]; break;
      case 'adminApprove': p.username = args[0]; p.authPassword = args[1]; p.id = args[2]; p.approve = args[3] === 'approve'; break;
      case 'adminAddAccount': p.username = args[0]; p.authPassword = args[1]; p.id = args[2]; p.firstName = args[3]; p.lastName = args[4]; p.email = args[5]; p.role = args[6]; p.password = args[7]; break;
      case 'adminResetPassword': p.username = args[0]; p.authPassword = args[1]; p.id = args[2]; p.password = args[3]; break;
      case 'adminResetModule': p.username = args[0]; p.authPassword = args[1]; p.id = args[2]; p.method = args[3]; break;
      case 'adminListActivities': p.username = args[0]; p.authPassword = args[1]; break;
      case 'adminAddActivity': p.username = args[0]; p.authPassword = args[1]; p.slug = args[2]; p.title = args[3]; p.description = args[4]; p.icon = args[5]; p.color = args[6]; p.kind = args[7]; p.definition = args[8]; p.topic = args[9] || 'System of Linear Equations'; p.usageInstructions = args[10] || ''; break;
      case 'adminArchiveActivity': p.username = args[0]; p.authPassword = args[1]; p.slug = args[2]; p.archive = args[3] !== false; break;
      case 'adminDeleteReview': p.username = args[0]; p.authPassword = args[1]; p.id = args[2]; break;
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
