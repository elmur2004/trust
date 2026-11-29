-- The backup manifest (phase 9): one line per public table with its row count, and one line per trigger by name.
-- backup.sh writes it from the dump's own snapshot; verify.sh and scripts/backup/restore-drill.sh produce it again
-- from the restored copy and diff the two, so a missing row, table or guard trigger fails the check.
SELECT x FROM (
  SELECT 'table|' || c.relname || '|' ||
         (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text AS x
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
  UNION ALL
  SELECT 'trigger|' || c.relname || '|' || t.tgname
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT t.tgisinternal
) m ORDER BY 1;
