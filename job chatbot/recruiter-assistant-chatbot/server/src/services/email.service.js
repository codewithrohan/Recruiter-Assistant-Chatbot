import nodemailer from "nodemailer";

export const SMTP_NOT_CONFIGURED = "SMTP_NOT_CONFIGURED";

export const sendEmail = async ({ to, subject, body }) => {
  const email = process.env.SMTP_EMAIL?.trim();
  const pass = process.env.SMTP_APP_PASSWORD?.trim();

  if (!email || !pass) {
    const err = new Error(
      "SMTP credentials are not configured. Add SMTP_EMAIL and SMTP_APP_PASSWORD to your .env file."
    );
    err.code = SMTP_NOT_CONFIGURED;
    throw err;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: email, pass },
  });

  await transporter.sendMail({
    from: `"Recruiter Assistant" <${email}>`,
    to,
    subject,
    text: body,
    html: body.replace(/\n/g, "<br>"),
  });
};
