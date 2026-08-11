// --- CONFIGURATION ---
const SPREADSHEET_ID = '1TMyLsp2pQgfG99Qdq8jrfVGEUR3jzm5UToTjHrqUyCg'; 
const UPLOAD_FOLDER_ID = '1KVvD8XwnZoqzVdZtwnOXBCMPO_fAfzOI';    

// --- RUNTIME CONFIG ---
const ROSTER_CACHE_TTL_SEC = 30 * 60;   // cache roster lookups for 30 min
const MAX_UPLOAD_MB = 10;               // max solution file size
const ALLOWED_EXTENSIONS = ['pdf','doc','docx','xls','xlsx','ppt','pptx','png','jpg','jpeg','gif','webp','txt','md','zip'];
const ADMIN_PIN = 'Iron450';            // instructor portal PIN
const ADMIN_EMAILS = [];                // extra instructor emails, e.g. ['professor@school.edu'] (owner is auto-added)
const REQUIRE_APPROVAL = true;          // new student accounts need admin approval before they can log in
const MIN_PASSWORD_LEN = 6;             // minimum student password length

const METHOD_STEP_COUNT = { cramers: 5, gaussian: 4, gaussjordan: 5, jacobi: 5, seidel: 5 };
const METHOD_COL_MAP = { 'cramers': 3, 'gaussian': 4, 'gaussjordan': 5, 'jacobi': 6, 'seidel': 7 };

function getCache_() { return CacheService.getScriptCache(); }
function normId_(id) { return String(id).trim(); }

// --- Accounts (identity, roles, approval status) ---
function getAccountsSheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName('Accounts');
  if (!sh) { setupDatabase(); sh = ss.getSheetByName('Accounts'); }
  return sh;
}

// One-time migration: copies any legacy Students rows into Accounts as approved
// students so nothing breaks for existing deployments.
function migrateStudents_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const st = ss.getSheetByName('Students');
  const migrated = [];
  if (st && st.getLastRow() > 1) {
    const data = st.getDataRange().getValues();
    const sh = getAccountsSheet_();
    for (let i = 1; i < data.length; i++) {
      const id = String(data[i][0] || '').trim();
      if (!id) continue;
      let first = String(data[i][1] || '').trim();
      let last = String(data[i][2] || '').trim();
      if (!last && first.indexOf(',') > -1) {
        const p = first.split(',');
        last = (p[0] || '').trim();
        first = (p.slice(1).join(',') || '').trim();
      }
      const email = String(data[i][3] || '').trim();
      sh.appendRow([id, first, last, email, 'student', 'approved', new Date(), new Date()]);
      migrated.push({ id: id, first: first, last: last, email: email, role: 'student', status: 'approved' });
    }
  }
  return migrated;
}

// Reads the Accounts sheet fresh every time (no cache — approval/status changes
// must be reflected immediately). Returns [{ id, first, last, email, role, status, salt, hash }].
function readRoster_() {
  const sh = getAccountsSheet_();
  let roster = [];
  if (sh && sh.getLastRow() > 1) {
    const data = sh.getDataRange().getValues();
    roster = data.slice(1).map(r => ({
      id: String(r[0] || '').trim(),
      first: String(r[1] || '').trim(),
      last: String(r[2] || '').trim(),
      email: String(r[3] || '').trim(),
      role: String(r[4] || 'student').trim().toLowerCase(),
      status: String(r[5] || 'pending').trim().toLowerCase(),
      salt: String(r[8] || '').trim(),
      hash: String(r[9] || '').trim()
    })).filter(x => x.id.length > 0 || x.email.length > 0);
  }
  if (roster.length === 0) roster = migrateStudents_();
  return roster;
}

// ---- Password security (salted SHA-256) ----
function makeSalt_() {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + ':' + new Date().getTime(), Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 16);
}
function hashPassword_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}
function verifyPassword_(password, salt, hash) {
  if (!salt || !hash || !password) return false;
  return hashPassword_(password, salt) === hash;
}

// Auto-creates an approved admin account for the script owner (+ ADMIN_EMAILS)
// so the first instructor can always get in.
function ensureOwnerAdmin_() {
  const emails = new Set();
  let owner = '';
  try { owner = Session.getEffectiveUser().getEmail() || ''; } catch (e) {}
  if (owner) emails.add(owner.toLowerCase());
  ADMIN_EMAILS.forEach(e => { if (e) emails.add(String(e).toLowerCase()); });
  if (emails.size === 0) return;
  const sh = getAccountsSheet_();
  if (!sh) return;
  const data = sh.getDataRange().getValues();
  const existing = new Set();
  for (let i = 1; i < data.length; i++) {
    const e = String(data[i][3] || '').toLowerCase();
    if (emails.has(e)) existing.add(e);
  }
  let changed = false;
  emails.forEach(e => {
    if (!existing.has(e)) {
      sh.appendRow(['', 'Instructor', 'Account', e, 'admin', 'approved', new Date(), new Date()]);
      changed = true;
    }
  });
  if (changed) getCache_().remove('roster_v1');
}

function isApprovedAdmin_(email) {
  if (!email) return false;
  const roster = readRoster_();
  return roster.some(r => r.role === 'admin' && r.status === 'approved' && r.email.toLowerCase() === email.toLowerCase());
}

// Generates a random, strictly diagonally dominant 4x4 system with integer
// entries. Strict diagonal dominance guarantees the matrix is non-singular AND
// that Jacobi / Gauss-Seidel converge. A fresh problem is generated per attempt
// and persisted, so every student (and every attempt) gets a unique matrix.
function generateRandomProblem_() {
  const A = [];
  const B = [];
  for (let i = 0; i < 4; i++) {
    const off = [];
    let offSum = 0;
    for (let j = 0; j < 4; j++) {
      if (i === j) continue;
      const v = Math.floor(Math.random() * 5) - 2;   // -2 .. 2
      off.push(v);
      offSum += Math.abs(v);
    }
    const diag = 15 + Math.floor(Math.random() * 6) + offSum; // strictly > offSum
    const row = [];
    let idx = 0;
    for (let j = 0; j < 4; j++) {
      row.push(i === j ? diag : off[idx++]);
    }
    A.push(row);
    B.push(4 + Math.floor(Math.random() * 13)); // 4 .. 16
  }
  return { matrixA: A, vectorB: B, targetN: 11 + Math.floor(Math.random() * 6) };
}

function parseJsonSafe_(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

// ---- Google-account identity (the "login with personal email" step) ----
function getSessionEmail_() {
  try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}
function getCurrentUserEmail() { return getSessionEmail_(); }

// ---- Attempt persistence (locks each module until finished) ----
function getAttemptsSheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName('Attempts');
  if (!sh) { setupDatabase(); sh = ss.getSheetByName('Attempts'); }
  return sh;
}

// Latest attempt record for a student + method (with the stored problem).
function getAttemptRecord_(sid, method) {
  const sh = getAttemptsSheet_();
  if (!sh || sh.getLastRow() < 2) return null;
  const data = sh.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (normId_(data[i][0]) === sid && normId_(data[i][1]).toLowerCase() === String(method).toLowerCase()) {
      return {
        row: i + 1,
        status: String(data[i][5] || ''),
        matrixA: parseJsonSafe_(data[i][2]),
        vectorB: parseJsonSafe_(data[i][3]),
        targetN: Number(data[i][4]) || 12,
        score: data[i][8] !== '' && data[i][8] != null ? Number(data[i][8]) : null,
      };
    }
  }
  return null;
}

// Returns the in-progress problem for a student + method (cached to avoid
// spreadsheet reads on every validation step).
function getAttemptProblem_(sid, method) {
  const cache = getCache_();
  const key = 'attempt_' + sid + '_' + method;
  const cached = cache.get(key);
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  const rec = getAttemptRecord_(sid, method);
  if (!rec || rec.status !== 'in-progress') return null;
  const prob = { matrixA: rec.matrixA, vectorB: rec.vectorB, targetN: rec.targetN };
  cache.put(key, JSON.stringify(prob), ROSTER_CACHE_TTL_SEC);
  return prob;
}

// Optionally binds the signed-in Google email to this ID for identification.
// Never blocks login — the password is the required credential.
function bindEmailIfAvailable_(rec) {
  const email = getSessionEmail_();
  if (!email || (rec.email && rec.email.toLowerCase() === email.toLowerCase())) return;
  if (!rec.email) {
    try {
      const sh = getAccountsSheet_();
      if (sh) {
        const data = sh.getDataRange().getValues();
        for (let i = 1; i < data.length; i++) {
          if (normId_(data[i][0]) === rec.id) { sh.getRange(i + 1, 4).setValue(email); break; }
        }
      }
    } catch (e) { console.log('Bind Email Error: ' + e); }
  }
}

function doGet() {
  // NOTE: do NOT call setXFrameOptionsMode() here — HtmlService.XFrameOptionsMode
  // can evaluate to null in the V8 runtime and throws "Argument cannot be null: mode".
  // SANDBOX is the default anyway (blocks iframe embedding), so omitting it is safe.
  return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle("Numerical Solutions Laboratory")
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setupDatabase() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  
  let scoresSheet = ss.getSheetByName("Scores");
  if (!scoresSheet) scoresSheet = ss.insertSheet("Scores");
  if (scoresSheet.getLastRow() === 0) {
    scoresSheet.appendRow(["Timestamp", "ID Number", "Last Name", "First Name", "Method", "Score", "Solution File"]);
    scoresSheet.getRange("A1:G1").setFontWeight("bold").setBackground("#d9ead3");
    scoresSheet.setFrozenRows(1);
    scoresSheet.autoResizeColumns(1, 7);
  }

  let studentsSheet = ss.getSheetByName("Students");
  if (!studentsSheet) studentsSheet = ss.insertSheet("Students");
  if (studentsSheet.getLastRow() === 0) {
    studentsSheet.appendRow(["ID Number", "First Name", "Last Name", "Email"]);
    studentsSheet.getRange("A1:D1").setFontWeight("bold").setBackground("#fff2cc");
    studentsSheet.setFrozenRows(1);
  }

  let attemptsSheet = ss.getSheetByName("Attempts");
  if (!attemptsSheet) attemptsSheet = ss.insertSheet("Attempts");
  if (attemptsSheet.getLastRow() === 0) {
    attemptsSheet.appendRow(["Student ID", "Method", "Matrix A (JSON)", "Vector B (JSON)", "Target N", "Status", "Started At", "Finished At", "Score", "File URL"]);
    attemptsSheet.getRange("A1:J1").setFontWeight("bold").setBackground("#dbeafe");
    attemptsSheet.setFrozenRows(1);
  }

  let statusSheet = ss.getSheetByName("Module Status");
  if (!statusSheet) statusSheet = ss.insertSheet("Module Status");
  if (statusSheet.getLastRow() === 0) {
    statusSheet.appendRow(["ID Number", "Name", "CRAMERS", "GAUSSIAN", "GAUSSJORDAN", "JACOBI", "SEIDEL"]);
    statusSheet.getRange("A1:G1").setFontWeight("bold").setBackground("#cfe2f3");
    statusSheet.setFrozenRows(1);
  }

  let accountsSheet = ss.getSheetByName("Accounts");
  if (!accountsSheet) accountsSheet = ss.insertSheet("Accounts");
  if (accountsSheet.getLastRow() === 0) {
    accountsSheet.appendRow(["ID Number", "First Name", "Last Name", "Email", "Role", "Status", "Created At", "Approved At", "Password Salt", "Password Hash"]);
    accountsSheet.getRange("A1:J1").setFontWeight("bold").setBackground("#ede9fe");
    accountsSheet.setFrozenRows(1);
  }
}

function updateModuleStatus(studentId, method, status) {
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const statusSheet = ss.getSheetByName("Module Status");
    if (!statusSheet) return;
    
    const data = statusSheet.getDataRange().getValues();
    const methodColMap = { 'cramers': 3, 'gaussian': 4, 'gaussjordan': 5, 'jacobi': 6, 'seidel': 7 };
    const colIndex = methodColMap[method];
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][0].toString().trim() === studentId.toString().trim()) {
        statusSheet.getRange(i + 1, colIndex).setValue(status);
        break;
      }
    }
  } catch(e) { console.log("Status Update Error: " + e); }
}

function getDashboardData(studentId, password) {
  const sid = normId_(studentId);
  const roster = readRoster_();
  const rec = roster.find(r => r.id === sid);
  if (!rec) return { success: false, code: 'notfound', message: "Student ID not found. Please register first." };
  if (rec.status === 'pending') return { success: false, code: 'pending', message: "Your account is pending approval. Please wait for your instructor." };
  if (rec.status === 'rejected') return { success: false, code: 'rejected', message: "Your account was rejected. Contact your instructor." };
  if (!verifyPassword_(String(password || ''), rec.salt, rec.hash)) {
    return { success: false, code: 'password', message: "Incorrect password." };
  }
  bindEmailIfAvailable_(rec);

  const email = getSessionEmail_();

  const completedDbModules = [];
  const latestScores = {};
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const scoresSheet = ss.getSheetByName("Scores");
    if (scoresSheet && scoresSheet.getLastRow() > 1) {
      const scoreData = scoresSheet.getDataRange().getValues();
      for (let i = 1; i < scoreData.length; i++) {
        if (normId_(scoreData[i][1]) === sid) {
          const m = normId_(scoreData[i][4]).toLowerCase();
          completedDbModules.push(m);
          latestScores[m] = Number(scoreData[i][5]) || 0;
        }
      }
    }
    const statusSheet = ss.getSheetByName("Module Status");
    if (statusSheet) {
      const statData = statusSheet.getDataRange().getValues();
      const found = statData.slice(1).some(r => normId_(r[0]) === sid);
      if (!found) {
        statusSheet.appendRow([sid, `${rec.last}, ${rec.first}`, 'Pending', 'Pending', 'Pending', 'Pending', 'Pending']);
      }
    }
  } catch (e) { console.log("DB Error: " + e); }

  // Which modules currently have an open (in-progress) attempt?
  const inProgressModules = [];
  try {
    const sh = getAttemptsSheet_();
    if (sh && sh.getLastRow() > 1) {
      const data = sh.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (normId_(data[i][0]) === sid && String(data[i][5]).trim() === 'in-progress') {
          const m = normId_(data[i][1]).toLowerCase();
          if (!inProgressModules.includes(m)) inProgressModules.push(m);
        }
      }
    }
  } catch (e) {}

  return {
    success: true,
    firstName: rec.first,
    lastName: rec.last,
    fullName: `${rec.last}, ${rec.first}`,
    email: email,
    completedDbModules: completedDbModules,
    latestScores: latestScores,
    inProgressModules: inProgressModules
  };
}

// Validates a single step of the CURRENT stored attempt. Returns per-cell
// pass/fail flags only — correct values are never sent to the client.
function validateMethodStep(studentId, method, stepNum, studentAnswers) {
  const prob = getAttemptProblem_(normId_(studentId), method);
  if (!prob) return { error: true, message: "No active attempt. Please start the module again." };
  const mA = prob.matrixA, vB = prob.vectorB;
  let trueAns;
  if (method === 'cramers') trueAns = getCramers(mA, vB)[stepNum];
  else if (method === 'gaussian') trueAns = getGaussianInteger(mA, vB)[stepNum];
  else if (method === 'gaussjordan') trueAns = getGaussJordanInteger(mA, vB)[stepNum];
  else if (method === 'jacobi') trueAns = getIterative(mA, vB, prob.targetN, false)[stepNum];
  else if (method === 'seidel') trueAns = getIterative(mA, vB, prob.targetN, true)[stepNum];
  if (!trueAns) return { isCorrect: false, cells: {} };
  const cells = compareStep_(method, stepNum, trueAns, studentAnswers || {});
  const isCorrect = Object.keys(cells).length > 0 && Object.values(cells).every(v => v === true);
  return { isCorrect: isCorrect, cells: cells };
}

// Validates every step of the current attempt in a single round trip and
// computes partial credit: each step earns a fraction of its cells, and the
// final score is the average across steps (0..100).
function validateAllSteps(studentId, method, answers) {
  const prob = getAttemptProblem_(normId_(studentId), method);
  if (!prob) return { error: true, message: "No active attempt. Please start the module again." };
  const mA = prob.matrixA, vB = prob.vectorB;
  let steps;
  if (method === 'cramers') steps = getCramers(mA, vB);
  else if (method === 'gaussian') steps = getGaussianInteger(mA, vB);
  else if (method === 'gaussjordan') steps = getGaussJordanInteger(mA, vB);
  else if (method === 'jacobi') steps = getIterative(mA, vB, prob.targetN, false);
  else if (method === 'seidel') steps = getIterative(mA, vB, prob.targetN, true);
  else steps = {};

  const total = METHOD_STEP_COUNT[method] || Object.keys(steps).length;
  const stepResults = {};
  const breakdown = [];
  let earnedSum = 0;
  for (let s = 1; s <= total; s++) {
    const trueAns = steps[s] || null;
    const studentAns = (answers && answers[s]) || {};
    const cells = trueAns ? compareStep_(method, s, trueAns, studentAns) : {};
    const cellVals = Object.values(cells);
    const earned = cellVals.filter(v => v === true).length;
    const isCorrect = cellVals.length > 0 && earned === cellVals.length;
    earnedSum += cellVals.length > 0 ? earned / cellVals.length : 0;
    stepResults[s] = { isCorrect: isCorrect, cells: cells };
    breakdown.push({
      step: s,
      earned: earned,
      total: cellVals.length,
      fraction: cellVals.length > 0 ? Math.round(earned / cellVals.length * 100) : 0,
      isCorrect: isCorrect
    });
  }
  const score = Math.round(earnedSum / total * 100);
  const correctCount = breakdown.filter(b => b.isCorrect).length;
  return { stepResults: stepResults, breakdown: breakdown, correctCount: correctCount, total: total, score: score };
}

function compareStep_(method, stepNum, trueObj, studentObj) {
  const cells = {};
  const isMatrixStep = (method === 'gaussian' && stepNum < 4) || (method === 'gaussjordan' && stepNum < 5);
  if (isMatrixStep) {
    for (let r = 0; r < 4; r++) {
      const rowKeys = [];
      for (let c = 0; c < 4; c++) rowKeys.push(`r${r}c${c}`);
      rowKeys.push(`r${r}B`);
      const ok = matrixRowEquivalent_(trueObj, studentObj, rowKeys);
      rowKeys.forEach(k => cells[k] = ok);
    }
    return cells;
  }
  for (const key in trueObj) {
    const tVal = trueObj[key];
    const sVal = studentObj[key];
    const num = parseFloat(sVal);
    cells[key] = !(sVal === '' || sVal === undefined || isNaN(num) || Math.abs(tVal - num) > 0.05);
  }
  return cells;
}

// True if the student's row is a scalar multiple of the expected row.
function matrixRowEquivalent_(trueObj, studentObj, rowKeys) {
  const ratios = [];
  let studentHasNonZero = false;
  let trueHasNonZero = false;
  for (const k of rowKeys) {
    const tVal = trueObj[k];
    const sVal = parseFloat(studentObj[k]);
    if (isNaN(sVal)) return false;
    if (Math.abs(tVal) >= 1e-9) trueHasNonZero = true;
    if (Math.abs(sVal) >= 1e-5) studentHasNonZero = true;
    if (Math.abs(tVal) < 1e-9) { if (Math.abs(sVal) > 1e-5) return false; }
    else ratios.push(sVal / tVal);
  }
  // An entirely-zero row is NOT a valid scalar multiple of a non-zero expected
  // row — this stops students from entering a zero matrix to get a step marked
  // correct (0 is trivially 0x anything).
  if (trueHasNonZero && !studentHasNonZero) return false;
  if (ratios.length === 0) return true;
  const firstRatio = ratios[0];
  for (let i = 1; i < ratios.length; i++) {
    if (Math.abs((ratios[i] - firstRatio) / firstRatio) > 0.05) return false;
  }
  return true;
}

function getCramers(A, B) {
  let d = calcDet(A);
  let d1 = calcDet(replaceCol(A,B,0)), d2 = calcDet(replaceCol(A,B,1));
  let d3 = calcDet(replaceCol(A,B,2)), d4 = calcDet(replaceCol(A,B,3));
  return {
    1: { detA: d }, 
    2: { detA1: d1, x1: d1/d }, 
    3: { detA2: d2, x2: d2/d }, 
    4: { detA3: d3, x3: d3/d }, 
    5: { detA4: d4, x4: d4/d }
  };
}

function getGaussianInteger(A, B) {
  let aug = A.map((r, i) => [...r, B[i]]);
  let steps = {};
  
  for(let i=0; i<3; i++) {
    let n = aug[i][i]; 
    let state = {};
    for(let j=i+1; j<4; j++) {
      let m = aug[j][i]; 
      if (Math.abs(m) > 1e-9) {
        for(let k=i; k<=4; k++) aug[j][k] = (m * aug[i][k]) - (n * aug[j][k]);
      }
    }
    for(let r=0; r<4; r++){
      for(let c=0; c<4; c++) state[`r${r}c${c}`] = aug[r][c];
      state[`r${r}B`] = aug[r][4];
    }
    steps[i+1] = state; 
  }
  
  let x = [0,0,0,0];
  for(let i=3; i>=0; i--) {
    x[i] = aug[i][4];
    for(let j=i+1; j<4; j++) x[i] -= aug[i][j] * x[j];
    x[i] /= aug[i][i];
  }
  steps[4] = { x1: x[0], x2: x[1], x3: x[2], x4: x[3] };
  return steps;
}

function getGaussJordanInteger(A, B) {
  let aug = A.map((r, i) => [...r, B[i]]);
  let steps = {};
  
  for(let pivot=0; pivot<4; pivot++) {
    let n = aug[pivot][pivot]; 
    let state = {};
    for(let i=0; i<4; i++) {
      if(i !== pivot) {
        let m = aug[i][pivot]; 
        if (Math.abs(m) > 1e-9) {
           for(let j=0; j<=4; j++) aug[i][j] = (m * aug[pivot][j]) - (n * aug[i][j]);
        }
      }
    }
    for(let r=0; r<4; r++){
      for(let c=0; c<4; c++) state[`r${r}c${c}`] = aug[r][c];
      state[`r${r}B`] = aug[r][4];
    }
    steps[pivot+1] = state;
  }
  steps[5] = { x1: aug[0][4]/aug[0][0], x2: aug[1][4]/aug[1][1], x3: aug[2][4]/aug[2][2], x4: aug[3][4]/aug[3][3] };
  return steps;
}

function getIterative(A, B, targetN, isSeidel) {
  let steps = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  
  for(let i=0; i<4; i++) {
    steps[1][`eq_r${i}_C`] = B[i];
    steps[1][`eq_r${i}_div`] = A[i][i];
    for(let j=0; j<4; j++) if(i !== j) steps[1][`eq_r${i}_x${j}`] = A[i][j];
  }

  let x = [0,0,0,0];
  for(let iter=1; iter<=targetN; iter++) {
    let xNew = [...x];
    for(let i=0; i<4; i++) {
      let sum = 0;
      for(let j=0; j<4; j++) if(i !== j) sum += A[i][j] * (isSeidel ? xNew[j] : x[j]);
      xNew[i] = (B[i] - sum)/A[i][i];
    }
    x = [...xNew];
    
    if(iter === 1) { steps[2].i1_x1=x[0]; steps[2].i1_x2=x[1]; steps[2].i1_x3=x[2]; steps[2].i1_x4=x[3]; }
    if(iter === 2) { steps[2].i2_x1=x[0]; steps[2].i2_x2=x[1]; steps[2].i2_x3=x[2]; steps[2].i2_x4=x[3]; }
    if(iter === 3) { steps[3].i3_x1=x[0]; steps[3].i3_x2=x[1]; steps[3].i3_x3=x[2]; steps[3].i3_x4=x[3]; }
    if(iter === 5) { steps[3].i5_x1=x[0]; steps[3].i5_x2=x[1]; steps[3].i5_x3=x[2]; steps[3].i5_x4=x[3]; }
    if(iter === 7) { steps[4].i7_x1=x[0]; steps[4].i7_x2=x[1]; steps[4].i7_x3=x[2]; steps[4].i7_x4=x[3]; }
    if(iter === targetN) { steps[5].iN_x1=x[0]; steps[5].iN_x2=x[1]; steps[5].iN_x3=x[2]; steps[5].iN_x4=x[3]; }
  }
  return steps;
}

function calcDet(m) {
  if (m.length === 1) return m[0][0];
  if (m.length === 2) return m[0][0] * m[1][1] - m[0][1] * m[1][0];
  let det = 0;
  for (let c = 0; c < m.length; c++) {
    let sub = [];
    for (let r = 1; r < m.length; r++) {
      let row = [];
      for (let j = 0; j < m.length; j++) if (j !== c) row.push(m[r][j]);
      sub.push(row);
    }
    det += Math.pow(-1, c) * m[0][c] * calcDet(sub);
  }
  return det;
}
function replaceCol(matrix, vector, colIndex) {
  let n = matrix.map(r => [...r]); 
  for (let i = 0; i < matrix.length; i++) n[i][colIndex] = vector[i];
  return n;
}

// Starts (or resumes) a module attempt. A random problem is generated on the
// FIRST open and persisted; reopening returns the SAME problem until the
// attempt is finished, so students cannot "reroll" an easy matrix by leaving.
function startModule(studentId, method) {
  const sid = normId_(studentId);
  const roster = readRoster_();
  const rec = roster.find(r => r.id === sid);
  if (!rec) return { success: false, message: "Student not registered." };

  const existing = getAttemptRecord_(sid, method);
  if (existing && existing.status === 'in-progress') {
    return { success: true, status: 'in-progress', matrixA: existing.matrixA, vectorB: existing.vectorB, targetN: existing.targetN };
  }
  if (existing && existing.status === 'finished') {
    return { success: true, status: 'finished', score: existing.score };
  }

  const prob = generateRandomProblem_();
  try {
    getAttemptsSheet_().appendRow([
      sid, method,
      JSON.stringify(prob.matrixA), JSON.stringify(prob.vectorB),
      prob.targetN, 'in-progress', new Date(), '', '', ''
    ]);
    return { success: true, status: 'in-progress', matrixA: prob.matrixA, vectorB: prob.vectorB, targetN: prob.targetN };
  } catch (e) {
    console.log('StartModule Error: ' + e);
    return { success: false, message: "Could not start the module." };
  }
}

// Records whatever the student has so far and closes the attempt (used when the
// student exits/leaves before finishing). Idempotent — safe to call repeatedly.
function giveUpLab(studentId, method, answers) {
  const sid = normId_(studentId);
  const attempt = getAttemptRecord_(sid, method);
  if (!attempt || attempt.status !== 'in-progress') {
    return { success: true, alreadyDone: true };
  }
  return finalizeLab(sid, method, answers || {}, null, null, null);
}

// Final submission. The score is ALWAYS recomputed server-side from the stored
// attempt + submitted answers (partial credit), and uploaded files are validated.
function finalizeLab(studentId, method, answers, fileData, oldName, mimeType) {
  const sid = normId_(studentId);
  const roster = readRoster_();
  const rec = roster.find(r => r.id === sid);
  if (!rec) return { success: false, message: "Student not registered." };

  const email = getSessionEmail_();
  bindEmailIfAvailable_(rec);

  // Only an open attempt can be finalized (prevents duplicate submissions).
  const attempt = getAttemptRecord_(sid, method);
  if (!attempt || attempt.status !== 'in-progress') {
    return { success: false, message: "No active attempt to submit. Please start the module again." };
  }

  let score = 0, breakdown = [], correctCount = 0, total = METHOD_STEP_COUNT[method] || 0;
  try {
    const v = validateAllSteps(sid, method, answers || {});
    score = v.score; breakdown = v.breakdown || []; correctCount = v.correctCount; total = v.total;
  } catch (e) { score = 0; }

  let fileUrl = "No File Uploaded";
  if (fileData) {
    const ext = String(oldName || '').split('.').pop().toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return { success: false, message: "File type not allowed. Allowed: " + ALLOWED_EXTENSIONS.join(', '), score: score, breakdown: breakdown };
    }
    const approxBytes = Math.floor(fileData.length * 3 / 4);
    if (approxBytes > MAX_UPLOAD_MB * 1024 * 1024) {
      return { success: false, message: "File is too large (max " + MAX_UPLOAD_MB + " MB).", score: score, breakdown: breakdown };
    }
    try {
      const newFileName = `${rec.last}, ${rec.first} - ${method.toUpperCase()}.${ext}`;
      const folder = DriveApp.getFolderById(UPLOAD_FOLDER_ID);
      const blob = Utilities.newBlob(Utilities.base64Decode(fileData), mimeType || 'application/octet-stream', newFileName);
      fileUrl = folder.createFile(blob).getUrl();
    } catch (e) { fileUrl = "Upload Failed"; }
  }

  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sh = getAttemptsSheet_();
    if (sh) {
      sh.getRange(attempt.row, 6).setValue('finished');   // Status
      sh.getRange(attempt.row, 8).setValue(new Date());   // Finished At
      sh.getRange(attempt.row, 9).setValue(score);        // Score
      sh.getRange(attempt.row, 10).setValue(fileUrl);     // File URL
    }
    getCache_().remove('attempt_' + sid + '_' + method);
    ss.getSheetByName("Scores").appendRow([new Date(), sid, rec.last, rec.first, method.toUpperCase(), score, fileUrl]);
    updateModuleStatus(sid, method, 'Finished');
    return { success: true, status: 'finished', score: score, correctCount: correctCount, total: total, breakdown: breakdown, fileUrl: fileUrl };
  } catch (e) {
    return { success: false, message: "Could not save your submission.", score: score, breakdown: breakdown };
  }
}

// Self-registration for students. The password is stored as a salted SHA-256
// hash (never plaintext). New accounts are 'pending' when REQUIRE_APPROVAL.
function registerStudent(studentId, firstName, lastName, password) {
  const sid = normId_(studentId);
  const f = String(firstName || '').trim();
  const l = String(lastName || '').trim();
  const pwd = String(password || '');
  if (!sid || !f || !l) return { success: false, message: "Please fill in all fields." };
  if (pwd.length < MIN_PASSWORD_LEN) return { success: false, message: "Password must be at least " + MIN_PASSWORD_LEN + " characters." };
  const roster = readRoster_();
  if (roster.some(r => r.id === sid)) return { success: false, message: "This ID is already registered." };
  try {
    const sh = getAccountsSheet_();
    if (!sh) setupDatabase();
    const status = REQUIRE_APPROVAL ? 'pending' : 'approved';
    const salt = makeSalt_();
    const hash = hashPassword_(pwd, salt);
    const email = getSessionEmail_(); // optional — binds their Google email if available
    sh.appendRow([sid, f, l, email, 'student', status, new Date(), status === 'approved' ? new Date() : '', salt, hash]);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const statusSheet = ss.getSheetByName("Module Status");
    if (statusSheet) statusSheet.appendRow([sid, `${l}, ${f}`, 'Pending', 'Pending', 'Pending', 'Pending', 'Pending']);
    return {
      success: true,
      pending: status === 'pending',
      message: status === 'pending' ? 'Account created — awaiting instructor approval.' : 'Registered!'
    };
  } catch (e) {
    console.log('Register Error: ' + e);
    return { success: false, message: "Registration failed. Please try again." };
  }
}

// --- INSTRUCTOR / ADMIN (dedicated portal) ---
function adminLogin(pin) { return String(pin || '') === ADMIN_PIN; }

// Shared gate for all admin endpoints: correct PIN AND an approved admin email,
// OR bootstrap — if no admin accounts exist yet, the first correct PIN wins.
function adminGate_(pin) {
  if (String(pin || '') !== ADMIN_PIN) return { ok: false, message: "Invalid PIN." };
  ensureOwnerAdmin_();
  const email = getSessionEmail_();
  const roster = readRoster_();
  const anyAdmin = roster.some(r => r.role === 'admin' && r.status === 'approved');
  if (!anyAdmin && email) {
    // First instructor: promote this account.
    const sh = getAccountsSheet_();
    sh.appendRow(['', 'Instructor', 'Account', email, 'admin', 'approved', new Date(), new Date(), '', '']);
    return { ok: true, email: email };
  }
  if (!isApprovedAdmin_(email)) return { ok: false, message: "This Google account is not an approved instructor." };
  return { ok: true, email: email };
}

function getAdminData(pin) {
  const gate = adminGate_(pin);
  if (!gate.ok) return { success: false, message: gate.message };
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const out = { students: [], scores: [], status: [], attempts: [], accounts: [], pending: [] };
    const st = ss.getSheetByName("Students");
    if (st && st.getLastRow() > 1) out.students = st.getDataRange().getValues().slice(1);
    const sc = ss.getSheetByName("Scores");
    if (sc && sc.getLastRow() > 1) out.scores = sc.getDataRange().getValues().slice(1);
    const sm = ss.getSheetByName("Module Status");
    if (sm && sm.getLastRow() > 1) out.status = sm.getDataRange().getValues().slice(1);
    const am = ss.getSheetByName("Attempts");
    if (am && am.getLastRow() > 1) out.attempts = am.getDataRange().getValues().slice(1);
    const ac = ss.getSheetByName("Accounts");
    if (ac && ac.getLastRow() > 1) {
      out.accounts = ac.getDataRange().getValues().slice(1);
      out.pending = out.accounts.filter(r => String(r[5] || '').trim().toLowerCase() === 'pending');
    }
    const email = gate.email;
    const adminAcct = out.accounts.find(r =>
      r[3] && String(r[3]).toLowerCase() === email.toLowerCase() && String(r[4]).trim().toLowerCase() === 'admin'
    );
    const adminName = adminAcct ? String(adminAcct[1] || '') + ' ' + String(adminAcct[2] || '') : email;
    return { success: true, data: out, adminName: adminName.trim() };
  } catch (e) {
    return { success: false, message: "Could not load data." };
  }
}

// Adds an account (student or admin) from the portal. Student passwords are hashed.
function adminAddAccount(pin, id, first, last, email, role, password) {
  const gate = adminGate_(pin);
  if (!gate.ok) return { success: false, message: gate.message };
  const sid = normId_(id);
  const f = String(first || '').trim();
  const l = String(last || '').trim();
  if (!sid || !f || !l) return { success: false, message: "Please fill in the ID and full name." };
  const roster = readRoster_();
  if (roster.some(r => r.id === sid)) return { success: false, message: "That ID is already taken." };
  const roleV = String(role || 'student').trim().toLowerCase() === 'admin' ? 'admin' : 'student';
  const pwd = String(password || '');
  if (roleV === 'student' && pwd.length < MIN_PASSWORD_LEN) {
    return { success: false, message: "Student needs a password of at least " + MIN_PASSWORD_LEN + " characters." };
  }
  const salt = roleV === 'student' ? makeSalt_() : '';
  const hash = roleV === 'student' ? hashPassword_(pwd, salt) : '';
  try {
    getAccountsSheet_().appendRow([sid, f, l, email, roleV, 'approved', new Date(), new Date(), salt, hash]);
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const statusSheet = ss.getSheetByName("Module Status");
    if (statusSheet && roleV === 'student') statusSheet.appendRow([sid, `${l}, ${f}`, 'Pending', 'Pending', 'Pending', 'Pending', 'Pending']);
    return { success: true };
  } catch (e) {
    return { success: false, message: "Could not add the account." };
  }
}

// Resets a student's password from the portal (stored hashed).
function adminResetPassword(pin, studentId, newPassword) {
  const gate = adminGate_(pin);
  if (!gate.ok) return { success: false, message: gate.message };
  const pwd = String(newPassword || '');
  if (pwd.length < MIN_PASSWORD_LEN) return { success: false, message: "Password must be at least " + MIN_PASSWORD_LEN + " characters." };
  const sid = normId_(studentId);
  const salt = makeSalt_();
  const hash = hashPassword_(pwd, salt);
  try {
    const sh = getAccountsSheet_();
    const data = sh.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (normId_(data[i][0]) === sid) {
        sh.getRange(i + 1, 9).setValue(salt);   // Password Salt
        sh.getRange(i + 1, 10).setValue(hash);  // Password Hash
        break;
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, message: "Could not reset the password." };
  }
}

// Approve or reject a pending student account.
function adminApprove(pin, studentId, action) {
  const gate = adminGate_(pin);
  if (!gate.ok) return { success: false, message: gate.message };
  const sid = normId_(studentId);
  try {
    const sh = getAccountsSheet_();
    if (sh && sh.getLastRow() > 1) {
      const data = sh.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (normId_(data[i][0]) === sid) {
          const approved = String(action) === 'approve';
          sh.getRange(i + 1, 6).setValue(approved ? 'approved' : 'rejected'); // Status
          sh.getRange(i + 1, 8).setValue(new Date());                        // Approved At
          break;
        }
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, message: "Could not update the account." };
  }
}

// Lets an instructor unlock a finished module so the student can retake it
// (a brand new random problem is generated on their next start).
function adminResetModule(pin, studentId, method) {
  const gate = adminGate_(pin);
  if (!gate.ok) return { success: false, message: gate.message };
  const sid = normId_(studentId);
  try {
    const sh = getAttemptsSheet_();
    if (sh && sh.getLastRow() > 1) {
      const data = sh.getDataRange().getValues();
      const toDelete = [];
      for (let i = 1; i < data.length; i++) {
        if (normId_(data[i][0]) === sid && normId_(data[i][1]).toLowerCase() === String(method).toLowerCase()) {
          toDelete.push(i + 1);
        }
      }
      toDelete.sort((a, b) => b - a);
      toDelete.forEach(r => sh.deleteRow(r));
    }
    getCache_().remove('attempt_' + sid + '_' + method);
    return { success: true };
  } catch (e) {
    return { success: false, message: "Reset failed." };
  }
}