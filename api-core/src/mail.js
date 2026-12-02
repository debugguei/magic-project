import { config } from './config.js';

// Envio de e-mail pela API HTTP do Brevo (sem biblioteca, só fetch).
export const mailReady = () => Boolean(config.brevoApiKey && config.mailFrom);

export async function sendMail({ to, subject, text, html }) {
  if (!mailReady()) throw new Error('E-mail não configurado (falta BREVO_API_KEY ou MAIL_FROM no .env)');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: config.mailFromName, email: config.mailFrom },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Brevo respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
