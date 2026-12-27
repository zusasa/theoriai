/**
 * Integration catalog — metadata only. Status is honest:
 *  available = live connector code exists (Google Calendar/Gmail via the
 *              Phase 3 execution engine; website widget via Phase 4 gateway)
 *  planned   = catalog entry only, no fake live integration
 * Framework first: adding a provider = implement Connector + register tools
 * + grants; the engine/approvals/audit path is already generic.
 */
export type IntegrationStatus = "available" | "planned";
export interface IntegrationCatalogEntry {
  provider: string; displayName: string;
  category: "channel" | "calendar" | "booking" | "crm" | "payments" | "reviews" | "email" | "documents" | "social";
  status: IntegrationStatus; description: string;
}
const e = (provider: string, displayName: string, category: IntegrationCatalogEntry["category"], status: IntegrationStatus, description: string): IntegrationCatalogEntry =>
  ({ provider, displayName, category, status, description });
export const INTEGRATION_CATALOG: readonly IntegrationCatalogEntry[] = [
  e("website_widget", "Website widget", "channel", "available", "Embeddable chat; hashed public key gateway."),
  e("google_calendar", "Google Calendar", "calendar", "available", "List/create events via execution engine."),
  e("gmail", "Gmail", "email", "available", "Search/send via execution engine."),
  e("outlook", "Outlook", "email", "planned", "Microsoft 365 mail/calendar."),
  e("calendly", "Calendly", "booking", "planned", "Scheduling links and events."),
  e("acuity", "Acuity Scheduling", "booking", "planned", "Appointments and availability."),
  e("square", "Square", "booking", "planned", "Appointments, POS, payments."),
  e("hubspot", "HubSpot", "crm", "planned", "Contacts, deals, pipelines."),
  e("salesforce", "Salesforce", "crm", "planned", "Leads, accounts, cases."),
  e("zoho", "Zoho CRM", "crm", "planned", "Leads and contacts."),
  e("phone", "Phone", "channel", "planned", "Voice answering and call transfer."),
  e("sms", "SMS", "channel", "planned", "Text messaging and missed-call text-back."),
  e("whatsapp", "WhatsApp", "channel", "planned", "WhatsApp Business messaging."),
  e("instagram", "Instagram", "social", "planned", "DMs and comments."),
  e("facebook", "Facebook", "social", "planned", "Messenger and Page messages."),
  e("stripe", "Stripe", "payments", "planned", "Deposits, invoices, subscriptions."),
  e("google_reviews", "Google reviews", "reviews", "planned", "Review monitoring and replies."),
  e("google_drive", "Google Drive", "documents", "planned", "Files and folders."),
  e("notion", "Notion", "documents", "planned", "Pages and databases."),
  e("google_docs", "Google Docs", "documents", "planned", "Documents."),
  e("google_sheets", "Google Sheets", "documents", "planned", "Spreadsheets."),
  e("google_contacts", "Google Contacts", "crm", "planned", "Contacts sync."),
] as const;
