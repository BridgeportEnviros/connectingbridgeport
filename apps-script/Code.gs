/**
 * Connecting Bridgeport sign-on letter: Google Sheet backend.
 * Bound to the "BE sign-on letter" Google Sheet (Extensions → Apps Script).
 *
 * - doPost: saves a submission from the public page as a new row.
 * - doGet ?action=summary: public JSON with the names a BE
 *   leader ticked "Show name" for (count = how many), and ONLY the quotes and logos that the
 *   signer consented to AND a BE leader turned on.
 * - Menu "Sign-on letter": set up the sheet, add a signer by hand, upload a
 *   logo for a row.
 *
 * Optional Script Property NOTIFY_EMAIL: comma-separated addresses that get
 * an email for each new signer (Project Settings → Script properties).
 */

const SHEET = 'Submissions';
// Only what the form collects, plus the columns BE leaders use to review signers.
const HEADERS = [
  'Submitted', 'ID', 'Organization', 'Contact name', 'Role', 'Email',
  'Authorized', 'Quote', 'OK to share quote', 'OK to show logo',
  'Language', 'Collected by',
  'Show name', 'Show quote', 'Show logo', 'Logo URL', 'Logo preview',
  'Exclude', 'Notes'
];
const COL = Object.fromEntries(HEADERS.map((h, i) => [h, i + 1]));
const REVIEW_COLS = ['Show name', 'Show quote', 'Show logo', 'Exclude'];
const CHECKBOX_COLS = REVIEW_COLS.concat(['Authorized', 'OK to share quote', 'OK to show logo']);
const LOGO_FOLDER = 'BE sign-on logos';

/* ---------- public endpoints ---------- */

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents || '{}');
    if (d.hp) return json_({ ok: true });                  // honeypot filled: quietly drop
    if (Number(d.elapsed) < 3000) return json_({ ok: true }); // filled faster than a person can
    const s = v => String(v == null ? '' : v).trim();
    const clip = (v, n) => s(v).slice(0, n);
    const org = clip(d.org, 140), name = clip(d.name, 100), role = clip(d.role, 100), email = clip(d.email, 160);
    if (!org || !name || !role || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || d.authorized !== true) {
      return json_({ ok: false, error: 'missing' });
    }
    const id = clip(d.id, 64);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sh = sheet_();
      if (id && sh.getLastRow() > 1) {                      // retried submission: already saved
        const ids = sh.getRange(2, COL['ID'], sh.getLastRow() - 1, 1).getValues().flat();
        if (ids.indexOf(id) !== -1) return json_({ ok: true });
      }
      const quote = clip(d.quote, 1500);
      const row = new Array(HEADERS.length).fill('');
      const set = (h, v) => { row[COL[h] - 1] = v; };
      set('Submitted', new Date());
      set('ID', id);
      set('Organization', safe_(org));
      set('Contact name', safe_(name));
      set('Role', safe_(role));
      set('Email', safe_(email));
      set('Authorized', true);
      set('Quote', safe_(quote));
      set('OK to share quote', d.okQuote === true && !!quote);
      set('OK to show logo', d.okLogo === true);
      set('Language', clip(d.lang, 5));
      set('Collected by', safe_(clip(d.volunteer, 80)));
      set('Show name', false);
      set('Show quote', false);
      set('Show logo', false);
      set('Exclude', false);
      appendSigner_(sh, row);
    } finally {
      lock.releaseLock();
    }
    CacheService.getScriptCache().remove('summary');
    notify_(org, name, role);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doGet(e) {
  if ((e.parameter.action || '') !== 'summary') return json_({ ok: true });
  const cache = CacheService.getScriptCache();
  const hit = cache.get('summary');
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  const out = { count: 0, names: [], logos: [], quotes: [] };
  if (n > 0) {
    const rows = sh.getRange(2, 1, n, HEADERS.length).getValues();
    const g = (r, h) => r[COL[h] - 1];
    rows.forEach(r => {
      if (!g(r, 'Organization') || g(r, 'Exclude') === true) return;
      const name = String(g(r, 'Organization')).replace(/^'/, '');
      if (g(r, 'Show name') === true) out.names.push(name);
      if (g(r, 'OK to show logo') === true && g(r, 'Show logo') === true && /^https:\/\//.test(g(r, 'Logo URL'))) {
        out.logos.push({ name: name, logo: String(g(r, 'Logo URL')) });
      }
      if (g(r, 'OK to share quote') === true && g(r, 'Show quote') === true && g(r, 'Quote')) {
        out.quotes.push({ name: name, quote: String(g(r, 'Quote')).replace(/^'/, '') });
      }
    });
  }
  out.names.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  out.count = out.names.length;  // the page's count always matches the names it lists
  const body = JSON.stringify(out);
  cache.put('summary', body, 60);
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- sheet tools for BE leaders ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Sign-on letter')
    .addItem('Add a signer by hand…', 'addSignerByHand')
    .addItem('Upload logo for selected row…', 'showLogoSidebar')
    .addItem('Refresh public page now', 'clearSummaryCache')
    .addSeparator()
    .addItem('Set up / repair sheet', 'setupSheet')
    .addToUi();
}

/** Clears the 60-second cache so review changes show on the page right away. */
function clearSummaryCache() {
  CacheService.getScriptCache().remove('summary');
  SpreadsheetApp.getActive().toast('The public page will show your changes on its next load.');
}
function onEdit(e) {
  const h = HEADERS[e.range.getColumn() - 1];
  if (e.range.getSheet().getName() === SHEET && (REVIEW_COLS.indexOf(h) !== -1 || h === 'Logo URL' || h === 'Quote')) {
    CacheService.getScriptCache().remove('summary');
  }
}

/**
 * For an organization that signed by email, on paper or in a meeting:
 * adds a row with its name already showing on the page.
 */
function addSignerByHand() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('Add a signer by hand',
    'Organization or business name, exactly as it should appear on the page:', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const org = res.getResponseText().trim().slice(0, 140);
  if (!org) return;
  const row = new Array(HEADERS.length).fill('');
  const set = (h, v) => { row[COL[h] - 1] = v; };
  set('Submitted', new Date());
  set('ID', 'manual-' + Utilities.getUuid());
  set('Organization', safe_(org));
  set('Authorized', true);
  set('OK to share quote', false);
  set('OK to show logo', false);
  set('Collected by', 'Added by hand');
  set('Show name', true);
  set('Show quote', false);
  set('Show logo', false);
  set('Exclude', false);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { appendSigner_(sheet_(), row); } finally { lock.releaseLock(); }
  CacheService.getScriptCache().remove('summary');
  SpreadsheetApp.getActive().toast(org + ' was added and shows on the page. Add contact details in its row if you have them.');
}

function setupSheet() {
  const sh = sheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { matchColumns_(sh); tidyRows_(sh); } finally { lock.releaseLock(); }
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#f3ffeb').setFontColor('#274e13').setWrap(true);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(COL['Organization']);
  // Checkboxes go only on rows that hold a signer (tidyRows_ and appendSigner_ add them).
  // An empty checkbox counts as a filled cell, so boxes on blank rows would push
  // every new signer to the bottom of the sheet.
  const max = sh.getMaxRows() - 1;
  // Review columns stand out in deep green headers.
  REVIEW_COLS.concat(['Logo URL', 'Logo preview', 'Notes']).forEach(h => {
    sh.getRange(1, COL[h]).setBackground('#1b370d').setFontColor('#ffffff');
  });
  sh.getRange(2, COL['Submitted'], max, 1).setNumberFormat('mmm d, h:mm am/pm');
  sh.getRange(2, COL['Quote'], max, 1).setWrap(true);
  sh.setColumnWidth(COL['Quote'], 320);
  sh.setColumnWidth(COL['Logo preview'], 90);
  sh.hideColumns(COL['ID']);
  // Highlight rows a leader still needs to review: consent given, nothing turned on yet.
  const rng = sh.getRange(2, 1, max, HEADERS.length);
  const L = col_(COL['OK to share quote']), M = col_(COL['OK to show logo']), N = col_(COL['Show name']),
        R = col_(COL['Show quote']), S = col_(COL['Show logo']), W = col_(COL['Exclude']);
  const rules = [
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$' + W + '2=TRUE')
      .setFontColor('#9aa39a').setStrikethrough(true).setRanges([rng]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($C2<>"",OR(NOT($' + N + '2),AND($' + L + '2,NOT($' + R + '2)),AND($' + M + '2,NOT($' + S + '2))))')
      .setBackground('#fff1e3').setRanges([rng]).build()
  ];
  sh.setConditionalFormatRules(rules);
  logoFolder_();
  SpreadsheetApp.getActive().toast('Sheet is set up. Logos save to the "' + LOGO_FOLDER + '" folder in your Drive; move it wherever you like. Orange rows still need a look.');
}

function showLogoSidebar() {
  SpreadsheetApp.getUi().showSidebar(
    HtmlService.createHtmlOutputFromFile('LogoSidebar').setTitle('Upload a logo'));
}

/** Called by the sidebar: details of the selected row. */
function getSelectedRow() {
  const sh = SpreadsheetApp.getActiveSheet();
  const r = sh.getActiveRange() ? sh.getActiveRange().getRow() : 0;
  if (sh.getName() !== SHEET || r < 2) return { row: 0 };
  const v = sh.getRange(r, 1, 1, HEADERS.length).getValues()[0];
  return { row: r, org: String(v[COL['Organization'] - 1]), consent: v[COL['OK to show logo'] - 1] === true,
           current: String(v[COL['Logo URL'] - 1]) };
}

/** Called by the sidebar: saves the image to Drive and links it to the row. */
function saveLogo(row, dataUrl, fileName, turnOn) {
  const m = /^data:(image\/(png|jpeg|webp|gif|svg\+xml));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Please choose a PNG, JPG, WebP, GIF or SVG image.');
  const sh = sheet_();
  const org = String(sh.getRange(row, COL['Organization']).getValue());
  const blob = Utilities.newBlob(Utilities.base64Decode(m[3]), m[1], (org || 'logo') + ' – ' + (fileName || 'logo'));
  const file = Drive.Files.create({ name: blob.getName(), parents: [logoFolder_()] }, blob);
  Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.id);   // view-only, anyone with the link
  const url = 'https://drive.google.com/thumbnail?id=' + file.id + '&sz=w400';
  sh.getRange(row, COL['Logo URL']).setValue(url);
  if (turnOn) sh.getRange(row, COL['Show logo']).setValue(true);
  CacheService.getScriptCache().remove('summary');
  return url;
}

/* ---------- helpers ---------- */

/**
 * ID of the Drive folder that holds signer logos. The script makes it once and remembers it,
 * so you can move or rename it anywhere in Drive afterwards and uploads still land there.
 * Uses the Drive API service (enabled in appsscript.json), which works with the limited
 * "only files this app made" permission; the plain DriveApp service needs access to all of Drive.
 */
function logoFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('LOGO_FOLDER_ID');
  if (id) {
    try {
      if (!Drive.Files.get(id, { fields: 'id,trashed' }).trashed) return id;
    } catch (e) { /* deleted or out of reach: make a new one below */ }
  }
  const folder = Drive.Files.create({ name: LOGO_FOLDER, mimeType: 'application/vnd.google-apps.folder' });
  props.setProperty('LOGO_FOLDER_ID', folder.id);
  return folder.id;
}

/**
 * Rearranges an existing sheet to match HEADERS, matching columns by name so no
 * row loses its data. Columns the form no longer uses are removed; anything that
 * was typed in them is kept in that row's Notes.
 */
function matchColumns_(sh) {
  const lastCol = sh.getLastColumn();
  if (!lastCol) return;
  const have = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  if (have.length === HEADERS.length && have.every((h, i) => h === HEADERS[i])) return;
  const at = {};
  have.forEach((h, i) => { if (h && !(h in at)) at[h] = i; });
  const dropped = have.map((h, i) => [h, i]).filter(([h]) => h && HEADERS.indexOf(h) === -1 && h !== 'Quote words');
  const n = sh.getLastRow() - 1;
  const old = n > 0 ? sh.getRange(2, 1, n, lastCol).getValues() : [];
  const rows = old.map(r => {
    const out = HEADERS.map(h => (h in at && h !== 'Logo preview') ? r[at[h]] : '')
      .map(v => typeof v === 'string' ? safe_(v) : v);
    const kept = dropped.filter(([, i]) => r[i] !== '' && r[i] !== false && r[i] !== null)
      .map(([h, i]) => h + ': ' + r[i]);
    if (kept.length) {
      const k = HEADERS.indexOf('Notes');
      out[k] = [out[k], ...kept].filter(String).join('\n');
    }
    return out;
  });
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.showColumns(1, sh.getMaxColumns());
  sh.setFrozenColumns(0);
  if (sh.getMaxColumns() > HEADERS.length) {
    sh.deleteColumns(HEADERS.length + 1, sh.getMaxColumns() - HEADERS.length);
  }
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  if (rows.length) {
    sh.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
    const T = col_(COL['Logo URL']);
    sh.getRange(2, COL['Logo preview'], rows.length, 1)
      .setFormulas(rows.map((_, i) => ['=IF(' + T + (i + 2) + '="","",IMAGE(' + T + (i + 2) + '))']));
  }
}

/**
 * Moves every signer up so the rows start at row 2 with no gaps, and takes the
 * checkboxes off blank rows. Fixes sheets where new signers landed far down the sheet.
 */
function tidyRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return;
  const all = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const keyCols = ['Submitted', 'ID', 'Organization', 'Contact name', 'Email', 'Notes'].map(h => COL[h] - 1);
  const p = COL['Logo preview'] - 1;
  const rows = all.filter(r => keyCols.some(i => r[i] !== '' && r[i] !== null))
    .map(r => r.map((v, i) => i === p ? '' : (typeof v === 'string' ? safe_(v) : v)));
  const span = sh.getRange(2, 1, last - 1, HEADERS.length);
  span.clearContent();
  span.clearDataValidations();
  if (!rows.length) return;
  sh.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
  const T = col_(COL['Logo URL']);
  sh.getRange(2, COL['Logo preview'], rows.length, 1)
    .setFormulas(rows.map((_, i) => ['=IF(' + T + (i + 2) + '="","",IMAGE(' + T + (i + 2) + '))']));
  const box = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  CHECKBOX_COLS.forEach(h => {
    const c = COL[h] - 1;
    sh.getRange(2, COL[h], rows.length, 1)
      .setValues(rows.map(r => [r[c] === true]))
      .setDataValidation(box);
  });
}

/** Appends a signer row with its logo preview formula and checkboxes. */
function appendSigner_(sh, row) {
  sh.appendRow(row);
  const r = sh.getLastRow();
  const T = col_(COL['Logo URL']) + r;
  sh.getRange(r, COL['Logo preview']).setFormula('=IF(' + T + '="","",IMAGE(' + T + '))');
  const box = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  CHECKBOX_COLS.forEach(h => sh.getRange(r, COL[h]).setDataValidation(box));
}

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sh;
}
function col_(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
/** Stops anything a signer types from running as a spreadsheet formula. */
function safe_(v) { return /^[=+\-@]/.test(v) ? "'" + v : v; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function notify_(org, name, role) {
  const to = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL');
  if (!to) return;
  try {
    MailApp.sendEmail(to, 'New sign-on: ' + org,
      org + ' signed the Connecting Bridgeport letter (' + name + ', ' + role + ').\n\nReview it: ' + SpreadsheetApp.getActive().getUrl());
  } catch (err) { console.error(err); }
}
