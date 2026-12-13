/**
 * Mailer service.
 *
 * MVP transport: the message is written to the server log (console) —
 * a real SMTP transport plugs in behind the same interface later.
 * The user-facing flow (code generation, expiry, resend) is identical.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

class ConsoleMailer implements Mailer {
  async send(msg: MailMessage): Promise<void> {
    // eslint-disable-next-line no-console
    console.log(`[mail] to=${msg.to} subject=${msg.subject}\n${msg.text}`);
  }
}

let mailer: Mailer | null = null;

export function getMailer(): Mailer {
  if (!mailer) mailer = new ConsoleMailer();
  return mailer;
}

/** Test hook: swap the mailer implementation. */
export function setMailer(m: Mailer | null): void {
  mailer = m;
}
