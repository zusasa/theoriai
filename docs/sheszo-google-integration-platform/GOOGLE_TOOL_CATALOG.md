# Google Tool Catalog (initial)

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

| Service | Read tools | Write/send tools (approval-gated) |
|---|---|---|
| Gmail | search, get_message, get_thread, list_labels | create_draft, send_message, reply, modify_labels, trash |
| Calendar | list_calendars, list_events, get_event, freebusy | create_event, update_event, delete_event, respond_invite |
| Drive | search_files, get_metadata, download/export | create_file, update_file, share_file, trash_file |
| Docs | get_document, list_comments | create_document, append_text, replace_text, add_comment |
| Sheets | get_spreadsheet, read_range | append_rows, update_range, create_spreadsheet |
| Contacts | search_contacts, get_contact | create_contact, update_contact, delete_contact |
Each tool maps to minimum Google scopes in registry metadata; send/share/delete are high risk with explicit approval showing exact payload/diff/recipients.
