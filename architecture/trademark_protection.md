1) Architecture document (Markdown)
# Furrywise IP & Content-Safety Architecture

## 1. Goals & Scope

**Goal:** Reduce copyright and trademark infringement risk in the Furrywise Pet Products LLC ecosystem and demonstrate “reasonable steps” to avoid and respond to problematic content.

This document covers:

- Legal / policy surface (Terms of Use, Content & IP Rules, FAQ).
- UX mechanisms (warnings, confirmations, reporting).
- Backend controls (prompt hygiene, Azure image screening).
- Data model (Cosmos DB consent + compliance metadata).
- Auditability and manual screening processes.

Assumed stack:

- **Client:** React Native (Expo) mobile app.
- **Backend:** Azure Functions (TypeScript), HTTP APIs.
- **Data:** Cosmos DB (NoSQL), Azure Storage (Blob, Queues).
- **AI:** OpenAI image APIs, Azure AI Vision / Custom Vision for screening.

---

## 2. High-Level Flow

1. User uploads photo + prompt and/or selects existing pet.
2. App sends metadata to Furrywise backend (HTTP function).
3. Backend enqueues a cartoonization job in Azure Storage Queue.
4. `workerCartoonize` function:
   - Fetches source image from Blob.
   - Runs **pre-screening** (logos, faces as needed).
   - Calls OpenAI image API with “no trademarks/logos/characters” instructions.
   - Runs **post-screening** (logos, obvious branded content).
   - Stores output in Blob + metadata in Cosmos, including `complianceStatus`.
5. Store/cart/order endpoints only allow assets with `complianceStatus = "safe"`.

---

## 3. Legal & Policy Layer

### 3.1 Terms of Use + Content & IP Rules

Create two human-readable but lawyer-reviewed documents:

- **Terms of Use:** general contract (account, payments, shipping, returns, limitations of liability, dispute resolution).
- **Content & IP Rules:** section that governs:
  - Ownership of user content.
  - Prohibited content (logos, brands, famous characters, other people’s artwork).
  - License to Furrywise for operating the service (hosting, printing, handling products).
  - Moderation / removal rights.
  - Takedown process and repeat-infringer policy.

The Content & IP Rules should explicitly:

- Ban prompts and uploads that contain **logos, brand names, sports teams, and famous characters** to reduce trademark risk. :contentReference[oaicite:1]{index=1}  
- Require users to promise that they **own or have rights** to everything they upload or generate.
- Reserve Furrywise’s right to **remove content and cancel orders** that appear to infringe IP.
- Explain how rights holders can **report IP issues** (notice-and-takedown).

### 3.2 Consent Surfaces (Clickwrap)

Use **clickwrap** (checkbox or explicit button) instead of passive “browsewrap” to make terms enforceable and auditable. :contentReference[oaicite:2]{index=2}  

Key acceptance points:

1. **Onboarding / first use (guest or logged-in)**
   - Screen: “By using Furrywise, you agree to our Terms of Use and Content & IP Rules.”
   - Control: unchecked checkbox + “I agree and continue” button.

2. **Before first AI generation**
   - Short callout about IP rules (no logos, characters) + “I understand” button.
   - This is more about education than contract, but still logged.

3. **Before checkout / order placement**
   - IP-focused confirmation: “I confirm I own or have rights to this design and it does not contain logos, team names, or famous characters.” 
   - Checkbox + “Place order” button.

### 3.3 Consent Storage in Cosmos DB

Each **User** (and guest identity) document should record:

```jsonc
"legal": {
  "termsOfUse": {
    "version": "2025-11-30-v1",
    "acceptedAt": "2025-11-30T20:15:32.123Z",
    "acceptedIp": "203.0.113.42",
    "source": "ios-app",
    "captureScreenId": "tos-screen-v3"
  },
  "contentIpPolicy": {
    "version": "2025-11-30-v1",
    "acceptedAt": "2025-11-30T20:16:02.456Z",
    "acceptedIp": "203.0.113.42",
    "source": "ios-app",
    "captureScreenId": "content-ip-screen-v2"
  }
}


For each order, snapshot what the user affirmed:

"legalAcceptance": {
  "termsOfUseVersion": "2025-11-30-v1",
  "contentIpPolicyVersion": "2025-11-30-v1",
  "acceptedAt": "2025-12-02T04:10:11.000Z",
  "acceptedByUserId": "user_abc123",
  "acceptedFromIp": "203.0.113.42",
  "source": "ios-app",
  "ipStatement": "I confirm I own or have rights to this design and it does not contain logos, team names, or famous characters."
}


Optionally maintain a separate LegalEvents container for an append-only audit trail of acceptance events.

4. UX & Education Layer
4.1 Clear Content Warnings

Upload / “Add Details” screen:

Short warning: “Please don’t include brand logos, sports jerseys, or famous characters. We may block or delete designs that break these rules.”

Provide a link: “See Content & IP Rules”.

Cartoonize / customization screen:

Highlight prohibited content with icons (no ™, no team logo, no Mickey ears, etc.).

Avoid dark patterns: make it obvious and readable.

Checkout screen:

IP confirmation checkbox (see above).

Inline explanation: “This helps us respect other people’s intellectual property.”

4.2 FAQ & Help Content

Create a lightweight FAQ under “Help”:

“Can I use my favorite team’s logo?” → “No, we can’t print official logos or team jerseys. We can do a generic sports theme around your pet.”

“Can you print movie or game characters?” → “No. Use original, non-branded ideas.”

“Who owns the artwork?” → plain-English explanation of user vs. platform rights.

This aligns with legal guidance that platforms should educate users to not include protected brands or copyrighted works in prompts or uploads. 
Houston Law Review
+3
DLA Piper
+3
WEBPEAK
+3

4.3 Reporting Flow

Add “Report” actions wherever images are shown (user gallery, shared links, any public views):

Reasons list includes “Possible copyright/trademark issue”.

Backend logs a report event and flags the associated asset for review.

Notice-and-takedown for IP complaints (from rights holders) can be routed through the same pipeline with higher priority. 
MLL Legal
+4
IPWatchdog
+4
Klemchuk
+4

5. Backend & ML Safety Pipeline
5.1 Prompt Hygiene (OpenAI Requests)

Whenever workerCartoonize calls OpenAI:

System / meta instruction example:

“Create a cute cartoon version of this pet. Do not include real-world logos, brand names, sports team jerseys or logos, famous characters from movies, TV, games, anime, or other recognizable branded content. Use only generic clothing, props, and backgrounds.”

Strip or reject prompts that contain banned brand names or obvious franchise references before sending them to the model.

This mirrors best-practice advice to avoid brand and character prompts when using generative AI. 
Developer Forum | Roblox
+4
DLA Piper
+4
WEBPEAK
+4

5.2 Inbound Image Screening (User Uploads)

Before cartoonization:

Run Azure AI Vision “brand detection” on the raw uploaded image to detect known logos (returns brand name, confidence, bounding box). 
Microsoft Learn
+2
Microsoft Learn
+2

Optionally run a Custom Vision classifier for:

Sports jerseys / uniforms.

Common packaging patterns that aren’t covered by built-in logos. 
Microsoft Learn
+2
Medium
+2

Handling:

If a high-confidence logo/brand is detected:

Option A: Hard-block with an error surfaced to the app.

Option B: Auto-blur / paint out the logo area (image processing step) and proceed.

Store detection results in Cosmos for traceability:

"sourceScreening": {
  "ranAt": "2025-12-02T04:05:00.000Z",
  "azureVision": {
    "brands": [
      { "name": "Nike", "confidence": 0.97, "bbox": [100, 120, 60, 30] }
    ]
  },
  "decision": "blocked" // or "clean" / "auto_redacted"
}

5.3 Output Image Screening (Generated Cartoons)

After receiving the AI-generated image:

Run Azure AI Vision brand detection again on the cartoon output to catch any emergent logos. 
Microsoft Learn
+2
Microsoft Learn
+2

Optionally run Custom Vision to detect:

Team jerseys / recognizable uniforms.

High-risk patterns you’ve seen in the wild (e.g., “Pixar-style title cards”).

"outputScreening": {
  "ranAt": "2025-12-02T04:06:30.000Z",
  "azureVision": { "brands": [] },
  "customModels": { "sportsJersey": 0.12, "movieCharacterStyle": 0.08 },
  "decision": "clean"
}

5.4 Compliance Status Model

Each asset (cartoon image) in Cosmos gets a compliance envelope:

"compliance": {
  "status": "safe", // "safe" | "needs_review" | "blocked"
  "reason": "automated_screen_pass",
  "sourceScreening": { ... },
  "outputScreening": { ... },
  "moderatorReview": {
    "reviewedBy": null,
    "reviewedAt": null,
    "notes": null
  }
}


safe: auto-cleared or human-approved; can be used for merch.

needs_review: auto-flagged (borderline scores, ambiguous shapes); queued to a moderator.

blocked: known/suspected infringement or obviously disallowed content.

5.5 Enforcement in Store & Cart APIs

Store and cart functions enforce:

Only compliance.status === "safe" can be:

Added to the cart,

Used to configure a product,

Included in an order.

If not safe:

Return an error with user-friendly message (“We can’t use this image for products because it may contain protected logos or characters.”).

This ensures that even if users see their own generated image in the gallery, they can’t purchase infringing designs.

6. Auditability, Manual Screening & Takedowns
6.1 Logging & Legal Events

Log key legal events in an append-only container:

Terms acceptance (with version, timestamp, screen ID).

Content creation events (asset ID, user ID, source upload, screening results).

Moderation actions (who changed compliance.status, why).

Takedown actions (who reported, when removed).

This is aligned with best practices for clickwrap and IP-safe platforms: keep evidence of consent and an audit trail of enforcement. 
Microsoft Learn
+3
DocuSign
+3
TermsFeed
+3

6.2 Moderator Console

Build a simple internal web app (later, maybe in Next.js) to:

List assets with status = "needs_review" or status = "blocked".

Show:

Original upload,

Cartoon output,

Screening metadata,

User and order IDs if applicable.

Allow moderators to:

Set status to safe, blocked, or blocked_and_notify.

Add notes and canned reasons.

6.3 Notice-and-Takedown for IP Complaints

Implement a notice-and-takedown policy inspired by DMCA-like safe-harbor and EU e-commerce principles (even though DMCA doesn’t directly apply to trademarks, similar “we acted promptly after notice” behavior is looked on favorably). 
Federal Bar Association
+4
IPWatchdog
+4
MLL Legal
+4

Process:

Rights holder submits complaint via the IP-contact email or in-app form.

You log the complaint (RightsHolder > Asset > Reason).

Temporarily set compliance.status = "blocked" for the asset and cancel any open orders using it.

Investigate; if complaint is plausible, keep it blocked and reply to the complainant.

Track repeat infringers and reserve the right to suspend/terminate accounts.

7. Data Protection & Retention

Because you’re storing IP addresses, device info, and image data:

Document what you store and why in the Privacy Policy.

Apply reasonable retention:

Keep legal logs and screening results as long as needed to defend against claims.

Allow users to delete accounts but keep minimal, pseudonymized records of legal events where allowed.