# External Supabase sender

- This folder is an external Deno Edge Function deployment, not a TanStack application server module; npm: imports and Deno globals stay here.
- The role table grants each authenticated driver SELECT only on their own role; sender authorization reads through the caller's JWT, not the privileged database client.
- Departure pushes are keyed by Turkey date and stop (`sendEventKey` in `deployment/servistakip-push/rules.ts`, never by trip id), are refused on weekends by `departureAllowed`, and wait for a valid stop ETA; approach stays a separate per-trip event. Why: a reconnect or reload creates a new trip id and must not repeat the departure push.
