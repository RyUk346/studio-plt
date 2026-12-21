import nodemailer from "nodemailer";

/* Invitations and password codes, sent through any SMTP account. Without one,
   the master can still copy invitation links and send them another way. */

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const htmlPage = (body) =>
  `<div style="max-width:480px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1c1917">${body}</div>`;

export function createMail(env = process.env) {
  const host = env.SMTP_HOST;
  const port = Number(env.SMTP_PORT) || 587;
  const address = env.MAIL_FROM || env.SMTP_USER;
  const enabled = Boolean(host && address);
  const isLocal = host === "localhost" || host === "127.0.0.1";

  const transport =
    enabled &&
    nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port !== 465 && !isLocal,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });

  const send = (message) =>
    transport.sendMail({
      from: { name: env.MAIL_FROM_NAME || "Studio PLT", address },
      ...message,
    });

  return {
    enabled,

    sendInvite: ({ to, link, invitedBy, days }) =>
      send({
        to,
        subject: "You're invited to the Studio PLT screen admin",
        text: `${invitedBy} has invited you to help manage the Studio PLT screen.\n\nSet up your account:\n${link}\n\nThe link works once and expires in ${days} days. If you weren't expecting this, you can ignore it.`,
        html: htmlPage(
          `<p>${escapeHtml(invitedBy)} has invited you to help manage the Studio PLT screen.</p>
           <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#1c1917;color:#fff;text-decoration:none">Set up your account</a></p>
           <p style="color:#57534e">The link works once and expires in ${days} days. If you weren't expecting this, you can ignore it.</p>`,
        ),
      }),

    sendResetCode: ({ to, code, minutes }) =>
      send({
        to,
        subject: "Your Studio PLT password code",
        text: `Your code to choose a new password is ${code}\n\nIt expires in ${minutes} minutes. If you didn't ask for it, you can ignore this email. Never share the code.`,
        html: htmlPage(
          `<p>Your code to choose a new password:</p>
           <p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:16px 0">${code}</p>
           <p style="color:#57534e">It expires in ${minutes} minutes. If you didn't ask for it, you can ignore this email. Never share the code.</p>`,
        ),
      }),
  };
}
