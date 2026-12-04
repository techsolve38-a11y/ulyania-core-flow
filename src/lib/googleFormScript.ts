// The Apps Script an admin pastes into their Google Form (Form editor → ⋮ → Apps Script).
export function googleFormScript(endpoint: string, token: string) {
  return `// Ulyania: sends each new form response to Review Applications as a Salary Loan.
// 1) Paste this whole file, replacing what is there, and press Save.
// 2) Choose "setup" in the function list at the top and press Run. Allow the permissions.
// Done. To send responses that came in before setup, run "sendAllResponses" once
// (each response is only ever recorded once, so running it again is safe).

const ULYANIA_URL = ${JSON.stringify(endpoint)};
const ULYANIA_KEY = ${JSON.stringify(token)};

function setup() {
  const form = FormApp.getActiveForm();
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'onResponse')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onResponse').forForm(form).onFormSubmit().create();
  Logger.log('Connected. New responses will appear in Review Applications.');
}

function onResponse(e) {
  sendResponse_(e.response, true);
}

function sendAllResponses() {
  const responses = FormApp.getActiveForm().getResponses();
  let ok = 0, failed = 0;
  responses.forEach(r => { sendResponse_(r, false) ? ok++ : failed++; });
  Logger.log(ok + ' sent, ' + failed + ' failed (see messages above).');
}

function sendResponse_(response, emailOnFailure) {
  const answers = response.getItemResponses().map(ir => {
    const item = ir.getItem();
    let answer = ir.getResponse();
    if (item.getType() === FormApp.ItemType.FILE_UPLOAD) {
      answer = [].concat(answer).map(id => 'https://drive.google.com/open?id=' + id);
    } else if (Array.isArray(answer)) {
      answer = answer.map(a => Array.isArray(a) ? a.join(' / ') : String(a));
    }
    return { question: item.getTitle(), answer: answer };
  });
  const payload = {
    token: ULYANIA_KEY,
    response_id: response.getId(),
    submitted_at: response.getTimestamp().toISOString(),
    respondent_email: response.getRespondentEmail() || null,
    answers: answers,
  };
  let code = 0, text = '';
  for (let attempt = 0; attempt < 3 && code !== 200; attempt++) {
    if (attempt) Utilities.sleep(3000 * attempt);
    try {
      const res = UrlFetchApp.fetch(ULYANIA_URL, {
        method: 'post', contentType: 'application/json',
        payload: JSON.stringify(payload), muteHttpExceptions: true,
      });
      code = res.getResponseCode(); text = res.getContentText();
    } catch (err) { text = String(err); }
    if (code >= 400 && code < 500) break; // the response itself has a problem; retrying won't help
  }
  if (code === 200) return true;
  Logger.log('Not sent (' + code + '): ' + text);
  if (emailOnFailure) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
      'Loan application from the Google Form was NOT recorded',
      'A form response could not be sent to Ulyania.\\n\\nReason: ' + text +
      '\\n\\nOpen the response in Google Forms and enter it in the app by hand, ' +
      'or fix the form and run "sendAllResponses" from the Apps Script editor.');
  }
  return false;
}
`;
}
