export const TOOLS=[
 {id:'google.gmail.search',version:'1.0.0',service:'gmail',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/gmail.readonly']},
 {id:'google.gmail.send_message',version:'1.0.0',service:'gmail',risk:'send',approval:'always',scopes:['https://www.googleapis.com/auth/gmail.send']},
 {id:'google.calendar.list_events',version:'1.0.0',service:'calendar',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/calendar.readonly']},
 {id:'google.calendar.create_event',version:'1.0.0',service:'calendar',risk:'write',approval:'policy',scopes:['https://www.googleapis.com/auth/calendar.events']},
 {id:'google.drive.search_files',version:'1.0.0',service:'drive',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/drive.metadata.readonly']},
 {id:'google.docs.get_document',version:'1.0.0',service:'docs',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/documents.readonly']},
 {id:'google.sheets.read_range',version:'1.0.0',service:'sheets',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']},
 {id:'google.contacts.search',version:'1.0.0',service:'contacts',risk:'read',approval:'none',scopes:['https://www.googleapis.com/auth/contacts.readonly']},
];
export const getTool=id=>TOOLS.find(t=>t.id===id)||null;
