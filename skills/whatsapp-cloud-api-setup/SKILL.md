---
name: whatsapp-cloud-api-setup
description: "Sets up the official WhatsApp Business Platform (Cloud API) on Meta: verified portfolio, app, webhook, system user, WhatsApp account, payment and a disposable phone number, in the order that works, with a browser agent doing the clicking."
argument-hint: "[portfolio|app|number|webhook|token|agent] <what is being set up>"
use-when:
  - configuring the official WhatsApp API (Cloud API, WABA) for a business for the first time
  - buying and registering a disposable phone number (Chipmassa, temporary virtual number, SMS rental) for the API
  - Meta says the number is "already in use", "inaccessible" or "WhatsApp needs more information"
  - setting up the app, webhook fields, system user, permanent token or payment method on Meta Business, developers.facebook.com or WhatsApp Manager
  - deciding how many numbers, which send limit tier or one number per event
  - handing the Meta screens to a browser agent (ChatGPT agent mode, Claude in Chrome) and writing its prompts
  - API do WhatsApp, WhatsApp oficial, número descartável, número temporário, chip, BM, portfólio empresarial, conta do WhatsApp, usuário do sistema, token permanente
do-not-use-for:
  - sending messages or building templates in code once the account works
  - the unofficial WhatsApp Web automation or QR-code libraries
  - Meta Ads, Instagram or Facebook Page setup
metadata:
  version: "1.0.0"
  license: MIT
---

## When to use

Use this skill to take a business from zero to a WhatsApp number that sends and receives through the official API, and to avoid the mistakes that cost time or a number. It covers the Meta side only. Prices and limits below are as of 12/2026 and change; confirm on the screen before relying on them.

## The number is disposable (read this first)

A rented SMS number from a service such as Chipmassa ("Números Virtuais", then "Números Temporários", service WhatsApp) is the right kind of number for the API. Do not buy a permanent or monthly number.

- You buy it once (about R$ 10.37 with a random area code, about R$ 14.36 when you pick the code, in 12/2026). Keep about R$ 15 of balance per number.
- You receive the activation SMS once. The window is about 20 minutes; with no SMS the amount is returned.
- Meta validates the code and the number stays tied to the API. Nobody else can activate it again. There is no rent and no renewal.
- If Meta says the number is "already in use on WhatsApp" or "inaccessible", wait about 2 minutes, cancel in the service (the credit comes back) and try another. Repeat until one passes, and record how many attempts it took.
- When a number stops working one day, buy another and swap it in.
- Trap: the "permanent numbers" page of these services pre-selects an annual plan and asks for identity checks. If the browser lands there, go back. The right path is the temporary numbers page. A model that suggests "permanent" or "renewal" is wrong.

## Limits that shape the plan

- A verified portfolio (business manager) holds up to 20 numbers; an unverified one holds about 2 numbers and a much lower daily send level. Count test numbers and idle numbers too.
- The sending level (250 business-initiated conversations per 24 h, then 2,000, and up) belongs to the whole portfolio, not to one number. Every system sharing the portfolio spends the same quota.
- "WhatsApp needs more information" next to a number is the 250 per 24 h level. It is not a form to fill. The level rises with quality use.
- Templates and payment method belong to the WhatsApp account (WABA), so every number in that account shares them.
- Plan numbers: one number per event is the safest way to know which event an inbound reply belongs to (consultant advice). Do not reuse an active number in two events at once; when the event is over, retire it and the slot returns to the 20. A single fixed number for system notices is also fine. Identify the event by the sender's phone number only if people never take part in two events at the same time.

## Order on Meta

Do the steps in this order. Each one unblocks the next.

1. Verified portfolio. Business verification first, because it sets the number cap and the level.
2. App. Type business, use case WhatsApp. Fill in the privacy policy URL, the data deletion instructions URL (a page section is enough), the category (Messaging fits) and a 1024x1024 icon, then switch the app to Live. While the app is in development, Meta does not deliver real-number webhooks. The Live switch can contradict the panel for a while; check again later. The number purchase does not depend on this step, so do not block on it.
3. Webhook. Callback URL plus verify token, then subscribe the fields: `messages`, `message_template_status_update`, `template_category_update`, `phone_number_quality_update`, `user_preferences`. Do not change a callback that another system already uses.
4. System user. Role Employee ("Funcionário"), full control of the app and of the WhatsApp account. The permanent token is generated by the owner and pasted straight into the target system, with `whatsapp_business_messaging` and `whatsapp_business_management`. It never goes through an agent or a chat.
5. WhatsApp account. Create a new one: name, category Other, time zone, and the final display name (it must relate to the business name or Meta refuses it). Do not touch the other options. The first number creates the account. Do not put real numbers on the Meta test account. The CAPTCHA and the terms acceptance belong to the human.
6. Number. Buy it (previous section), add it as a new number in that account (Brazil +55), type the SMS code.
7. Payment method, right after the number is validated. There is a known bug where the page shows a card but the app says there is none, and someone lost the number. Confirm the account no longer shows a payment warning.
8. Attach the account to the system user with full access.
9. The hidden step: in the app, WhatsApp, API Setup, use the temporary token that the page itself generates, pick the new number as sender, put the phone of someone on the team as recipient and press Send message. It may return an error. That click is what associates the number with the app. Repeat for every new number.
10. Register the template(s) on the account, then check status through the API or the manager.

## Using a browser agent for the clicking

- It cannot upload a local file unless the extension has "Allow access to file URLs" on (Chrome extension settings). Without it, the human uploads the icon.
- Secrets never pass through it: token, app secret, verify token, passwords. The human copies and pastes them. The SMS code can pass, only to be typed on Meta.
- It must stop and call the human at the PIN (two-step verification), at payment, at CAPTCHA and at the terms. It must not delete accounts, apps, numbers or templates, and must not change payment without confirmation.
- Prompts: one step at a time, show the result of each, give the exact path to click, state the authorization (balance already paid, DDD choice) and ask for a closing report with IDs (WABA, phone number id), status and what depends on the human.
- First session: read-only survey (portfolio, WABAs, numbers, apps, subscribed fields, system users, templates), then approve changes in small batches.

## After setup

- Record in a file, outside any public repo: portfolio, app and WABA ids, phone number id, display name, which number is for what, attempts and cost.
- Verify with a real send to a team phone, delivery and read statuses coming back by webhook, and an opt-out reply.
- Quality drops can lower the level; watch `phone_number_quality_update`.
