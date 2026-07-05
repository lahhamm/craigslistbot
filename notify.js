const { Resend } = require('resend');

const FROM_EMAIL = process.env.FROM_EMAIL || 'onboarding@resend.dev';

let resend;
function getResendClient() {
  if (!resend) {
    resend = new Resend(process.env.RESEND_API_KEY);
  }
  return resend;
}

function buildEmailBody(listing, draft) {
  return `Link: ${listing.link}

--- Drafted pitch ---
Subject: ${draft.subject}

${draft.body}`;
}

async function notifyLead(listing, draft, notifyEmail) {
  const subject = `New CL Lead: ${listing.title}`;
  const text = buildEmailBody(listing, draft);

  try {
    await getResendClient().emails.send({
      from: FROM_EMAIL,
      to: notifyEmail,
      subject,
      text,
    });
    console.log(`[notify] sent lead email for "${listing.title}"`);
  } catch (err) {
    console.error(`[notify] failed to send email for "${listing.title}": ${err.message}`);
  }
}

module.exports = { notifyLead };
