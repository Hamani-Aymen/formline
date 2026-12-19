# Security

## Supported work

Formline is an MVP. Report vulnerabilities privately. Do not open a public issue for a suspected vulnerability.

## How to report

Use GitHub Private Vulnerability Reporting for `Hamani-Aymen/formline`.

Do not publish an email address in this file. Enabling Private Vulnerability Reporting is an owner GitHub setting.

## Demo account

The live demo uses deliberately public sandbox credentials:

- Email: `demo@formline.app`
- Password: `FormlineDemo2026!`

These credentials are not confidential production secrets. The demo user is a normal form owner. It cannot access other users’ data, change its email or password, or delete itself. It cannot unpublish or delete the two canonical demo forms.

Anyone with the public demo credentials can read and change demo-owned forms and submissions. Do not enter confidential or personal information into the demo account.

## Secrets

Never commit `.env` files, session tokens, database URLs with real passwords, or signing secrets. Use `.env.example` placeholders only.
