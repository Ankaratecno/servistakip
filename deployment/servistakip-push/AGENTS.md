# External Supabase sender

- This folder is an external Deno Edge Function deployment, not a TanStack application server module; npm: imports and Deno globals stay here.
- The role table grants each authenticated driver SELECT only on their own role; sender authorization reads through the caller's JWT, not the privileged database client.
