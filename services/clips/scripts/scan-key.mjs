// Makes SCAN_KEY (supabase/migrations/*_scan_key.sql): clips sends it with its scans to transcribe and the
// database. The key goes in clips.env and transcribe.env; the SQL, which holds only its SHA-256, goes in
// Supabase's SQL editor. Running it again replaces the key, everywhere at once.

import { createHash, randomBytes } from "node:crypto";

const key = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(key).digest("hex");

console.log(`In clips.env and transcribe.env:

SCAN_KEY=${key}

In Supabase's SQL editor:

insert into private.service_keys (name, hash) values ('scans', decode('${hash}', 'hex'))
  on conflict (name) do update set hash = excluded.hash;`);
