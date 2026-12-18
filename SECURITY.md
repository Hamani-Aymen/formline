# Security

## Supported work

Formline is an MVP. Report vulnerabilities privately. Do not open a public issue for a suspected vulnerability.

## How to report

If GitHub Private Vulnerability Reporting is enabled for `Hamani-Aymen/formline`, use that channel.

If it is not enabled, the reporting contact is pending owner approval. Do not invent or publish an email address in this file.

## Demo account

The live demo uses deliberately public sandbox credentials:

- Email: `demo@formline.app`
- Password: `FormlineDemo2026!`

These credentials are not confidential production secrets. The demo user is a normal form owner. It cannot access other users’ data, change its email or password, or delete itself.

## Secrets

Never commit `.env` files, session tokens, database URLs with real passwords, or signing secrets. Use `.env.example` placeholders only.
