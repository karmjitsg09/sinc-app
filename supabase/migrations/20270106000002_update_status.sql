-- A progress update of a profile entry keeps its status and when it was last changed.
--
-- The website has always sent both, but the table had no place for them, so every save was refused (PGRST204).
-- Changes no existing value; updates stored before this count as "In Progress", which the website already showed.

ALTER TABLE public.profile_item_updates
  ADD COLUMN status text NOT NULL DEFAULT 'In Progress'
    CONSTRAINT profile_item_updates_status_check CHECK (status IN ('Planned', 'In Progress', 'Completed', 'Updated')),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

NOTIFY pgrst, 'reload schema';
