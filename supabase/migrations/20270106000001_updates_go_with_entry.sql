-- The progress updates of a profile entry are deleted together with it.
--
-- profile_item_updates.item_id can point to five tables, so a foreign key cannot do this. Until now the website sent
-- a second request, and when its tab was closed in between, the updates stayed and could still be read.
-- Deletes nothing now and changes no existing row.

-- Runs with the rights of whoever deletes the entry: members may delete their own updates, and entries have only their own.
CREATE FUNCTION app_private.delete_updates_of_entry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.profile_item_updates
  WHERE item_type = TG_ARGV[0] AND item_id = OLD.id::text;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION app_private.delete_updates_of_entry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profile_projects_delete_updates AFTER DELETE ON public.profile_projects
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_updates_of_entry('project');
CREATE TRIGGER profile_experience_delete_updates AFTER DELETE ON public.profile_experience
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_updates_of_entry('experience');
CREATE TRIGGER profile_education_delete_updates AFTER DELETE ON public.profile_education
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_updates_of_entry('education');
CREATE TRIGGER profile_certifications_delete_updates AFTER DELETE ON public.profile_certifications
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_updates_of_entry('certification');
CREATE TRIGGER profile_achievements_delete_updates AFTER DELETE ON public.profile_achievements
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_updates_of_entry('achievement');
