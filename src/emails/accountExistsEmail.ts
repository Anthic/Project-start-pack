/**
 * Sent when somebody tries to register with an address that already has an account.
 * Registration answers the same way for new and existing addresses (so the form cannot be used to
 * find out who is registered); the real owner learns the truth here, in their own inbox.
 * Contains no user-supplied text.
 */
export const accountExistsEmail = (frontendUrl: string) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>You already have an account</title></head>
<body style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f6f9fc; margin: 0; padding: 0; line-height: 1.6;">
  <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; padding: 30px 24px; text-align: center;">
    <h1 style="color: #333333; font-size: 24px; margin-top: 0;">You already have an account</h1>
    <p style="font-size: 16px; color: #333333;">Someone (hopefully you) tried to sign up with this email address, but it is already registered.</p>
    <p style="font-size: 16px; color: #333333;">You can log in, or reset your password if you forgot it:</p>
    <p><a href="${frontendUrl}/login" style="display: inline-block; background-color: #FF7600; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 16px;">Go to login</a></p>
    <p style="font-size: 14px; color: #888888; margin-top: 30px;">If this was not you, you can ignore this email. Nothing about your account has changed.</p>
  </div>
</body>
</html>`;
