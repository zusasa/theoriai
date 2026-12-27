-- Sheszo service-model enhancement (section 4): one engine, configuration
-- changes. AgentService gains optional price {amountCents,currency,kind},
-- deposit policy, resourceSelection (stylist/provider/...), and per-service
-- bookingQuestions. Backward compatible: existing config documents remain
-- valid. This migration only enriches the dental preset's services as data;
-- prices are intentionally not invented for presets (businesses set their own).
UPDATE business_presets
SET config = jsonb_set(config, '{services}', $json$[
  {"id":"new-patient-exam","name":{"en":"New-patient exam","es":"Examen de paciente nuevo"},
   "description":{"en":"First visit examination and intake.","es":"Examen e ingreso de primera visita."},
   "durationMinutes":60,
   "resourceSelection":{"mode":"optional","label":{"en":"Provider","es":"Proveedor"}},
   "bookingQuestions":[
     {"id":"insurance-provider","prompt":{"en":"What dental insurance do you have, if any?","es":"¿Qué seguro dental tiene, si tiene alguno?"},"type":"text","required":false},
     {"id":"last-visit","prompt":{"en":"When was your last dental visit?","es":"¿Cuándo fue su última visita dental?"},"type":"text","required":false}]},
  {"id":"cleaning","name":{"en":"Cleaning","es":"Limpieza"},
   "description":{"en":"Routine cleaning and checkup.","es":"Limpieza de rutina y revisión."},
   "durationMinutes":60,
   "resourceSelection":{"mode":"optional","label":{"en":"Hygienist","es":"Higienista"}},
   "bookingQuestions":[
     {"id":"insurance-provider","prompt":{"en":"What dental insurance do you have, if any?","es":"¿Qué seguro dental tiene, si tiene alguno?"},"type":"text","required":false}]},
  {"id":"consultation","name":{"en":"Consultation","es":"Consulta"},
   "description":{"en":"Consultation about a treatment or concern. Clinical advice is provided by the practice, not the agent.","es":"Consulta sobre un tratamiento o inquietud. El consejo clínico lo brinda la práctica, no el agente."},
   "durationMinutes":30,
   "resourceSelection":{"mode":"optional","label":{"en":"Provider","es":"Proveedor"}},
   "bookingQuestions":[
     {"id":"consultation-topic","prompt":{"en":"What would you like to discuss?","es":"¿Qué le gustaría discutir?"},"type":"text","required":true},
     {"id":"insurance-provider","prompt":{"en":"What dental insurance do you have, if any?","es":"¿Qué seguro dental tiene, si tiene alguno?"},"type":"text","required":false}]},
  {"id":"urgent-visit","name":{"en":"Urgent visit","es":"Visita urgente"},
   "description":{"en":"Visit for pain or a broken tooth.","es":"Visita por dolor o un diente roto."},
   "durationMinutes":45,
   "bookingQuestions":[
     {"id":"symptom-start","prompt":{"en":"When did the pain or problem start?","es":"¿Cuándo comenzó el dolor o el problema?"},"type":"text","required":true}]}
]$json$::jsonb),
updated_at = now()
WHERE vertical = 'dental_practices';
