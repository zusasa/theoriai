-- Integration catalog: metadata only, honest status. available = live
-- connector code exists; planned = catalog entry, no fake integration.
CREATE TABLE integration_catalog (
  provider TEXT PRIMARY KEY, display_name TEXT NOT NULL, category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('available','planned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO integration_catalog(provider,display_name,category,status) VALUES
('website_widget','Website widget','channel','available'),
('google_calendar','Google Calendar','calendar','available'),
('gmail','Gmail','email','available'),
('outlook','Outlook','email','planned'),
('calendly','Calendly','booking','planned'),
('acuity','Acuity Scheduling','booking','planned'),
('square','Square','booking','planned'),
('hubspot','HubSpot','crm','planned'),
('salesforce','Salesforce','crm','planned'),
('zoho','Zoho CRM','crm','planned'),
('phone','Phone','channel','planned'),
('sms','SMS','channel','planned'),
('whatsapp','WhatsApp','channel','planned'),
('instagram','Instagram','social','planned'),
('facebook','Facebook','social','planned'),
('stripe','Stripe','payments','planned'),
('google_reviews','Google reviews','reviews','planned'),
('google_drive','Google Drive','documents','planned'),
('notion','Notion','documents','planned'),
('google_docs','Google Docs','documents','planned'),
('google_sheets','Google Sheets','documents','planned'),
('google_contacts','Google Contacts','crm','planned')
ON CONFLICT (provider) DO UPDATE SET display_name=EXCLUDED.display_name, category=EXCLUDED.category, status=EXCLUDED.status;
ALTER TABLE integration_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_catalog FORCE ROW LEVEL SECURITY;
CREATE POLICY integration_catalog_select ON integration_catalog FOR SELECT USING (true);
GRANT SELECT ON integration_catalog TO sheszo_app;
