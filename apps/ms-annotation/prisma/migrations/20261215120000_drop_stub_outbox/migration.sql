-- The crouton stub this service replaced created an `outbox` table (its migration 20261125000000_outbox).
-- The storage service doesn't use it: its own outbox arrives with the events phase. Dropped on every DB the stub ran on.
DROP TABLE IF EXISTS "outbox";
